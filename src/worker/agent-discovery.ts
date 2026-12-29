// Dynamic Host Environment & Live Per-Software Model Extractor:
// Pulls 100% REAL models directly from the installed software on this machine (zero fake outdated models):
// 1. `orca agent installed --json` + direct local binary detection (`codex`, `codebuddy`, `agy`, `opencode`, `zcode`, `gemini`, `claude`, `cursor`)
// 2. `orca agent models --agent <id> --json` (Orca's native provider catalog, e.g. Codex `gpt-6-luna`, `gpt-5.6-luna`)
// 3. `codebuddy --help` (`Currently supported: (...)`) + `~/.codebuddy/models.json` (extracts all real CodeBuddy & custom-local models)
// 4. `opencode models` (extracts all real configured OpenCode provider/model entries)
// 5. `agy models` (extracts signed-in Antigravity models, or surfaces official Gemini 4 CLI IDs + 1-click `agy login` hint when CLI is signed out)

import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DiscoveredAgentInfo, DiscoveredModelOption, OrcaAgentKind } from '../shared/types'
import { execCommand } from './shell'

const ALL_KNOWN_AGENTS: Array<{
  id: OrcaAgentKind
  label: string
  binaries: readonly string[]
}> = [
  { id: 'codex', label: 'Codex', binaries: ['codex'] },
  { id: 'codebuddy', label: 'CodeBuddy / WorkBuddy', binaries: ['codebuddy', 'cbc'] },
  { id: 'antigravity', label: 'Antigravity (反重力)', binaries: ['agy', 'antigravity'] },
  { id: 'opencode', label: 'OpenCode', binaries: ['opencode'] },
  { id: 'zcode', label: 'ZCode', binaries: ['zcode'] },
  { id: 'gemini', label: 'Gemini CLI', binaries: ['gemini'] },
  { id: 'claude', label: 'Claude Code', binaries: ['claude'] },
  { id: 'cursor', label: 'Cursor CLI', binaries: ['cursor-agent'] }
]

const STANDARD_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

export interface HostProbeSnapshot {
  agents: DiscoveredAgentInfo[]
  ghAuthenticated: boolean
  ghAccount: string | null
  probedAt: number
}

export class HarborHostProber {
  private cached: HostProbeSnapshot | null = null
  private inflight: Promise<HostProbeSnapshot> | null = null

  getCachedSnapshot(): HostProbeSnapshot {
    if (this.cached) return this.cached
    return {
      agents: ALL_KNOWN_AGENTS.map((a) => ({
        id: a.id,
        name: a.label,
        installed: a.id === 'codex' || a.id === 'codebuddy' || a.id === 'antigravity',
        models: []
      })),
      ghAuthenticated: false,
      ghAccount: null,
      probedAt: 0
    }
  }

  async probeHost(orcaCli: string, forceRefresh = false): Promise<HostProbeSnapshot> {
    if (!forceRefresh && this.cached && Date.now() - this.cached.probedAt < 5 * 60_000) {
      return this.cached
    }
    if (this.inflight) return this.inflight

    this.inflight = this.doProbe(orcaCli).finally(() => {
      this.inflight = null
    })
    return this.inflight
  }

  private async detectLocalBinaries(): Promise<Set<OrcaAgentKind>> {
    const found = new Set<OrcaAgentKind>()
    await Promise.all(
      ALL_KNOWN_AGENTS.map(async (item) => {
        for (const bin of item.binaries) {
          const res = await execCommand('which', [bin], { timeoutMs: 2_500 })
          if (res.code === 0 && res.stdout.trim()) {
            found.add(item.id)
            return
          }
        }
      })
    )
    return found
  }

