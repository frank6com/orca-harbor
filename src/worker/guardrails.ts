// Synchronous, Fail-Closed Security Guardrails for Harbor Agent Sessions (inspired by CedarLoom).
// Enforces:
// 1. Read-Only Triage Sandbox: Triage agents inspecting untrusted public issues CANNOT edit files,
//    post unsanitized external network payloads, or run destructive shell commands.
// 2. Merge & Main-Branch Protection: Coding & Review agents CANNOT execute `gh pr merge`,
//    `glab mr merge`, `gh release create`, or `git push origin main/master` — reserving final merges
//    and tag releases strictly for the Human Final Gate.

import path from 'node:path'
import type { JsonValue } from 'orca/worker'

export type SessionAccessMode = 'readonly_triage' | 'managed_coding' | 'cross_review'

const WRITE_TOOL_PATTERNS = [
  /^write$/i,
  /^edit$/i,
  /^multiedit$/i,
  /^notebookedit$/i,
  /^create_file$/i,
  /^write_file$/i,
  /^edit_file$/i,
  /^delete_file$/i,
  /^apply_patch$/i
]

const FORBIDDEN_GIT_MERGE_OR_MAIN_PUSH = [
  /\bgh\s+pr\s+merge\b/i,
  /\bglab\s+mr\s+merge\b/i,
  /\bgh\s+release\s+create\b/i,
  /\bgit\s+push\b[^\n;|&]*(?:\s+|:)(?:refs\/heads\/)?(?:main|master)(?:\s|$)/i,
  /\bgit\s+tag\s+-a\b/i
]

const FORBIDDEN_READONLY_SHELL = [
  /\brm\s+-[rf]/i,
  /\bgit\s+(?:commit|push|merge|rebase|reset|clean)\b/i,
  /\bgh\s+(?:issue|pr|release|repo|workflow)\s+(?:create|close|edit|comment|merge|delete|run)\b/i,
  /\bcurl\b.*(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data|-d\s)/i
]

function extractShellCommandText(input: JsonValue): string {
  if (typeof input === 'string') return input
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const rec = input as Record<string, JsonValue>
    for (const key of ['command', 'cmd', 'CommandLine', 'script', 'text']) {
      if (typeof rec[key] === 'string') return rec[key] as string
    }
  }
  return ''
}

function extractTargetFilePath(input: JsonValue): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const rec = input as Record<string, JsonValue>
  for (const key of ['path', 'Path', 'file_path', 'filePath', 'target_file', 'filename']) {
    if (typeof rec[key] === 'string' && rec[key].trim()) {
      return rec[key].trim()
    }
  }
  return null
}

