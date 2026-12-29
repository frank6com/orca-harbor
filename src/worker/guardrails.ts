// Synchronous, Fail-Closed Security Guardrails for Harbor Agent Sessions (inspired by CedarLoom).
// Enforces:
// 1. Read-Only Triage Sandbox: Triage agents inspecting untrusted public issues CANNOT edit files,
//    post unsanitized external network payloads, or run destructive shell commands.
// 2. Merge & Main-Branch Protection: Coding & Review agents CANNOT execute `gh pr merge`,
//    `glab mr merge`, `gh release create`, or `git push origin main/master` — reserving final merges
//    and tag releases strictly for the Human Final Gate.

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
  /\bgit\s+push\s+(?:--force\s+|-f\s+)?\S+\s+(?:HEAD:)?(?:refs\/heads\/)?(?:main|master)\b/i,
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

export class HarborGuardrails {
  private readonly workspaceModes = new Map<string, SessionAccessMode>()
  private readonly terminalModes = new Map<string, SessionAccessMode>()

  registerWorkspace(workspaceId: string, mode: SessionAccessMode): void {
    this.workspaceModes.set(workspaceId, mode)
  }

  registerTerminal(terminalId: string, mode: SessionAccessMode): void {
    this.terminalModes.set(terminalId, mode)
  }

  unregisterWorkspace(workspaceId: string): void {
    this.workspaceModes.delete(workspaceId)
  }

  unregisterTerminal(terminalId: string): void {
    this.terminalModes.delete(terminalId)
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

    // Global Harbor guardrail for any Harbor-managed workspace/terminal (and explicit safety net)
    if (mode !== null && cmdText) {
      for (const pattern of FORBIDDEN_GIT_MERGE_OR_MAIN_PUSH) {
        if (pattern.test(cmdText)) {
          return {
            deny: 'Harbor Guardrail: Direct PR merge, tag release, or push to main/master is reserved for the Human Final Gate.'
          }
        }
      }
    }

    if (mode === 'readonly_triage' || mode === 'cross_review') {
      if (mode === 'readonly_triage') {
        for (const wp of WRITE_TOOL_PATTERNS) {
          if (wp.test(event.tool)) {
            return {
              deny: `Harbor Leak Guard: Read-only triage session cannot invoke file mutation tool "${event.tool}".`
            }
          }
        }
      }
      if (cmdText) {
        for (const pattern of FORBIDDEN_READONLY_SHELL) {
          if (pattern.test(cmdText)) {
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
    for (const pattern of FORBIDDEN_GIT_MERGE_OR_MAIN_PUSH) {
      if (pattern.test(event.text)) {
        return {
          deny: 'Harbor Guardrail: Automated terminal input cannot merge PRs or push directly to main.'
        }
      }
    }
    if (mode === 'readonly_triage') {
      for (const pattern of FORBIDDEN_READONLY_SHELL) {
        if (pattern.test(event.text)) {
          return {
            deny: 'Harbor Leak Guard: Read-only triage terminal cannot execute mutating commands.'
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