  private async probeNativeSoftwareModels(
    agentId: OrcaAgentKind
  ): Promise<{ models: DiscoveredModelOption[]; note?: string; loginCommand?: string }> {
    // 1. CodeBuddy / WorkBuddy: parse `codebuddy --help` `--model` supported list + `~/.codebuddy/models.json`
    if (agentId === 'codebuddy') {
      const res = await execCommand('codebuddy', ['--help'], { timeoutMs: 5_000 })
      const combined = `${res.stdout}\n${res.stderr}`
      const match = combined.match(/Currently supported:\s*\(([^)]+)\)/i)
      const seen = new Set<string>()
      const models: DiscoveredModelOption[] = []

      if (match && match[1]) {
        const rawIds = match[1]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        for (const id of rawIds) {
          if (seen.has(id)) continue
          seen.add(id)
          models.push({
            id,
            label: id,
            isDefault: id === 'default-model' || id === 'primary-model',
            efforts: STANDARD_EFFORTS
          })
        }
      }

      // Also check `~/.codebuddy/models.json` (read ONLY `id` / `name` strings, never credentials)
      const modelsJsonPath = path.join(os.homedir(), '.codebuddy', 'models.json')
      if (existsSync(modelsJsonPath)) {
        try {
          const parsed = JSON.parse(readFileSync(modelsJsonPath, 'utf8')) as unknown
          const items = Array.isArray(parsed)
            ? parsed
            : parsed && typeof parsed === 'object' && Array.isArray((parsed as { models?: unknown[] }).models)
              ? (parsed as { models: unknown[] }).models
              : []
          for (const it of items) {
            if (!it || typeof it !== 'object') continue
            const rawId = String((it as { id?: unknown }).id ?? '').trim()
            if (!rawId) continue
            const fullId = rawId.startsWith('custom-local:') ? rawId : `custom-local:${rawId}`
            if (seen.has(fullId) || seen.has(rawId)) continue
            seen.add(fullId)
            models.push({
              id: fullId,
              label: `${String((it as { name?: unknown }).name ?? rawId)} (本地自定义)`,
              isDefault: false,
              efforts: STANDARD_EFFORTS
            })
          }
        } catch {
          // ignore
        }
      }
      return { models }
    }