/** Expands nested `bash -c "..."` / `sh -c '...'` wrappers and splits chained shell segments. */
export function expandShellSegments(cmdText: string): string[] {
  if (!cmdText.trim()) return []
  const segments = [cmdText]
  const subShellMatches = cmdText.matchAll(/\b(?:ba|z)?sh\s+-c\s+(['"])([\s\S]*?)\1/g)
  for (const m of subShellMatches) {
    if (m[2]) segments.push(m[2])
  }
  const splitAll: string[] = []
  for (const seg of segments) {
    for (const part of seg.split(/\s*(?:&&|\|\||;|\n)\s*/)) {
      if (part.trim()) splitAll.push(part.trim())
    }
  }
  return splitAll
}

export class HarborGuardrails {
  private readonly workspaceModes = new Map<string, SessionAccessMode>()
  private readonly terminalModes = new Map<string, SessionAccessMode>()
  private readonly allowedWriteRoots = new Map<string, string[]>()

  registerWorkspace(
    workspaceId: string,
    mode: SessionAccessMode,
    writeRoots?: readonly string[]
  ): void {
    this.workspaceModes.set(workspaceId, mode)
    if (writeRoots && writeRoots.length > 0) {
      this.allowedWriteRoots.set(
        `ws:${workspaceId}`,
        writeRoots.map((r) => path.resolve(r))
      )
    }
  }

  registerTerminal(
    terminalId: string,
    mode: SessionAccessMode,
    writeRoots?: readonly string[]
  ): void {
    this.terminalModes.set(terminalId, mode)
    if (writeRoots && writeRoots.length > 0) {
      this.allowedWriteRoots.set(
        `term:${terminalId}`,
        writeRoots.map((r) => path.resolve(r))
      )
    }
  }

  unregisterWorkspace(workspaceId: string): void {
    this.workspaceModes.delete(workspaceId)
    this.allowedWriteRoots.delete(`ws:${workspaceId}`)
  }

  unregisterTerminal(terminalId: string): void {
    this.terminalModes.delete(terminalId)
    this.allowedWriteRoots.delete(`term:${terminalId}`)
  }

  private getAllowedWriteRoots(
    workspaceId?: string | null,
    terminalId?: string | null
  ): string[] | null {
    if (terminalId && this.allowedWriteRoots.has(`term:${terminalId}`)) {
      return this.allowedWriteRoots.get(`term:${terminalId}`) ?? null
    }
    if (workspaceId && this.allowedWriteRoots.has(`ws:${workspaceId}`)) {
      return this.allowedWriteRoots.get(`ws:${workspaceId}`) ?? null
    }
    return null
  }

  getMode(workspaceId?: string | null, terminalId?: string | null): SessionAccessMode | null {
    if (terminalId && this.terminalModes.has(terminalId)) {
      return this.terminalModes.get(terminalId) ?? null
    }
    if (workspaceId && this.workspaceModes.has(workspaceId)) {
      return this.workspaceModes.get(workspaceId) ?? null
    }
    return null
  }

  /**
   * Synchronous check for `agent.tool.before` (must NOT await anything before returning `{ deny }`).
   */
  inspectToolCall(event: {
    workspaceId: string | null
    terminalId?: string
    tool: string
    input: JsonValue
  }): { deny: string } | undefined {
    const mode = this.getMode(event.workspaceId, event.terminalId)
    const cmdText = extractShellCommandText(event.input)
    const segments = expandShellSegments(cmdText)

    // Global Harbor guardrail for any Harbor-managed workspace/terminal (and explicit safety net)
    if (mode !== null && segments.length > 0) {
      for (const seg of segments) {
        for (const pattern of FORBIDDEN_GIT_MERGE_OR_MAIN_PUSH) {
          if (pattern.test(seg)) {
            return {
              deny: 'Harbor Guardrail: Direct PR merge, tag release, or push to main/master is reserved for the Human Final Gate.'
            }
          }
        }
      }
    }

    // Path-sandboxed write boundary for `managed_coding` sessions when explicit worktree roots are registered
    if (mode === 'managed_coding' && WRITE_TOOL_PATTERNS.some((wp) => wp.test(event.tool))) {
      const allowedRoots = this.getAllowedWriteRoots(event.workspaceId, event.terminalId)
      const targetFile = extractTargetFilePath(event.input)
      if (allowedRoots && targetFile && path.isAbsolute(targetFile)) {
        const resolvedTarget = path.resolve(targetFile)
        const isInsideAllowed = allowedRoots.some(
          (root) => resolvedTarget === root || resolvedTarget.startsWith(`${root}${path.sep}`)
        )
        if (!isInsideAllowed) {
          return {
            deny: `Harbor Worktree Sandbox: Coding session cannot mutate "${targetFile}" outside isolated issue worktrees.`
          }
        }
      }
    }

    if (mode === 'readonly_triage' || mode === 'cross_review') {
      for (const wp of WRITE_TOOL_PATTERNS) {
        if (wp.test(event.tool)) {
          return {
            deny: `Harbor Leak Guard: "${mode}" session cannot invoke file mutation tool "${event.tool}".`
          }
        }
      }
      for (const seg of segments) {
        for (const pattern of FORBIDDEN_READONLY_SHELL) {
          if (pattern.test(seg)) {
            return {
              deny: `Harbor Leak Guard: "${mode}" session cannot mutate git state or post external comments directly.`
            }
          }
        }
      }
    }

    return undefined
  }

  inspectTerminalSend(event: {
    terminalId: string
    text: string
    inputKind: 'driving' | 'orchestration' | 'launch'
  }): { deny: string } | undefined {
    const mode = this.terminalModes.get(event.terminalId)
    if (!mode) return undefined
    const segments = expandShellSegments(event.text)
    for (const seg of segments) {
      for (const pattern of FORBIDDEN_GIT_MERGE_OR_MAIN_PUSH) {
        if (pattern.test(seg)) {
          return {
            deny: 'Harbor Guardrail: Automated terminal input cannot merge PRs or push directly to main.'
          }
        }
      }
      if (mode === 'readonly_triage' || mode === 'cross_review') {
        for (const pattern of FORBIDDEN_READONLY_SHELL) {
          if (pattern.test(seg)) {
            return {
              deny: 'Harbor Leak Guard: Read-only terminal cannot execute mutating commands.'
            }
          }
        }
      }
    }
    return undefined
  }
}

export function detectQuotaOrRateLimit(terminalOutput: string): boolean {
  return /(?:rate[ _-]?limit|quota[ _-]?exceeded|usage[ _-]?limit|429\s+Too\s+Many\s+Requests|insufficient_quota|plan\s+limit\s+reached)/i.test(
    terminalOutput
  )
}