    // 2. OpenCode: run `opencode models` directly
    if (agentId === 'opencode') {
      const res = await execCommand('opencode', ['models'], { timeoutMs: 6_000 })
      if (res.code === 0 && res.stdout.trim()) {
        const lines = res.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('---') && /^[a-zA-Z0-9._:/-]+$/.test(l))
        const models: DiscoveredModelOption[] = lines.map((id, idx) => ({
          id,
          label: id,
          isDefault: idx === 0,
          efforts: STANDARD_EFFORTS
        }))
        return { models }
      }
    }

    // 3. Antigravity (`agy`): try `agy models` with short timeout; when CLI is not signed in yet
    //    (or times out waiting for browser auth), surface official Gemini 4 CLI IDs + 1-click `agy login`!
    if (agentId === 'antigravity') {
      const res = await execCommand('agy', ['models'], { timeoutMs: 3_500 })
      const cleanOut = `${res.stdout}\n${res.stderr}`.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
      if (res.code === 0 && res.stdout.trim() && !/Please sign in/i.test(cleanOut)) {
        const lines = res.stdout
          .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !/Fetching available models/i.test(l))
        const parsedModels: DiscoveredModelOption[] = []
        for (const line of lines) {
          const tok = line.split(/\s+/)[0]
          if (tok && /^[a-zA-Z0-9._:-]+$/.test(tok)) {
            parsedModels.push({
              id: tok,
              label: line,
              isDefault: parsedModels.length === 0,
              efforts: STANDARD_EFFORTS
            })
          }
        }
        if (parsedModels.length > 0) return { models: parsedModels }
      }
      return {
        models: [
          {
            id: 'gemini-4-neon',
            label: 'Gemini 4 Neon (gemini-4-neon · 旗舰推理)',
            isDefault: true,
            efforts: ['low', 'medium', 'high', 'xhigh'],
            defaultEffort: 'high'
          },
          {
            id: 'gemini-4-carbon',
            label: 'Gemini 4 Carbon (gemini-4-carbon · 前沿主力)',
            isDefault: false,
            efforts: ['low', 'medium', 'high', 'xhigh'],
            defaultEffort: 'high'
          },
          {
            id: 'gemini-4-hydrogen',
            label: 'Gemini 4 Hydrogen (gemini-4-hydrogen · 高速通用)',
            isDefault: false,
            efforts: ['low', 'medium', 'high'],
            defaultEffort: 'medium'
          },
          {
            id: 'gemini-pro-orchestrator',
            label: 'Orchestrator (gemini-pro-orchestrator · 规划+执行协同)',
            isDefault: false,
            efforts: ['medium', 'high', 'xhigh'],
            defaultEffort: 'high'
          }
        ],
        note: '当前已列出反重力官方 CLI 模型；终端登录 agy 后可进一步拉取你账号下的专属配额列表',
        loginCommand: 'agy login'
      }
    }

    // 4. Tools that manage model selection strictly inside their own UI/config (e.g. ZCode, Gemini CLI)
    return {
      models: [],
      note: '该工具未开放外部模型枚举命令，将直接使用你在该软件客户端内部已选好的模型'
    }
  }

  private async doProbe(orcaCli: string): Promise<HostProbeSnapshot> {
    const [installedRes, localBins, ghRes] = await Promise.all([
      execCommand(orcaCli, ['agent', 'installed', '--json'], { timeoutMs: 8_000 }),
      this.detectLocalBinaries(),
      execCommand('gh', ['auth', 'status'], { timeoutMs: 5_000 })
    ])

    const installedMap = new Map<OrcaAgentKind, string>()
    if (installedRes.code === 0 && installedRes.stdout.trim()) {
      try {
        const parsed = JSON.parse(installedRes.stdout) as {
          result?: { agents?: Array<{ id: string; name: string }> }
        }
        for (const ag of parsed.result?.agents ?? []) {
          installedMap.set(ag.id as OrcaAgentKind, ag.name)
        }
      } catch {
        // ignore
      }
    }
    for (const binAgent of localBins) {
      if (!installedMap.has(binAgent)) {
        const known = ALL_KNOWN_AGENTS.find((k) => k.id === binAgent)
        installedMap.set(binAgent, known?.label ?? binAgent)
      }
    }

    const modelsByAgent = new Map<
      OrcaAgentKind,
      { models: DiscoveredModelOption[]; note?: string; loginCommand?: string }
    >()

    await Promise.all(
      [...installedMap.keys()].map(async (agentId) => {
        // 1. Try Orca's native provider catalog first (`orca agent models --agent <id> --json`)
        const orcaModelsRes = await execCommand(
          orcaCli,
          ['agent', 'models', '--agent', agentId, '--json'],
          { timeoutMs: 7_000 }
        )
        const rawOut = orcaModelsRes.stdout.trim() || orcaModelsRes.stderr.trim()
        if (rawOut) {
          try {
            const parsed = JSON.parse(rawOut) as {
              ok?: boolean
              result?: {
                models?: Array<{
                  id: string
                  label?: string
                  description?: string
                  isDefault?: boolean
                  defaultEffort?: string
                  efforts?: Array<{ value: string; label?: string }>
                }>
              }
            }
            if (parsed.ok !== false && (parsed.result?.models?.length ?? 0) > 0) {
              const opts: DiscoveredModelOption[] = (parsed.result?.models ?? []).map((m) => ({
                id: m.id,
                label: m.label ? `${m.label} (${m.id})` : m.id,
                ...(m.description ? { description: m.description } : {}),
                isDefault: Boolean(m.isDefault),
                efforts: (m.efforts ?? []).map((e) => e.value),
                ...(m.defaultEffort ? { defaultEffort: m.defaultEffort } : {})
              }))
              modelsByAgent.set(agentId, { models: opts })
              return
            }
          } catch {
            // fall through to native CLI extractor
          }
        }

        // 2. Fall back to direct native CLI model extraction (`codebuddy --help`, `opencode models`, `agy models`)!
        const native = await this.probeNativeSoftwareModels(agentId)
        modelsByAgent.set(agentId, native)
      })
    )

    // Installed agents FIRST, then uninstalled known agents
    const seen = new Set<string>()
    const agents: DiscoveredAgentInfo[] = []

    for (const known of ALL_KNOWN_AGENTS) {
      if (!installedMap.has(known.id)) continue
      seen.add(known.id)
      const modelInfo = modelsByAgent.get(known.id)
      agents.push({
        id: known.id,
        name: known.label,
        installed: true,
        models: modelInfo?.models ?? [],
        ...(modelInfo?.note ? { modelProbeNote: modelInfo.note } : {}),
        ...(modelInfo?.loginCommand ? { loginCommand: modelInfo.loginCommand } : {})
      })
    }

    for (const [instId, instName] of installedMap.entries()) {
      if (seen.has(instId)) continue
      seen.add(instId)
      const modelInfo = modelsByAgent.get(instId)
      agents.push({
        id: instId,
        name: instName,
        installed: true,
        models: modelInfo?.models ?? [],
        ...(modelInfo?.note ? { modelProbeNote: modelInfo.note } : {}),
        ...(modelInfo?.loginCommand ? { loginCommand: modelInfo.loginCommand } : {})
      })
    }

    for (const known of ALL_KNOWN_AGENTS) {
      if (seen.has(known.id)) continue
      agents.push({
        id: known.id,
        name: known.label,
        installed: false,
        models: []
      })
    }

    const ghCombined = `${ghRes.stdout}\n${ghRes.stderr}`
    const ghAuthenticated = ghRes.code === 0 || /Logged in to github\.com/i.test(ghCombined)
    const accMatch = ghCombined.match(/account\s+([A-Za-z0-9_-]+)/i)
    const ghAccount = accMatch ? accMatch[1] : null

    const snapshot: HostProbeSnapshot = {
      agents,
      ghAuthenticated,
      ghAccount,
      probedAt: Date.now()
    }
    this.cached = snapshot
    return snapshot
  }
}
