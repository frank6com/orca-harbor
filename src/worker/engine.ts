// Dynamic DAG Workflow Engine, Heterogeneous Agent Dispatcher, Quota Failover,
// and Topological Multi-Repo Linked PR Group Atomic Merger.

import {
  existsSync,
  type FSWatcher,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  watch,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import type { JsonValue, OrcaWorkerApi, PluginEvents } from 'orca/worker'
import type {
  MergePrGroupInput,
  MergeSinglePrInput,
  ResolveGateInput,
  SaveConnectorInput,
  ScaffoldWorkspaceInput
} from '../protocol'
import type {
  AgentPerformanceStat,
  AvailableWorkspaceOption,
  CrossReviewReport,
  DualTrackTriageReport,
  ExternalIssue,
  FunnelMetrics,
  HarborDashboardState,
  HarborEnginePrefs,
  HarborPipelineSpec,
  HarborWorkspaceManifest,
  HostAuthAndAgentsStatus,
  IssueProviderKind,
  IssueSyncDiagnostic,
  LinkedPrGroup,
  LinkedPrItem,
  LocalRoleProfileMapping,
  OnboardingDiscoveryView,
  OrcaAgentKind,
  PendingHumanGate,
  PipelineEditorMetadata,
  PipelineNode,
  ReleaseLevel,
  RoleSlotBinding,
  WorkflowRun
} from '../shared/types'
import {
  buildPipelineFromPreset,
  detectActivePresetId,
  projectOrderedPipelineSteps,
  summarizePipelineCapabilities,
  type WorkflowPresetId
} from '../shared/model-catalog'
import { stringifyYaml } from '../shared/yaml-lite'
import { sanitizePublicReply, UnifiedCodeHostAdapter, UnifiedIssueTrackerAdapter } from './adapters'
import { HarborHostProber } from './agent-discovery'
import {
  compressUnifiedDiffForReview,
  detectPolyglotTestCommand,
  runRealOrFallbackCrossReview,
  runRealOrFallbackTriage
} from './cli-runner'
import { inspectProjectForOnboarding, isOsHomeDirectory } from './discovery'
import { detectQuotaOrRateLimit, HarborGuardrails } from './guardrails'
import { HarborImBridgeManager } from './im-bridge'
import { HarborKnowledgeEngine } from './knowledge'
import { GitRefLockManager } from './locks'
import { execCommand, getMachineIdentity, resolveOrcaCli } from './shell'
import {
  collectWorkspaceTelemetry,
  getHarborPaths,
  hasHarborWorkspace,
  initializeAndRegisterSubRepos,
  loadPipelineSpec,
  loadWorkspaceManifest,
  saveWorkspaceManifest,
  scaffoldHarborWorkspace,
  scanRepoWorkflowFiles,
  topologicalSortSubRepos
} from './workspace'
import {
  collectRunDiffPreviews,
  detectCrossRunFileConflicts,
  provisionWorktreeEnvFiles,
  sweepExpiredWorktrees
} from './worktree-manager'

const LEGACY_STORAGE_STATE_KEY = 'harbor.runtime.v1'
const STORAGE_STATE_KEY_V2 = 'harbor.runtime.v2'
const LEGACY_MIGRATION_BUCKET = '__legacy_v1__'

interface WorkspaceRuntimeBucket {
  runs: WorkflowRun[]
  pendingGates: PendingHumanGate[]
  prGroups: LinkedPrGroup[]
  inboxIssues: ExternalIssue[]
  dismissedIssueKeys: string[]
  autoPilotEnabled: boolean
  issueSync: IssueSyncDiagnostic
  lastSyncedAt: number | null
  recentNotices: string[]
}

interface PersistedStoreV2 {
  version: 2
  roleMapping: LocalRoleProfileMapping
  agentStats: Record<string, AgentPerformanceStat>
  workspaces: Record<string, WorkspaceRuntimeBucket>
}

interface PersistedRuntimeData extends WorkspaceRuntimeBucket {
  agentStats: Record<string, AgentPerformanceStat>
  roleMapping: LocalRoleProfileMapping
}

function createEmptyWorkspaceBucket(): WorkspaceRuntimeBucket {
  return {
    runs: [],
    pendingGates: [],
    prGroups: [],
    inboxIssues: [],
    dismissedIssueKeys: [],
    autoPilotEnabled: false,
    issueSync: { ok: true, authRequired: false, checkedAt: null },
    lastSyncedAt: null,
    recentNotices: []
  }
}

const DEFAULT_ROLE_MAPPING: LocalRoleProfileMapping = {
  triageAgent: 'codebuddy',
  triageModel: '',
  coderAgent: 'codex',
  coderModel: '',
  coderEffort: 'high',
  reviewerAgent: 'codebuddy',
  reviewerModel: '',
  fallbackAgent: 'antigravity'
}

export class HarborOrchestrationEngine {
  readonly guardrails = new HarborGuardrails()
  readonly locks = new GitRefLockManager()
  readonly knowledge = new HarborKnowledgeEngine()
  readonly issueAdapter = new UnifiedIssueTrackerAdapter()
  readonly codeAdapter = new UnifiedCodeHostAdapter()
  readonly hostProber = new HarborHostProber()
  readonly imBridge: HarborImBridgeManager
  private readonly orcaCli = resolveOrcaCli()

  private rootPath: string | null = null
  private userPinnedPath: string | null = null
  private availableWorkspaces: AvailableWorkspaceOption[] = []
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private lockHeartbeatTimer: ReturnType<typeof setInterval> | null = null
  private pipelineWatcher: FSWatcher | null = null
  private watchedPipelinePath: string | null = null
  private watchDebounceTimer: ReturnType<typeof setTimeout> | null = null
  private syncInProgress = false
  private store: PersistedStoreV2 = {
    version: 2,
    roleMapping: { ...DEFAULT_ROLE_MAPPING },
    agentStats: {},
    workspaces: {}
  }
  private readonly persisted: PersistedRuntimeData

  private getActiveWorkspaceBucket(): WorkspaceRuntimeBucket {
    const key = this.rootPath ? path.resolve(this.rootPath) : '__no_workspace__'
    if (!this.store.workspaces[key]) {
      if (this.rootPath && this.store.workspaces[LEGACY_MIGRATION_BUCKET]) {
        this.store.workspaces[key] = this.store.workspaces[LEGACY_MIGRATION_BUCKET]
        delete this.store.workspaces[LEGACY_MIGRATION_BUCKET]
      } else {
        this.store.workspaces[key] = createEmptyWorkspaceBucket()
      }
    }
    return this.store.workspaces[key]
  }

  constructor(private readonly orca: OrcaWorkerApi) {
    const self = this
    this.persisted = {
      get runs() { return self.getActiveWorkspaceBucket().runs },
      set runs(v) { self.getActiveWorkspaceBucket().runs = v },
      get pendingGates() { return self.getActiveWorkspaceBucket().pendingGates },
      set pendingGates(v) { self.getActiveWorkspaceBucket().pendingGates = v },
      get prGroups() { return self.getActiveWorkspaceBucket().prGroups },
      set prGroups(v) { self.getActiveWorkspaceBucket().prGroups = v },
      get inboxIssues() { return self.getActiveWorkspaceBucket().inboxIssues },
      set inboxIssues(v) { self.getActiveWorkspaceBucket().inboxIssues = v },
      get dismissedIssueKeys() { return self.getActiveWorkspaceBucket().dismissedIssueKeys },
      set dismissedIssueKeys(v) { self.getActiveWorkspaceBucket().dismissedIssueKeys = v },
      get autoPilotEnabled() { return self.getActiveWorkspaceBucket().autoPilotEnabled },
      set autoPilotEnabled(v) { self.getActiveWorkspaceBucket().autoPilotEnabled = v },
      get issueSync() { return self.getActiveWorkspaceBucket().issueSync },
      set issueSync(v) { self.getActiveWorkspaceBucket().issueSync = v },
      get lastSyncedAt() { return self.getActiveWorkspaceBucket().lastSyncedAt },
      set lastSyncedAt(v) { self.getActiveWorkspaceBucket().lastSyncedAt = v },
      get recentNotices() { return self.getActiveWorkspaceBucket().recentNotices },
      set recentNotices(v) { self.getActiveWorkspaceBucket().recentNotices = v },
      get agentStats() { return self.store.agentStats },
      set agentStats(v) { self.store.agentStats = v },
      get roleMapping() { return self.store.roleMapping },
      set roleMapping(v) { self.store.roleMapping = v }
    }
    this.imBridge = new HarborImBridgeManager(
      orca.secrets,
      async (decision) => {
        await this.resolveHumanGate({
          gateId: decision.gateId,
          decision: decision.decision,
          overrideAgent: decision.overrideAgent,
          comment: `Approved remotely by ${decision.actor} via Mobile IM`
        })
      },
      (msg) => orca.log(msg)
    )
  }

  async initialize(): Promise<void> {
    await this.loadPersisted()
    await this.refreshActiveRootWorkspace()
    const settings = await this.orca.settings.get()
    await this.syncSettingsIntoProfile(settings)
    await this.imBridge.startConfiguredBridges(Boolean(settings.enableImBridge))
    this.configurePollTimer(Number(settings.pollIntervalSec ?? 120))
    this.configureLockHeartbeatTimer()
    await this.updateStatusBar()
    // Non-blocking background probe of installed CLI agents, models, and gh auth
    void this.probeHostAndAlignDefaults(false)
  }

  dispose(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.lockHeartbeatTimer) {
      clearInterval(this.lockHeartbeatTimer)
      this.lockHeartbeatTimer = null
    }
    if (this.watchDebounceTimer) {
      clearTimeout(this.watchDebounceTimer)
      this.watchDebounceTimer = null
    }
    if (this.pipelineWatcher) {
      try {
        this.pipelineWatcher.close()
      } catch {
        // ignore
      }
      this.pipelineWatcher = null
      this.watchedPipelinePath = null
    }
    this.imBridge.stopAll()
  }

  private ensurePipelineFileWatcher(): void {
    const nextPath =
      this.rootPath && hasHarborWorkspace(this.rootPath)
        ? getHarborPaths(this.rootPath).pipelineYaml
        : null
    if (nextPath === this.watchedPipelinePath) return

    if (this.pipelineWatcher) {
      try {
        this.pipelineWatcher.close()
      } catch {
        // ignore
      }
      this.pipelineWatcher = null
      this.watchedPipelinePath = null
    }
    if (!nextPath || !existsSync(nextPath)) return
    try {
      this.watchedPipelinePath = nextPath
      this.pipelineWatcher = watch(nextPath, () => {
        if (this.watchDebounceTimer) clearTimeout(this.watchDebounceTimer)
        this.watchDebounceTimer = setTimeout(() => {
          void this.broadcastState()
        }, 160)
      })
      ;(this.pipelineWatcher as unknown as { unref?: () => void }).unref?.()
    } catch {
      // ignore fs.watch unsupported filesystems
    }
  }

  configurePollTimer(intervalSec: number): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.lockHeartbeatTimer) {
      clearInterval(this.lockHeartbeatTimer)
      this.lockHeartbeatTimer = null
    }
    if (intervalSec >= 15) {
      this.pollTimer = setInterval(() => {
        void this.pollAndSyncNow()
      }, intervalSec * 1000)
      this.pollTimer.unref?.()
    }
  }

  private configureLockHeartbeatTimer(): void {
    if (this.lockHeartbeatTimer) {
      clearInterval(this.lockHeartbeatTimer)
    }
    // Renew owned Git-CAS leases every 15 minutes & sweep expired completed worktrees
    this.lockHeartbeatTimer = setInterval(() => {
      void this.maintainLocksAndWorktrees()
    }, 15 * 60_000)
    this.lockHeartbeatTimer.unref?.()
  }

  async maintainLocksAndWorktrees(): Promise<void> {
    if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) return
    const settings = await this.orca.settings.get()
    const leaseMins = Number(settings.lockLeaseMinutes ?? 120)
    const retentionHours = Number(settings.worktreeRetentionHours ?? 24)
    const me = getMachineIdentity()

    for (const run of this.persisted.runs) {
      if (run.stage === 'completed' || run.stage === 'closed_invalid') continue
      if (run.lockHolder === me) {
        await this.locks.renewLock(this.rootPath, run.issueKey, run.stage, leaseMins)
      }
    }

    const manifest = loadWorkspaceManifest(this.rootPath)
    const cleaned = await sweepExpiredWorktrees(
      this.rootPath,
      this.persisted.runs,
      manifest,
      retentionHours
    )
    if (cleaned > 0) {
      await this.savePersisted()
    }
  }

  async syncSettingsIntoProfile(settings: Record<string, JsonValue>): Promise<void> {
    const next: LocalRoleProfileMapping = {
      ...this.persisted.roleMapping,
      coderAgent:
        (settings.defaultCoderAgent as OrcaAgentKind | undefined) ??
        this.persisted.roleMapping.coderAgent,
      coderModel:
        typeof settings.defaultCoderModel === 'string'
          ? settings.defaultCoderModel
          : this.persisted.roleMapping.coderModel,
      reviewerAgent:
        (settings.defaultReviewerAgent as OrcaAgentKind | undefined) ??
        this.persisted.roleMapping.reviewerAgent,
      reviewerModel:
        typeof settings.defaultReviewerModel === 'string'
          ? settings.defaultReviewerModel
          : this.persisted.roleMapping.reviewerModel,
      fallbackAgent:
        (settings.fallbackAgent as OrcaAgentKind | 'none' | undefined) ??
        this.persisted.roleMapping.fallbackAgent
    }
    this.persisted.roleMapping = next
  }

  private async loadPersisted(): Promise<void> {
    const v2 = await this.orca.storage.get(STORAGE_STATE_KEY_V2)
    if (v2 && typeof v2 === 'object' && !Array.isArray(v2)) {
      const parsed = v2 as unknown as Partial<PersistedStoreV2>
      const rawWorkspaces =
        parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : {}
      const cleanWorkspaces: Record<string, WorkspaceRuntimeBucket> = {}
      for (const [k, b] of Object.entries(rawWorkspaces)) {
        if (!b || typeof b !== 'object') continue
        cleanWorkspaces[k] = {
          runs: Array.isArray(b.runs) ? b.runs : [],
          pendingGates: Array.isArray(b.pendingGates) ? b.pendingGates : [],
          prGroups: Array.isArray(b.prGroups) ? b.prGroups : [],
          inboxIssues: Array.isArray(b.inboxIssues) ? b.inboxIssues : [],
          dismissedIssueKeys: Array.isArray(b.dismissedIssueKeys) ? b.dismissedIssueKeys : [],
          autoPilotEnabled: Boolean(b.autoPilotEnabled),
          issueSync:
            b.issueSync && typeof b.issueSync === 'object'
              ? b.issueSync
              : { ok: true, authRequired: false, checkedAt: null },
          lastSyncedAt: typeof b.lastSyncedAt === 'number' ? b.lastSyncedAt : null,
          recentNotices: Array.isArray(b.recentNotices) ? b.recentNotices : []
        }
      }
      this.store = {
        version: 2,
        roleMapping: { ...DEFAULT_ROLE_MAPPING, ...(parsed.roleMapping ?? {}) },
        agentStats:
          parsed.agentStats && typeof parsed.agentStats === 'object' ? parsed.agentStats : {},
        workspaces: cleanWorkspaces
      }
      return
    }

    const stored = await this.orca.storage.get(LEGACY_STORAGE_STATE_KEY)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      const data = stored as unknown as Partial<PersistedRuntimeData>
      this.store = {
        version: 2,
        roleMapping: { ...DEFAULT_ROLE_MAPPING, ...(data.roleMapping ?? {}) },
        agentStats: data.agentStats && typeof data.agentStats === 'object' ? data.agentStats : {},
        workspaces: {
          [LEGACY_MIGRATION_BUCKET]: {
            runs: Array.isArray(data.runs) ? data.runs : [],
            pendingGates: Array.isArray(data.pendingGates) ? data.pendingGates : [],
            prGroups: Array.isArray(data.prGroups) ? data.prGroups : [],
            inboxIssues: Array.isArray(data.inboxIssues) ? data.inboxIssues : [],
            dismissedIssueKeys: Array.isArray(data.dismissedIssueKeys)
              ? data.dismissedIssueKeys
              : [],
            autoPilotEnabled: Boolean(data.autoPilotEnabled),
            issueSync:
              data.issueSync && typeof data.issueSync === 'object'
                ? data.issueSync
                : { ok: true, authRequired: false, checkedAt: null },
            lastSyncedAt: typeof data.lastSyncedAt === 'number' ? data.lastSyncedAt : null,
            recentNotices: Array.isArray(data.recentNotices) ? data.recentNotices : []
          }
        }
      }
    }
  }

  private async savePersisted(): Promise<void> {
    const cleanJson = JSON.parse(JSON.stringify(this.store)) as JsonValue
    await this.orca.storage.set(STORAGE_STATE_KEY_V2, cleanJson)
  }

  private pushNotice(msg: string): void {
    this.orca.log(msg)
    this.persisted.recentNotices = [
      `${new Date().toISOString().slice(11, 19)} ${msg}`,
      ...this.persisted.recentNotices
    ].slice(0, 15)
  }

  private resolveOrchestrationRoot(candidatePath: string): string {
    const resolved = path.resolve(candidatePath)
    if (isOsHomeDirectory(resolved)) return resolved
    const selfIsGit = existsSync(path.join(resolved, '.git'))
    // Climb up to 3 ancestor levels:
    // - If a sub-repository is focused (e.g. MoonSystem/Projects/MoonServ), anchor on the orchestration root (MoonSystem).
    // - If a plain subfolder inside a Git repo is focused (e.g. repo/templates), anchor on the enclosing Git root.
    let cur = resolved
    let enclosingGitRoot: string | null = null
    for (let depth = 0; depth < 3; depth++) {
      const parent = path.dirname(cur)
      if (!parent || parent === cur || isOsHomeDirectory(parent)) break
      if (
        hasHarborWorkspace(parent) ||
        existsSync(path.join(parent, 'workspace.manifest.yaml')) ||
        existsSync(path.join(parent, 'workspace.manifest.json'))
      ) {
        return parent
      }
      if (!selfIsGit && !enclosingGitRoot && existsSync(path.join(parent, '.git'))) {
        enclosingGitRoot = parent
      }
      cur = parent
    }
    return enclosingGitRoot ?? resolved
  }

  async probeHostAndAlignDefaults(forceRefresh = true): Promise<HarborDashboardState> {
    const snap = await this.hostProber.probeHost(this.orcaCli, forceRefresh)
    const installedIds = snap.agents.filter((a) => a.installed).map((a) => a.id)
    if (installedIds.length > 0) {
      const instSet = new Set(installedIds)
      const primary = installedIds[0]
      const secondary = installedIds.find((id) => id !== primary) ?? primary
      const tertiary = installedIds.find((id) => id !== primary && id !== secondary) ?? secondary

      const rm = this.persisted.roleMapping
      let changed = false
      if (!instSet.has(rm.coderAgent)) {
        rm.coderAgent = primary
        changed = true
      }
      if (!instSet.has(rm.reviewerAgent)) {
        rm.reviewerAgent = rm.coderAgent === secondary ? tertiary : secondary
        changed = true
      }
      if (!instSet.has(rm.triageAgent)) {
        rm.triageAgent = secondary
        changed = true
      }
      if (rm.fallbackAgent !== 'none' && !instSet.has(rm.fallbackAgent)) {
        rm.fallbackAgent = tertiary !== rm.coderAgent ? tertiary : 'none'
        changed = true
      }
      if (changed) {
        await this.savePersisted()
      }
    }
    return this.broadcastState()
  }

  private extractPipelineSlots(rootPath: string | null): string[] {
    const defaults = ['triage', 'coder', 'reviewer']
    if (!rootPath || !hasHarborWorkspace(rootPath)) return defaults
    const spec = loadPipelineSpec(rootPath)
    const found = new Set<string>(defaults)
    for (const node of spec.nodes) {
      if (typeof node.config.agentSlot === 'string' && node.config.agentSlot.trim()) {
        found.add(node.config.agentSlot.trim())
      }
    }
    return [...found]
  }

  private async collectSavedTrackerTokens(): Promise<string[]> {
    const keys = [
      'tracker.github.token',
      'tracker.gitlab.token',
      'tracker.gitea.token',
      'tracker.jira.token',
      'tracker.zentao.token'
    ]
    const saved: string[] = []
    for (const k of keys) {
      const val = await this.orca.secrets.get(k)
      if (val && val.trim()) saved.push(k)
    }
    return saved
  }

  async getEditorMetadata(): Promise<PipelineEditorMetadata> {
    await this.refreshActiveRootWorkspace()
    const initialized = hasHarborWorkspace(this.rootPath)
    const manifest = initialized && this.rootPath ? loadWorkspaceManifest(this.rootPath) : null
    const hostSnap = this.hostProber.getCachedSnapshot()
    if (hostSnap.probedAt === 0) {
      void this.probeHostAndAlignDefaults(false)
    }

    const roleFiles: string[] = []
    const sopFiles: string[] = []
    const filePreviews: Record<string, string> = {}
    if (this.rootPath) {
      const hp = getHarborPaths(this.rootPath)
      if (existsSync(hp.rolesDir)) {
        for (const f of readdirSync(hp.rolesDir).sort()) {
          if (f.endsWith('.md')) roleFiles.push(`.harbor/roles/${f}`)
        }
      }
      for (const sopRelDir of ['sops', 'docs/sops', '.harbor/sops']) {
        const abs = path.join(this.rootPath, sopRelDir)
        if (existsSync(abs)) {
          for (const f of readdirSync(abs).sort()) {
            if (f.endsWith('.md')) sopFiles.push(`${sopRelDir}/${f}`)
          }
        }
      }
      for (const rel of [...roleFiles, ...sopFiles]) {
        const abs = path.join(this.rootPath, rel)
        if (existsSync(abs)) {
          try {
            filePreviews[rel] = readFileSync(abs, 'utf8').trim().slice(0, 420)
          } catch {
            // ignore unreadable preview
          }
        }
      }
    }

    const slots = this.extractPipelineSlots(this.rootPath)
    const rm = this.persisted.roleMapping
    const roleSlots: RoleSlotBinding[] = slots.map((slot) => {
      if (slot === 'triage') {
        return {
          slot,
          label: 'Triage (只读初审)',
          agent: rm.triageAgent,
          model: rm.triageModel,
          effort: rm.triageEffort || 'medium'
        }
      }
      if (slot === 'coder') {
        return {
          slot,
          label: 'Coder (主力编码)',
          agent: rm.coderAgent,
          model: rm.coderModel,
          effort: rm.coderEffort || 'high'
        }
      }
      if (slot === 'reviewer') {
        return {
          slot,
          label: 'Reviewer (异构复核)',
          agent: rm.reviewerAgent,
          model: rm.reviewerModel,
          effort: rm.reviewerEffort || 'high'
        }
      }
      const custom = rm.customSlots?.[slot]
      return {
        slot,
        label: slot,
        agent: custom?.agent ?? rm.coderAgent,
        model: custom?.model ?? '',
        effort: custom?.effort ?? 'high'
      }
    })

    return {
      projectName: manifest?.projectName ?? (this.rootPath ? path.basename(this.rootPath) : 'Harbor'),
      initialized,
      subRepos: (manifest?.subRepos ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        relativePath: s.relativePath
      })),
      roleFiles:
        roleFiles.length > 0
          ? roleFiles
          : ['.harbor/roles/triage.md', '.harbor/roles/coder.md', '.harbor/roles/reviewer.md'],
      sopFiles:
        sopFiles.length > 0
          ? sopFiles
          : ['.harbor/sops/coding-standards.md', '.harbor/sops/review-checklist.md'],
      filePreviews,
      agents: hostSnap.agents,
      roleSlots
    }
  }

  async selectWorkspaceManually(targetPath: string): Promise<HarborDashboardState> {
    if (targetPath && existsSync(targetPath)) {
      this.userPinnedPath = this.resolveOrchestrationRoot(targetPath)
      this.rootPath = this.userPinnedPath
    }
    return this.broadcastState()
  }

  async refreshActiveRootWorkspace(hintWorkspaceId?: string, clearPin = false): Promise<string | null> {
    if (clearPin) {
      this.userPinnedPath = null
    }
    try {
      const [ctx, workspacesRes, projectsRes] = await Promise.all([
        this.orca.host.call('workspace.readContext'),
        this.orca.host.call('workspace.list', { includeStatus: true }),
        this.orca.host.call('project.list')
      ])

      const localWorkspaces = workspacesRes.workspaces.filter(
        (w) => (!w.hostId || w.hostId === 'local') && Boolean(w.path)
      )
      const localProjects = projectsRes.projects.filter(
        (p) => (!p.hostId || p.hostId === 'local') && Boolean(p.path)
      )

      // Build clean deduplicated list of available root projects/workspaces for the UI switcher
      const optionMap = new Map<string, AvailableWorkspaceOption>()
      for (const proj of localProjects) {
        const root = this.resolveOrchestrationRoot(proj.path)
        optionMap.set(root, {
          path: root,
          name: path.basename(root) || proj.name,
          initialized: hasHarborWorkspace(root),
          isHomeDir: isOsHomeDirectory(root)
        })
      }
      for (const ws of localWorkspaces) {
        const root = this.resolveOrchestrationRoot(ws.path)
        if (!optionMap.has(root)) {
          optionMap.set(root, {
            path: root,
            name: path.basename(root) || ws.name,
            initialized: hasHarborWorkspace(root),
            isHomeDir: isOsHomeDirectory(root)
          })
        }
      }

      const allOptions = [...optionMap.values()]
      const nonHomeOptions = allOptions.filter((o) => !o.isHomeDir)
      this.availableWorkspaces = nonHomeOptions.length > 0 ? nonHomeOptions : allOptions

      // 1. Respect manual pin if still valid and no fresh focus switch superseded it
      if (this.userPinnedPath && optionMap.has(this.userPinnedPath)) {
        this.rootPath = this.userPinnedPath
        return this.rootPath
      }

      // 2. Match explicitly focused workspace from panel hint or `workspace.readContext()`
      const targetWsId = hintWorkspaceId || ctx?.workspaceId
      if (targetWsId) {
        const focused = localWorkspaces.find(
          (w) =>
            w.id === targetWsId ||
            w.id.endsWith(`::${targetWsId}`) ||
            w.id.includes(targetWsId) ||
            targetWsId.includes(w.id)
        )
        if (focused?.path && (!isOsHomeDirectory(focused.path) || nonHomeOptions.length === 0)) {
          this.rootPath = this.resolveOrchestrationRoot(focused.path)
          return this.rootPath
        }
      }

      // Match by displayName/branch from `workspace.readContext()` when workspaceId format differs
      if (ctx?.displayName && ctx.displayName !== '~') {
        const byName = localWorkspaces.find(
          (w) =>
            !isOsHomeDirectory(w.path) &&
            (w.name === ctx.displayName ||
              w.project === ctx.displayName ||
              (ctx.branch && w.branch === ctx.branch))
        )
        if (byName?.path) {
          this.rootPath = this.resolveOrchestrationRoot(byName.path)
          return this.rootPath
        }
      }

      // 3. Prefer active / most recently active non-home workspace!
      const realWorkspaces = localWorkspaces.filter((w) => !isOsHomeDirectory(w.path))
      if (realWorkspaces.length > 0) {
        const sorted = [...realWorkspaces].sort((a, b) => {
          const aAct = a.status?.lastActivityAt ?? 0
          const bAct = b.status?.lastActivityAt ?? 0
          if (aAct !== bAct) return bAct - aAct
          const aActive = a.status?.state === 'active' || a.status?.state === 'working' ? 1 : 0
          const bActive = b.status?.state === 'active' || b.status?.state === 'working' ? 1 : 0
          return bActive - aActive
        })
        // In Orca, newly added projects appear at the end when lastActivityAt is 0
        const hasActivity = sorted.some((w) => (w.status?.lastActivityAt ?? 0) > 0)
        const chosen = hasActivity ? sorted[0] : realWorkspaces[realWorkspaces.length - 1]
        this.rootPath = this.resolveOrchestrationRoot(chosen.path)
        return this.rootPath
      }

      // 4. Prefer most recently added non-home project from `project.list()`
      const realProjects = localProjects.filter((p) => !isOsHomeDirectory(p.path))
      if (realProjects.length > 0) {
        const newestProj = realProjects[realProjects.length - 1]
        this.rootPath = this.resolveOrchestrationRoot(newestProj.path)
        return this.rootPath
      }

      // 5. Fallback only when OS home directory is literally the sole workspace
      const fallback = localWorkspaces[0]?.path ?? localProjects[0]?.path ?? null
      this.rootPath = fallback
      return this.rootPath
    } catch {
      return this.rootPath
    }
  }

  async buildDashboardState(hintWorkspaceId?: string): Promise<HarborDashboardState> {
    await this.refreshActiveRootWorkspace(hintWorkspaceId)
    const settings = await this.orca.settings.get()
    const langSetting =
      settings.language === 'zh-CN' || settings.language === 'en' ? settings.language : 'auto'
    const initialized = hasHarborWorkspace(this.rootPath)
    const manifest = initialized && this.rootPath ? loadWorkspaceManifest(this.rootPath) : null
    const paths = this.rootPath ? getHarborPaths(this.rootPath) : null

    let registeredPaths = new Set<string>()
    try {
      const projRes = await this.orca.host.call('project.list')
      registeredPaths = new Set(projRes.projects.map((p) => p.path))
    } catch {
      // ignore on mock host without projects
    }

    const repos =
      initialized && this.rootPath && manifest
        ? await collectWorkspaceTelemetry(this.rootPath, manifest, registeredPaths)
        : []

    // Enrich open PR counts from tracked PR groups
    for (const row of repos) {
      const openGroupPrs = this.persisted.prGroups
        .flatMap((g) => g.items)
        .filter((it) => it.subRepoId === row.id && it.state === 'open')
      row.openPrCount = Math.max(row.openPrCount, openGroupPrs.length)
      if (openGroupPrs.some((p) => p.ciStatus === 'failure')) row.ciStatus = 'failure'
      else if (openGroupPrs.some((p) => p.ciStatus === 'pending')) row.ciStatus = 'pending'
      else if (openGroupPrs.length > 0) row.ciStatus = 'success'
    }

    const locks = await this.locks.listLocks(this.rootPath)
    const fileConflicts = await detectCrossRunFileConflicts(
      this.rootPath,
      this.persisted.runs,
      manifest
    )
    const lessons = this.knowledge.loadLessons(this.rootPath)
    const contracts = this.knowledge.scanRepoContracts(this.rootPath, manifest)

    const funnel: FunnelMetrics = {
      pendingTriage: this.persisted.runs.filter(
        (r) => r.stage === 'queued' || r.stage === 'enriching' || r.stage === 'triaging'
      ).length,
      awaitingHumanGate: this.persisted.pendingGates.length,
      codingAndReviewing: this.persisted.runs.filter(
        (r) => r.stage === 'coding' || r.stage === 'creating_prs' || r.stage === 'cross_reviewing'
      ).length,
      readyToMergeGroups: this.persisted.prGroups.filter((g) =>
        g.items.some((it) => it.state === 'open')
      ).length,
      completedCount: this.persisted.runs.filter((r) => r.stage === 'completed').length,
      activeLocksCount: locks.filter((l) => !l.expired).length
    }

    const hostSnap = this.hostProber.getCachedSnapshot()
    const installedAgents = hostSnap.agents.filter((a) => a.installed).map((a) => a.id)
    const trackedAgents: OrcaAgentKind[] =
      installedAgents.length > 0 ? installedAgents : ['codex', 'antigravity', 'zcode']
    for (const ag of trackedAgents) {
      if (!this.persisted.agentStats[ag]) {
        this.persisted.agentStats[ag] = {
          agent: ag,
          totalDispatches: 0,
          firstPassApprovals: 0,
          totalRepairRounds: 0,
          failoverTriggers: 0,
          activeSessions: 0
        }
      }
    }

    await this.imBridge.refreshSavedKeyringPresence()
    const savedTrackerTokens = await this.collectSavedTrackerTokens()
    const hostEnv: HostAuthAndAgentsStatus = {
      agents: hostSnap.agents,
      ghAuthenticated: hostSnap.ghAuthenticated,
      ghAccount: hostSnap.ghAccount,
      savedTrackerTokens,
      probedAt: hostSnap.probedAt
    }
    this.ensurePipelineFileWatcher()
    const pipelineSlots = this.extractPipelineSlots(this.rootPath)
    const activePipelineSpec =
      initialized && this.rootPath ? loadPipelineSpec(this.rootPath) : buildPipelineFromPreset('dual_gate')
    const activePresetId = detectActivePresetId(activePipelineSpec)
    const pipelineCapabilitiesZh = summarizePipelineCapabilities(activePipelineSpec, true)
    const pipelineCapabilitiesEn = summarizePipelineCapabilities(activePipelineSpec, false)
    const pipelineSteps = projectOrderedPipelineSteps(
      activePipelineSpec,
      this.persisted.roleMapping,
      langSetting !== 'en'
    )
    const reviewRouter = activePipelineSpec.nodes.find(
      (n) => n.kind === 'condition_router' && n.config.field === 'reviewVerdict'
    )
    const enginePrefs: HarborEnginePrefs = {
      pollIntervalSec: Number(settings.pollIntervalSec ?? 120),
      autoClaimLock: settings.autoClaimLock !== false,
      lockLeaseMinutes: Number(settings.lockLeaseMinutes ?? 120),
      maxReviewRounds: Number(reviewRouter?.config.maxLoopCount ?? settings.maxReviewRounds ?? 2),
      worktreeRetentionHours: Number(settings.worktreeRetentionHours ?? 24)
    }

    let discovery: OnboardingDiscoveryView | null = null
    if (!initialized && this.rootPath && existsSync(this.rootPath)) {
      const report = await inspectProjectForOnboarding(this.rootPath)
      discovery = {
        rootPath: report.rootPath,
        isHomeDir: report.isHomeDir,
        suggestedProjectName: report.suggestedProjectName,
        rootGitInitialized: report.rootGitInitialized,
        rootBranch: report.rootBranch,
        rootRemoteSlug: report.rootRemote?.slug ?? null,
        rootRemoteProvider: report.rootRemote?.provider ?? null,
        suggestedIssueProvider: report.suggestedIssueProvider,
        suggestedIssueRepo: report.suggestedIssueRepo,
        subRepoCandidates: report.subRepoCandidates,
        manifestFile: report.assets.manifestFile,
        detectedVersion: report.assets.detectedVersion,
        sopFiles: report.assets.sopFiles,
        skillNames: report.assets.skillNames,
        agentDocFiles: report.assets.agentDocFiles
      }
    }

    const detectedWorkflows = scanRepoWorkflowFiles(this.rootPath, manifest)
    const dismissedSet = new Set(this.persisted.dismissedIssueKeys)
    const visibleInboxIssues = this.persisted.inboxIssues.filter((it) => !dismissedSet.has(it.key))

    return JSON.parse(
      JSON.stringify({
        initialized,
        rootWorkspacePath: this.rootPath,
        rootProjectName:
          manifest?.projectName ??
          discovery?.suggestedProjectName ??
          (this.rootPath ? path.basename(this.rootPath) : 'Harbor'),
        availableWorkspaces: this.availableWorkspaces,
        discovery,
        pipelinePath: initialized && paths ? paths.pipelineYaml : null,
        pipelineSlots,
        pipelineSteps,
        activePresetId,
        pipelineCapabilitiesZh,
        pipelineCapabilitiesEn,
        enginePrefs,
        hostEnv,
        issueSource: manifest?.issueSource ?? null,
        issueSync: this.persisted.issueSync,
        autoPilotEnabled: this.persisted.autoPilotEnabled,
        inboxIssues: visibleInboxIssues,
        detectedWorkflows,
        localeOverride: langSetting,
        lastSyncedAt: this.persisted.lastSyncedAt,
        syncInProgress: this.syncInProgress,
        holderIdentity: getMachineIdentity(),
        funnel,
        repos,
        pendingGates: this.persisted.pendingGates,
        prGroups: this.persisted.prGroups,
        runs: this.persisted.runs.slice(0, 30),
        locks,
        fileConflicts,
        lessons,
        contracts,
        agentStats: Object.values(this.persisted.agentStats),
        imMasterEnabled: Boolean(settings.enableImBridge),
        imBridges: this.imBridge.getStatuses(),
        roleMapping: this.persisted.roleMapping,
        recentNotices: this.persisted.recentNotices
      })
    ) as HarborDashboardState
  }

  async broadcastState(): Promise<HarborDashboardState> {
    await this.savePersisted()
    await this.updateStatusBar()
    const state = await this.buildDashboardState()
    this.orca.panels.post('harbor.stateChanged', state)
    return state
  }

  private async updateStatusBar(): Promise<void> {
    const gates = this.persisted.pendingGates.length
    const active = this.persisted.runs.filter(
      (r) => r.stage === 'coding' || r.stage === 'cross_reviewing' || r.stage === 'triaging'
    ).length
    const tone = gates > 0 ? 'warning' : active > 0 ? 'accent' : 'neutral'
    const text =
      gates > 0
        ? `Harbor: ${gates} Gate${gates > 1 ? 's' : ''}`
        : active > 0
          ? `Harbor: ${active} Running`
          : 'Harbor'
    try {
      await this.orca.host.call('statusBar.update', {
        id: 'harbor-status',
        text,
        tone,
        tooltip: `Harbor Workflow Engine — ${gates} pending human gates, ${active} active runs`
      })
    } catch {
      // Ignore if host doesn't display status bar
    }
  }

  async scaffoldInCurrentWorkspace(input: ScaffoldWorkspaceInput): Promise<HarborDashboardState> {
    const targetRoot = this.rootPath ?? process.cwd()
    this.rootPath = targetRoot
    const manifest = await scaffoldHarborWorkspace(targetRoot, input)
    this.pushNotice(`Initialized .harbor workspace for "${manifest.projectName}"`)
    return this.broadcastState()
  }

  async initAndCloneSubRepos(): Promise<HarborDashboardState> {
    if (!this.rootPath) return this.buildDashboardState()
    const manifest = loadWorkspaceManifest(this.rootPath)
    if (!manifest) return this.buildDashboardState()

    const res = await initializeAndRegisterSubRepos(this.rootPath, manifest, this.orcaCli)
    this.pushNotice(
      `Sub-repos initialized (cloned: ${res.cloned.length}, registered: ${res.registered.length}${
        res.errors.length ? `, errors: ${res.errors.length}` : ''
      })`
    )
    return this.broadcastState()
  }

  async applyPipelinePreset(presetId: WorkflowPresetId): Promise<HarborDashboardState> {
    if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) {
      return this.buildDashboardState()
    }
    const manifest = loadWorkspaceManifest(this.rootPath)
    const paths = getHarborPaths(this.rootPath)
    const nextSpec = buildPipelineFromPreset(presetId, manifest?.linkedSopFiles)
    writeFileSync(paths.pipelineYaml, `${stringifyYaml(nextSpec)}\n`, 'utf8')
    this.pushNotice(`Switched pipeline preset to ${presetId}`)
    return this.broadcastState()
  }

  private sameFsPath(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) return false
    if (a === b) return true
    const norm = (p: string): string => {
      try {
        return realpathSync(p)
      } catch {
        return path.resolve(p)
      }
    }
    return norm(a) === norm(b)
  }

  async openPipelineCanvas(): Promise<{ opened: boolean; path: string | null }> {
    if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) {
      return { opened: false, path: null }
    }
    return this.openWorkspaceFile('.harbor/pipeline.harbor.yaml')
  }

  async openWorkspaceFile(relativePath: string): Promise<{ opened: boolean; path: string | null }> {
    if (!this.rootPath || !relativePath.trim()) {
      return { opened: false, path: null }
    }
    let rootResolved = path.resolve(this.rootPath)
    try {
      rootResolved = realpathSync(this.rootPath)
    } catch {
      // keep path.resolve fallback
    }
    const targetCandidate = path.resolve(rootResolved, relativePath.trim())
    if (
      targetCandidate !== rootResolved &&
      !targetCandidate.startsWith(`${rootResolved}${path.sep}`)
    ) {
      return { opened: false, path: null }
    }
    if (!existsSync(targetCandidate)) {
      return { opened: false, path: targetCandidate }
    }
    let targetAbs = targetCandidate
    try {
      targetAbs = realpathSync(targetCandidate)
    } catch {
      // keep candidate
    }
    if (
      targetAbs !== rootResolved &&
      !targetAbs.startsWith(`${rootResolved}${path.sep}`)
    ) {
      return { opened: false, path: null }
    }
    const cleanRel = path.relative(rootResolved, targetAbs).split(path.sep).join('/')
    try {
      const wsList = await this.orca.host.call('workspace.list')
      const matchingWs = wsList.workspaces.find((w) => this.sameFsPath(w.path, rootResolved))
      if (matchingWs) {
        await this.orca.host.call('editor.open', {
          workspaceId: matchingWs.id,
          path: cleanRel
        })
        return { opened: true, path: targetAbs }
      }
    } catch {
      // fallback to Orca CLI
    }
    const cliRes = await execCommand(this.orcaCli, ['file', 'open', targetAbs, '--focus'], {
      cwd: rootResolved,
      timeoutMs: 8_000
    })
    return { opened: cliRes.code === 0, path: targetAbs }
  }

  async updateEnginePrefs(patch: Partial<HarborEnginePrefs>): Promise<HarborDashboardState> {
    if (patch.pollIntervalSec !== undefined) {
      const sec = Math.max(0, Math.min(86400, Math.round(Number(patch.pollIntervalSec) || 0)))
      await this.orca.settings.set('pollIntervalSec', sec).catch(() => undefined)
      this.configurePollTimer(sec)
    }
    if (patch.autoClaimLock !== undefined) {
      await this.orca.settings.set('autoClaimLock', Boolean(patch.autoClaimLock)).catch(() => undefined)
    }
    if (patch.lockLeaseMinutes !== undefined) {
      const mins = Math.max(10, Math.min(1440, Math.round(Number(patch.lockLeaseMinutes) || 120)))
      await this.orca.settings.set('lockLeaseMinutes', mins).catch(() => undefined)
    }
    if (patch.worktreeRetentionHours !== undefined) {
      const hrs = Math.max(0, Math.min(720, Math.round(Number(patch.worktreeRetentionHours) || 0)))
      await this.orca.settings.set('worktreeRetentionHours', hrs).catch(() => undefined)
    }
    if (patch.maxReviewRounds !== undefined) {
      const rounds = Math.max(1, Math.min(5, Math.round(Number(patch.maxReviewRounds) || 2)))
      await this.orca.settings.set('maxReviewRounds', rounds).catch(() => undefined)
      if (this.rootPath && hasHarborWorkspace(this.rootPath)) {
        const spec = loadPipelineSpec(this.rootPath)
        let touched = false
        for (const n of spec.nodes) {
          if (n.kind === 'condition_router' && n.config.field === 'reviewVerdict') {
            n.config.maxLoopCount = rounds
            touched = true
          }
        }
        if (touched) {
          writeFileSync(getHarborPaths(this.rootPath).pipelineYaml, `${stringifyYaml(spec)}\n`, 'utf8')
        }
      }
    }
    this.pushNotice('Updated Harbor runtime & worktree lifecycle preferences')
    return this.broadcastState()
  }

  async updateSubRepoConfig(input: {
    subRepoId: string
    dependsOn: string[]
    releaseWorkflows: string[]
    roleDescription?: string
  }): Promise<HarborDashboardState> {
    if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) {
      return this.buildDashboardState()
    }
    const manifest = loadWorkspaceManifest(this.rootPath)
    if (!manifest) return this.buildDashboardState()
    const target = manifest.subRepos.find((s) => s.id === input.subRepoId)
    if (!target) return this.buildDashboardState()

    const validOtherIds = new Set(
      manifest.subRepos.filter((s) => s.id !== input.subRepoId).map((s) => s.id)
    )
    target.dependsOn = input.dependsOn.filter((id) => validOtherIds.has(id))
    target.releaseWorkflows = input.releaseWorkflows.map((w) => w.trim()).filter(Boolean)
    if (input.roleDescription !== undefined) {
      const cleanDesc = input.roleDescription.trim()
      if (cleanDesc) target.roleDescription = cleanDesc
      else delete target.roleDescription
    }
    saveWorkspaceManifest(this.rootPath, manifest)
    this.pushNotice(`Updated topology & workflows for sub-repo "${target.name}"`)
    return this.broadcastState()
  }

  async openInOrcaBrowser(url: string): Promise<{ opened: boolean }> {
    const res = await execCommand(this.orcaCli, ['tab', 'create', '--url', url], {
      cwd: this.rootPath ?? undefined,
      timeoutMs: 8_000
    })
    return { opened: res.code === 0 }
  }

  async openWorkspaceTerminal(localPath: string, command?: string): Promise<{ opened: boolean }> {
    try {
      const wsList = await this.orca.host.call('workspace.list')
      const ws = wsList.workspaces.find((w) => w.path === localPath)
      if (ws) {
        const term = await this.orca.host.call('terminal.create', {
          workspaceId: ws.id,
          title: command ? `Harbor: ${command}` : `Harbor: ${path.basename(localPath)}`,
          ...(command ? { command } : {})
        })
        await this.orca.host.call('workspace.open', { workspaceId: ws.id })
        if (this.orca.host.has('terminal.focus')) {
          await this.orca.host.call('terminal.focus', { terminalId: term.terminalId })
        }
        return { opened: true }
      }
    } catch {
      // fallback
    }
    return { opened: false }
  }

  /** Polls configured external Issue Tracker, acquires Git atomic locks, and drives runs through the user's DAG. */
  async pollAndSyncNow(): Promise<HarborDashboardState> {
    if (this.syncInProgress) return this.buildDashboardState()
    this.syncInProgress = true
    try {
      if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) {
        this.persisted.lastSyncedAt = Date.now()
        return await this.broadcastState()
      }
      const manifest = loadWorkspaceManifest(this.rootPath)
      if (!manifest) return await this.broadcastState()

      const settings = await this.orca.settings.get()
      const useLock = settings.autoClaimLock !== false
      const leaseMins = Number(settings.lockLeaseMinutes ?? 120)
      const tokenKey = manifest.issueSource.tokenSecretKey || `tracker.${manifest.issueSource.provider}.token`
      const token = await this.orca.secrets.get(tokenKey)

      const fetchRes = await this.issueAdapter.fetchOpenIssuesDetailed(manifest.issueSource, token)
      this.persisted.issueSync = {
        ok: fetchRes.ok,
        authRequired: fetchRes.authRequired,
        ...(fetchRes.httpStatus ? { httpStatus: fetchRes.httpStatus } : {}),
        ...(fetchRes.errorMessage ? { errorMessage: fetchRes.errorMessage } : {}),
        checkedAt: Date.now()
      }

      if (fetchRes.ok) {
        this.persisted.inboxIssues = fetchRes.issues
        if (this.persisted.autoPilotEnabled) {
          const knownKeys = new Set([
            ...this.persisted.runs.map((r) => r.issueKey),
            ...this.persisted.dismissedIssueKeys
          ])
          for (const issue of fetchRes.issues) {
            if (knownKeys.has(issue.key)) continue
            if (useLock) {
              const claim = await this.locks.tryAcquireLock(
                this.rootPath,
                issue.key,
                'triaging',
                leaseMins
              )
              if (!claim.acquired) {
                this.pushNotice(
                  `Skipped ${issue.key} (locked by ${claim.existingHolder ?? 'teammate'})`
                )
                continue
              }
            }
            await this.startRunForIssue(issue, manifest)
          }
        }
      } else if (fetchRes.errorMessage) {
        this.pushNotice(fetchRes.errorMessage)
      }

      // Refresh open PR statuses
      for (const group of this.persisted.prGroups) {
        for (let i = 0; i < group.items.length; i++) {
          const item = group.items[i]
          if (item.state !== 'open') continue
          const sub = manifest.subRepos.find((s) => s.id === item.subRepoId)
          if (sub) {
            group.items[i] = await this.codeAdapter.refreshPrStatus(item, sub)
          }
        }
        this.recomputePrGroupPreflight(group)
      }

      this.persisted.lastSyncedAt = Date.now()
      return await this.broadcastState()
    } finally {
      this.syncInProgress = false
    }
  }

  async triageInboxIssue(issueKey: string): Promise<HarborDashboardState> {
    if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) {
      return this.buildDashboardState()
    }
    const manifest = loadWorkspaceManifest(this.rootPath)
    if (!manifest) return this.buildDashboardState()

    const existingRun = this.persisted.runs.find((r) => r.issueKey === issueKey)
    if (existingRun) return this.broadcastState()

    const issue = this.persisted.inboxIssues.find((it) => it.key === issueKey)
    if (!issue) return this.buildDashboardState()

    const settings = await this.orca.settings.get()
    if (settings.autoClaimLock !== false) {
      const leaseMins = Number(settings.lockLeaseMinutes ?? 120)
      const claim = await this.locks.tryAcquireLock(this.rootPath, issue.key, 'triaging', leaseMins)
      if (!claim.acquired) {
        this.pushNotice(`Issue ${issue.key} is already locked by ${claim.existingHolder ?? 'teammate'}`)
        return this.broadcastState()
      }
    }

    await this.startRunForIssue(issue, manifest)
    return this.broadcastState()
  }

  async dismissInboxIssue(issueKey: string): Promise<HarborDashboardState> {
    if (!this.persisted.dismissedIssueKeys.includes(issueKey)) {
      this.persisted.dismissedIssueKeys.push(issueKey)
    }
    return this.broadcastState()
  }

  async setAutoPilot(enabled: boolean): Promise<HarborDashboardState> {
    this.persisted.autoPilotEnabled = enabled
    if (enabled) {
      return this.pollAndSyncNow()
    }
    return this.broadcastState()
  }

  async updateIssueSourceConfig(input: {
    provider: IssueProviderKind
    repoOrProject: string
    baseUrl?: string
    isPublicCollectionRepo: boolean
  }): Promise<HarborDashboardState> {
    if (!this.rootPath || !hasHarborWorkspace(this.rootPath)) {
      return this.buildDashboardState()
    }
    const manifest = loadWorkspaceManifest(this.rootPath)
    if (!manifest) return this.buildDashboardState()

    manifest.issueSource = {
      ...manifest.issueSource,
      provider: input.provider,
      repoOrProject: input.repoOrProject.trim(),
      ...(input.baseUrl?.trim() ? { baseUrl: input.baseUrl.trim() } : { baseUrl: undefined }),
      isPublicCollectionRepo: input.isPublicCollectionRepo
    }
    saveWorkspaceManifest(this.rootPath, manifest)
    this.persisted.inboxIssues = []
    this.persisted.issueSync = { ok: true, authRequired: false, checkedAt: null }
    return this.pollAndSyncNow()
  }

  async focusRunTerminal(
    runId: string,
    subRepoId?: string
  ): Promise<{ opened: boolean; detail?: string }> {
    const run = this.persisted.runs.find((r) => r.runId === runId)
    if (!run) return { opened: false, detail: 'Run not found' }

    const bindings = Object.values(run.worktrees)
    const target = subRepoId ? run.worktrees[subRepoId] : bindings[0]

    if (target?.coderTerminalId) {
      const sw = await execCommand(
        this.orcaCli,
        ['terminal', 'switch', '--terminal', target.coderTerminalId],
        { timeoutMs: 5_000 }
      )
      if (sw.code === 0) return { opened: true }
    }
    if (target?.orcaWorkspaceId) {
      try {
        await this.orca.host.call('workspace.open', { workspaceId: target.orcaWorkspaceId })
        return { opened: true }
      } catch {
        // fallback below
      }
    }
    const openTargetPath = this.rootPath ?? target?.worktreePath
    if (openTargetPath) {
      return this.openWorkspaceTerminal(openTargetPath)
    }
    return { opened: false }
  }

  async completeCodingAndAdvance(runId: string): Promise<HarborDashboardState> {
    const run = this.persisted.runs.find((r) => r.runId === runId)
    if (!run || !this.rootPath || !hasHarborWorkspace(this.rootPath)) {
      return this.buildDashboardState()
    }
    const manifest = loadWorkspaceManifest(this.rootPath)
    const pipeline = loadPipelineSpec(this.rootPath)
    if (!manifest) return this.buildDashboardState()

    const coderNode =
      pipeline.nodes.find((n) => n.id === run.currentNodeId && n.kind === 'coding_agent') ??
      pipeline.nodes.find((n) => n.kind === 'coding_agent')
    const nextNode = coderNode ? this.findNextNode(pipeline, coderNode) : null
    if (nextNode) {
      run.currentNodeId = nextNode.id
      await this.advanceRunThroughDag(run, pipeline, manifest)
    }
    return this.broadcastState()
  }

  async createManualDryRun(
    title: string,
    body: string,
    targetSubRepos?: string[],
    createOnRemote?: boolean
  ): Promise<HarborDashboardState> {
    const manifest =
      this.rootPath && hasHarborWorkspace(this.rootPath)
        ? loadWorkspaceManifest(this.rootPath)
        : null
    const num = this.persisted.runs.length + 101
    const repoName = manifest?.issueSource.repoOrProject ?? 'local/dry-run'

    let issueToRun: ExternalIssue | null = null
    if (createOnRemote && manifest) {
      const tokenKey =
        manifest.issueSource.tokenSecretKey || `tracker.${manifest.issueSource.provider}.token`
      const token = await this.orca.secrets.get(tokenKey)
      const remoteCreated = await this.issueAdapter.createIssue(
        manifest.issueSource,
        title.trim(),
        body.trim() || title.trim(),
        token
      )
      if (remoteCreated.ok && remoteCreated.issue) {
        issueToRun = remoteCreated.issue
        this.persisted.inboxIssues = [
          remoteCreated.issue,
          ...this.persisted.inboxIssues.filter((i) => i.key !== remoteCreated.issue?.key)
        ]
      } else if (remoteCreated.error) {
        this.pushNotice(`远端建单失败（已转为本地流水线启动）：${remoteCreated.error}`)
      }
    }

    const syntheticIssue: ExternalIssue = issueToRun ?? {
      key: `local:${repoName}#${num}`,
      number: num,
      title: title.trim() || `Feature request #${num}`,
      body: body.trim() || title.trim(),
      author: getMachineIdentity(),
      labels: ['enhancement'],
      assignees: [],
      state: 'open',
      url: `https://github.com/${repoName}/issues/${num}`,
      provider: manifest?.issueSource.provider ?? 'github',
      repoOrProject: repoName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }

    if (this.rootPath) {
      await this.locks.tryAcquireLock(this.rootPath, syntheticIssue.key, 'triaging', 120)
    }

    const fallbackManifest: HarborWorkspaceManifest = manifest ?? {
      version: 1,
      projectName: 'Harbor Demo',
      issueSource: {
        id: 'local',
        provider: 'github',
        repoOrProject: repoName,
        isPublicCollectionRepo: true
      },
      subRepos: [
        {
          id: 'cloud-backend',
          name: 'cloud-backend',
          relativePath: 'cloud-backend',
          provider: 'github',
          remoteSlug: 'demo/cloud-backend',
          cloneUrl: 'https://github.com/demo/cloud-backend.git',
          defaultBranch: 'main'
        },
        {
          id: 'client-app',
          name: 'client-app',
          relativePath: 'client-app',
          provider: 'github',
          remoteSlug: 'demo/client-app',
          cloneUrl: 'https://github.com/demo/client-app.git',
          defaultBranch: 'main',
          dependsOn: ['cloud-backend']
        }
      ]
    }

    await this.startRunForIssue(syntheticIssue, fallbackManifest, targetSubRepos)
    return this.broadcastState()
  }

  private async startRunForIssue(
    issue: ExternalIssue,
    manifest: HarborWorkspaceManifest,
    explicitSubRepos?: string[]
  ): Promise<WorkflowRun> {
    const pipeline = this.rootPath
      ? loadPipelineSpec(this.rootPath)
      : loadPipelineSpec(process.cwd())
    const entryNode =
      pipeline.nodes.find((n) => n.kind === 'issue_source') ?? pipeline.nodes[0]

    const reviewer = this.pickDistinctReviewer(
      this.persisted.roleMapping.coderAgent,
      this.persisted.roleMapping.reviewerAgent
    )

    const run: WorkflowRun = {
      runId: `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      issueKey: issue.key,
      issueNumber: issue.number,
      issueTitle: issue.title,
      issueUrl: issue.url,
      issueBody: issue.body,
      sourceProvider: issue.provider,
      sourceRepo: issue.repoOrProject,
      isPublicSource: manifest.issueSource.isPublicCollectionRepo,
      currentNodeId: entryNode?.id ?? 'node_source',
      stage: 'queued',
      reviewRound: 0,
      lockHolder: getMachineIdentity(),
      targetSubRepos:
        explicitSubRepos && explicitSubRepos.length > 0
          ? explicitSubRepos
          : manifest.subRepos.map((s) => s.id),
      assignedCoderAgent: this.persisted.roleMapping.coderAgent,
      assignedCoderModel: this.persisted.roleMapping.coderModel || undefined,
      assignedReviewerAgent: reviewer,
      assignedReviewerModel: this.persisted.roleMapping.reviewerModel || undefined,
      worktrees: {},
      timeline: [
        {
          at: Date.now(),
          nodeId: entryNode?.id ?? 'node_source',
          stage: 'queued',
          actor: 'harbor',
          summary: `Claimed ${issue.key}: "${issue.title}"`
        }
      ],
      createdAt: Date.now(),
      updatedAt: Date.now()
    }

    this.persisted.runs = [run, ...this.persisted.runs]
    await this.advanceRunThroughDag(run, pipeline, manifest)
    return run
  }

  private pickDistinctReviewer(coder: OrcaAgentKind, preferredReviewer: OrcaAgentKind): OrcaAgentKind {
    if (preferredReviewer !== coder) return preferredReviewer
    const alternatives: OrcaAgentKind[] = ['codebuddy', 'codex', 'antigravity', 'claude', 'gemini']
    return alternatives.find((a) => a !== coder) ?? preferredReviewer
  }

  private findNextNode(
    pipeline: HarborPipelineSpec,
    currentNode: PipelineNode,
    routeKey?: string
  ): PipelineNode | null {
    if (routeKey && currentNode.config.routes && typeof currentNode.config.routes === 'object') {
      const targetId = (currentNode.config.routes as Record<string, unknown>)[routeKey]
      if (typeof targetId === 'string') {
        const direct = pipeline.nodes.find((n) => n.id === targetId)
        if (direct) return direct
      }
    }
    const edges = pipeline.edges.filter((e) => e.from === currentNode.id)
    if (edges.length === 0) return null
    if (routeKey) {
      const labeled = edges.find((e) => e.label === routeKey)
      if (labeled) {
        return pipeline.nodes.find((n) => n.id === labeled.to) ?? null
      }
    }
    return pipeline.nodes.find((n) => n.id === edges[0].to) ?? null
  }

  private resolveNodeAgentAndModel(
    node: PipelineNode,
    fallbackSlot: 'triage' | 'coder' | 'reviewer'
  ): { agent: OrcaAgentKind; model?: string } {
    if (typeof node.config.fixedAgent === 'string' && node.config.fixedAgent) {
      return {
        agent: node.config.fixedAgent as OrcaAgentKind,
        model:
          typeof node.config.fixedModel === 'string' && node.config.fixedModel
            ? node.config.fixedModel
            : undefined
      }
    }
    const slot = String(node.config.agentSlot ?? fallbackSlot)
    const rm = this.persisted.roleMapping
    if (slot === 'triage') return { agent: rm.triageAgent, model: rm.triageModel || undefined }
    if (slot === 'coder') return { agent: rm.coderAgent, model: rm.coderModel || undefined }
    if (slot === 'reviewer') return { agent: rm.reviewerAgent, model: rm.reviewerModel || undefined }
    const custom = rm.customSlots?.[slot]
    if (custom) return { agent: custom.agent, model: custom.model || undefined }
    return { agent: rm.coderAgent, model: rm.coderModel || undefined }
  }

  /** Dynamically walks the user's configured DAG nodes until hitting a HumanGate, async Agent wait, or terminal node. */
  async advanceRunThroughDag(
    run: WorkflowRun,
    pipeline: HarborPipelineSpec,
    manifest: HarborWorkspaceManifest
  ): Promise<void> {
    let safetySteps = 0
    let current = pipeline.nodes.find((n) => n.id === run.currentNodeId) ?? null

    while (current && safetySteps < 20) {
      safetySteps++
      run.currentNodeId = current.id
      run.updatedAt = Date.now()

      if (current.kind === 'issue_source') {
        current = this.findNextNode(pipeline, current)
        continue
      }

      if (current.kind === 'context_enricher') {
        run.stage = 'enriching'
        const rag = this.knowledge.searchHistoricalKnowledge(
          this.rootPath,
          `${run.issueTitle} ${run.issueBody}`,
          3
        )
        run.timeline.push({
          at: Date.now(),
          nodeId: current.id,
          stage: 'enriching',
          actor: 'bm25-rag',
          summary: `Enriched context (${rag.hits.length} similar items, ${rag.matchedLessonsCount} memory lessons)`
        })
        current = this.findNextNode(pipeline, current)
        continue
      }

      if (current.kind === 'readonly_agent') {
        run.stage = 'triaging'
        const triageExec = this.resolveNodeAgentAndModel(current, 'triage')
        const roleRel =
          typeof current.config.roleFile === 'string'
            ? current.config.roleFile
            : '.harbor/roles/triage.md'
        const roleAbs = this.rootPath ? path.join(this.rootPath, roleRel) : ''
        const rolePrompt =
          roleAbs && existsSync(roleAbs) ? readFileSync(roleAbs, 'utf8').trim() : undefined
        const similar = this.knowledge.searchHistoricalKnowledge(
          this.rootPath,
          `${run.issueTitle}\n${run.issueBody}`,
          3
        ).hits

        const customPrompt =
          typeof current.config.customPrompt === 'string' && current.config.customPrompt.trim()
            ? current.config.customPrompt.trim()
            : undefined
        const report = await runRealOrFallbackTriage({
          rootPath: this.rootPath,
          run,
          manifest,
          agent: triageExec.agent,
          model: triageExec.model,
          rolePrompt,
          customPrompt,
          similarIssues: similar,
          fallbackBuilder: () => this.runGuardedTriageAnalysis(run, manifest)
        })
        run.triageReport = report
        run.targetSubRepos = report.targetSubRepos
        this.recordAgentDispatch(triageExec.agent)
        run.timeline.push({
          at: Date.now(),
          nodeId: current.id,
          stage: 'triaging',
          actor: triageExec.agent,
          summary: `${current.label}: ${report.verdict} (targets: ${
            report.targetSubRepos.join(', ') || 'none'
          })`
        })
        current = this.findNextNode(pipeline, current)
        continue
      }

      if (current.kind === 'condition_router') {
        const field = String(current.config.field ?? 'triageVerdict')
        let routeKey = 'proceed'
        if (field === 'triageVerdict') {
          routeKey = run.triageReport?.verdict ?? 'proceed'
        } else if (field === 'reviewVerdict') {
          const maxLoops = Number(current.config.maxLoopCount ?? 2)
          const rawVerdict = run.reviewReport?.verdict ?? 'approved'
          if (rawVerdict === 'blocker' && run.reviewRound >= maxLoops) {
            routeKey = 'escalate'
          } else {
            routeKey = rawVerdict
          }
        }
        current = this.findNextNode(pipeline, current, routeKey)
        continue
      }

      if (current.kind === 'human_gate') {
        const hasPrGroupReady =
          Boolean(run.prGroup) || current.config.gateType === 'final_merge_approval'
        const isEscalated = run.reviewReport?.verdict === 'blocker' && hasPrGroupReady
        const gateType = isEscalated
          ? 'arbitration'
          : hasPrGroupReady
            ? 'final_merge_approval'
            : 'triage_approval'

        run.stage =
          gateType === 'triage_approval' ? 'awaiting_plan_approval' : 'awaiting_final_merge'

        const gate: PendingHumanGate = {
          gateId: `gate_${run.runId}_${current.id}_${Date.now()}`,
          runId: run.runId,
          nodeId: current.id,
          issueKey: run.issueKey,
          issueTitle: run.issueTitle,
          issueUrl: run.issueUrl,
          gateType,
          createdAt: Date.now(),
          triageReport: run.triageReport,
          reviewReport: run.reviewReport,
          prGroup: run.prGroup,
          suggestedRepos: run.targetSubRepos,
          suggestedAgent: run.assignedCoderAgent,
          suggestedModel: run.assignedCoderModel
        }
        run.pendingGateId = gate.gateId
        this.persisted.pendingGates = [
          gate,
          ...this.persisted.pendingGates.filter((g) => g.runId !== run.runId)
        ]

        if (current.config.notifyDesktop !== false) {
          void this.orca.host
            .call('notifications.show', {
              title: `Harbor Gate: ${run.issueTitle}`,
              body:
                gateType === 'triage_approval'
                  ? `Triage ready for ${run.issueKey}. Approve plan in Harbor or Mobile IM.`
                  : `PR Group for ${run.issueKey} ready for final review & atomic merge.`
            })
            .catch(() => undefined)
        }
        if (current.config.notifyIm !== false) {
          void this.imBridge.pushGateCard(gate)
        }
        this.pushNotice(`Paused at Human Gate (${gateType}) for ${run.issueKey}`)
        return // Pause execution cleanly until admin resolves gate!
      }

      if (current.kind === 'coding_agent') {
        run.stage = 'coding'
        const coderExec = this.resolveNodeAgentAndModel(current, 'coder')
        if (!run.adminGuidance) {
          run.assignedCoderAgent = coderExec.agent
          if (coderExec.model) run.assignedCoderModel = coderExec.model
        }
        const dispatchedLive = await this.dispatchCodingAgentAcrossSubRepos(run, manifest, current)
        run.timeline.push({
          at: Date.now(),
          nodeId: current.id,
          stage: 'coding',
          actor: run.assignedCoderAgent,
          summary: dispatchedLive
            ? `Launched ${run.assignedCoderAgent} across isolated sub-repo worktrees (${run.targetSubRepos.join(', ')})`
            : `Prepared multi-repo implementation changeset (${run.targetSubRepos.join(', ')})`
        })
        if (dispatchedLive) {
          // Wait for `agent.status.changed` (`done`) event to continue the DAG!
          return
        }
        current = this.findNextNode(pipeline, current)
        continue
      }

      if (current.kind === 'linked_pr_group') {
        run.stage = 'creating_prs'
        run.diffPreviews = await collectRunDiffPreviews(this.rootPath, run, manifest)
        const group = await this.assembleLinkedPrGroup(run, manifest)
        run.prGroup = group
        this.persisted.prGroups = [
          group,
          ...this.persisted.prGroups.filter((g) => g.runId !== run.runId)
        ]
        run.timeline.push({
          at: Date.now(),
          nodeId: current.id,
          stage: 'creating_prs',
          actor: 'harbor',
          summary: `Assembled Linked PR Group (${group.items.length} PRs, order: ${group.mergeOrder.join(' -> ')})`
        })
        current = this.findNextNode(pipeline, current)
        continue
      }

      if (current.kind === 'cross_review_agent') {
        run.stage = 'cross_reviewing'
        const revExec = this.resolveNodeAgentAndModel(current, 'reviewer')
        run.assignedReviewerAgent = revExec.agent
        if (revExec.model) run.assignedReviewerModel = revExec.model
        if (current.config.enforceDistinctAgent !== false) {
          run.assignedReviewerAgent = this.pickDistinctReviewer(
            run.assignedCoderAgent,
            run.assignedReviewerAgent
          )
        }
        const review = await this.executeCrossAgentReview(run, manifest, current)
        run.reviewReport = review
        if (run.prGroup) {
          run.prGroup.selectedReleaseLevel = review.suggestedReleaseLevel
          run.prGroup.selectedActions = review.suggestedActions
        }
        this.recordReviewTelemetry(run.assignedCoderAgent, run.assignedReviewerAgent, review)
        if (review.verdict === 'blocker' && this.rootPath) {
          this.knowledge.distillLessonsFromReviewReport(this.rootPath, run, review)
          run.reviewRound += 1
        }
        run.timeline.push({
          at: Date.now(),
          nodeId: current.id,
          stage: 'cross_reviewing',
          actor: run.assignedReviewerAgent,
          summary: `Cross-review by ${run.assignedReviewerAgent}: ${review.verdict} (suggested release: ${review.suggestedReleaseLevel})`
        })
        current = this.findNextNode(pipeline, current)
        continue
      }

      if (current.kind === 'release_and_close') {
        await this.executeReleaseAndCloseNode(run, manifest, current)
        return
      }

      current = this.findNextNode(pipeline, current)
    }
  }

  private runGuardedTriageAnalysis(
    run: WorkflowRun,
    manifest: HarborWorkspaceManifest
  ): DualTrackTriageReport {
    const combined = `${run.issueTitle}\n${run.issueBody}`.trim()
    const lower = combined.toLowerCase()
    const similar = this.knowledge.searchHistoricalKnowledge(this.rootPath, combined, 3).hits

    // 1. Detect clearly invalid / empty / spam submissions
    if (combined.length < 10 || /\b(?:test123|asdf|buy cheap|crypto airdrop)\b/i.test(lower)) {
      return {
        verdict: 'invalid',
        confidence: 0.94,
        internalSummary: 'Rejected automatically: empty, spam, or non-actionable submission.',
        targetSubRepos: [],
        suspectedFiles: [],
        architectureNotes: 'No engineering action required.',
        riskLevel: 'low',
        recommendedCoderAgent: this.persisted.roleMapping.coderAgent,
        publicSanitizedDraft: sanitizePublicReply(
          'Thank you for reaching out. This issue does not contain an actionable bug report or feature specification, so we are closing it for now. Feel free to open a new issue with reproduction details!',
          manifest.subRepos,
          this.rootPath
        ),
        similarIssues: similar
      }
    }

    // 2. Detect bug reports missing reproduction steps
    const looksLikeVagueBug =
      /(?:报错|崩溃|打不开|crash|broken|not working|doesn't work)/i.test(lower) &&
      combined.length < 45
    if (looksLikeVagueBug) {
      return {
        verdict: 'needs_info',
        confidence: 0.86,
        internalSummary:
          'Reporter mentioned a failure/crash without environment version, logs, or reproduction steps.',
        targetSubRepos: [],
        suspectedFiles: [],
        architectureNotes: 'Wait for reporter logs before allocating coding worktrees.',
        riskLevel: 'low',
        recommendedCoderAgent: this.persisted.roleMapping.coderAgent,
        publicSanitizedDraft: sanitizePublicReply(
          'Thanks for reporting this! Could you share your OS/app version and minimal steps (or error screenshot/logs) to reproduce the issue so we can investigate accurately?',
          manifest.subRepos,
          this.rootPath
        ),
        similarIssues: similar
      }
    }

    // 3. Map affected sub-repositories intelligently
    const matchedRepos = manifest.subRepos
      .filter((sub) => {
        const keywords = [sub.id.toLowerCase(), sub.name.toLowerCase()]
        if (sub.id.includes('cloud') || sub.id.includes('server') || sub.id.includes('api')) {
          keywords.push('api', 'backend', 'auth', 'token', '接口', '后端', '云端', '数据库')
        }
        if (sub.id.includes('client') || sub.id.includes('ui') || sub.id.includes('app')) {
          keywords.push('ui', 'client', 'page', 'button', '前端', '客户端', '界面', '面板')
        }
        return keywords.some((kw) => lower.includes(kw))
      })
      .map((s) => s.id)

    const targetSubRepos =
      matchedRepos.length > 0
        ? topologicalSortSubRepos(manifest.subRepos, matchedRepos)
        : manifest.subRepos.slice(0, 1).map((s) => s.id)

    const riskLevel: 'low' | 'medium' | 'high' =
      targetSubRepos.length > 1 || /(?:breaking|migration|auth|payment|架构|重构|鉴权)/i.test(lower)
        ? 'high'
        : /(?:feature|新增|优化)/i.test(lower)
          ? 'medium'
          : 'low'

    return {
      verdict: 'proceed',
      confidence: 0.91,
      internalSummary: `Validated requirement impacting [${targetSubRepos.join(
        ' -> '
      )}]. Recommended topological execution order respects sub-repo contract dependencies.`,
      targetSubRepos,
      suspectedFiles: targetSubRepos.map((id) => `${id}/src/`),
      architectureNotes:
        targetSubRepos.length > 1
          ? 'Cross-repository change: update upstream service contract first, then sync client consumer types.'
          : 'Single sub-repository scoped enhancement.',
      riskLevel,
      recommendedCoderAgent: this.persisted.roleMapping.coderAgent,
      publicSanitizedDraft: sanitizePublicReply(
        'Thank you for the detailed proposal! Our team has confirmed and queued this item for implementation. We will post an update here once it ships in an upcoming release.',
        manifest.subRepos,
        this.rootPath
      ),
      similarIssues: similar
    }
  }

  private async dispatchCodingAgentAcrossSubRepos(
    run: WorkflowRun,
    manifest: HarborWorkspaceManifest,
    node: PipelineNode
  ): Promise<boolean> {
    this.recordAgentDispatch(run.assignedCoderAgent)
    if (!this.rootPath) return false

    // Assemble SOP + Role + Evolving Memory brief
    const promptBrief = this.buildCoderPromptBrief(run, node)
    let launchedAnyLive = false

    let projects: Array<{ id: string; path: string }> = []
    try {
      const projRes = await this.orca.host.call('project.list')
      projects = projRes.projects
    } catch {
      return false
    }

    // 1. Automatically prepare isolated Git worktrees for each target sub-repo under
    //    `.harbor/worktrees/issue-<num>/<subRepoId>` (zero manual Orca project registration required!)
    const issueSlug = `issue-${String(run.issueNumber).replace(/[^a-zA-Z0-9_-]/g, '') || Date.now()}`
    const branchName = `harbor/${issueSlug}`
    const taskWorktreesRoot = path.join(this.rootPath, '.harbor', 'worktrees', issueSlug)
    const preparedWorktreeLines: string[] = []

    for (const subId of run.targetSubRepos) {
      const sub = manifest.subRepos.find((s) => s.id === subId)
      if (!sub) continue
      const subPath = path.resolve(this.rootPath, sub.relativePath)
      if (!existsSync(path.join(subPath, '.git'))) continue

      const isolatedWtDir = path.join(taskWorktreesRoot, sub.id)
      let activeWtDir = subPath
      if (!existsSync(path.join(isolatedWtDir, '.git'))) {
        mkdirSync(taskWorktreesRoot, { recursive: true })
        const wtAdd = await execCommand(
          'git',
          ['worktree', 'add', '-B', branchName, isolatedWtDir, sub.defaultBranch || 'main'],
          { cwd: subPath, timeoutMs: 20_000 }
        )
        if (wtAdd.code === 0 || existsSync(isolatedWtDir)) {
          activeWtDir = isolatedWtDir
        }
      } else {
        activeWtDir = isolatedWtDir
      }

      if (activeWtDir !== subPath) {
        provisionWorktreeEnvFiles(subPath, activeWtDir)
      }

      run.worktrees[subId] = {
        ...(run.worktrees[subId] ?? {}),
        subRepoId: subId,
        branch: branchName,
        worktreePath: activeWtDir,
        coderAgent: run.assignedCoderAgent,
        codingCompleted: false
      }
      preparedWorktreeLines.push(
        `- **${sub.name}** (\`${sub.remoteSlug}\`, branch \`${branchName}\`): \`${path.relative(
          this.rootPath,
          activeWtDir
        )}\``
      )
    }

    // 2. Write complete multi-repo brief (`HARBOR_TASK_BRIEF.md`) so the root-mounted Agent sees
    //    both root orchestration SOPs/AGENTS.md AND every isolated sub-repo worktree directory!
    const fullBrief = [
      promptBrief,
      preparedWorktreeLines.length > 0
        ? `## Isolated Sub-Repository Worktrees Prepared for This Issue\nMake all code edits inside these isolated Git worktrees (do NOT merge directly into main):\n${preparedWorktreeLines.join(
            '\n'
          )}`
        : ''
    ]
      .filter(Boolean)
      .join('\n\n---\n\n')

    if (preparedWorktreeLines.length > 0) {
      mkdirSync(taskWorktreesRoot, { recursive: true })
      const briefFile = path.join(taskWorktreesRoot, 'HARBOR_TASK_BRIEF.md')
      writeFileSync(briefFile, `${fullBrief}\n`, 'utf8')

      // Launch unified root-orchestrated CLI/Chat session inside the active Orca root workspace!
      const hostAgents = this.hostProber.getCachedSnapshot().agents
      const coderMeta = hostAgents.find((a) => a.id === run.assignedCoderAgent)
      const resolvedModel =
        run.assignedCoderModel || coderMeta?.models.find((m) => m.isDefault)?.id || ''

      const launchArgs = [
        'agent',
        'launch',
        '--agent',
        run.assignedCoderAgent,
        '--worktree',
        `path:${this.rootPath}`,
        '--json'
      ]
      if (resolvedModel) {
        launchArgs.push('--model', resolvedModel)
        if (this.persisted.roleMapping.coderEffort) {
          launchArgs.push('--effort', this.persisted.roleMapping.coderEffort)
        }
      }
      const relBrief = path.relative(this.rootPath, briefFile)
      launchArgs.push(
        '--prompt',
        `Implement ${run.issueKey} ("${run.issueTitle}") following ${relBrief}. Edit ONLY the isolated sub-repository worktrees listed in ${relBrief}, run tests, and commit your changes on branch ${branchName}.`
      )

      let launchRes = await execCommand(this.orcaCli, launchArgs, {
        cwd: this.rootPath,
        timeoutMs: 20_000
      })
      // Defensive fallback: if a CLI does not accept `--model` on the command line, launch with its client default model
      if (launchRes.code !== 0 && resolvedModel) {
        const fallbackArgs = [
          'agent',
          'launch',
          '--agent',
          run.assignedCoderAgent,
          '--worktree',
          `path:${this.rootPath}`,
          '--prompt',
          `Implement ${run.issueKey} ("${run.issueTitle}") following ${relBrief}. Edit ONLY the isolated sub-repository worktrees listed in ${relBrief}, run tests, and commit your changes on branch ${branchName}.`,
          '--json'
        ]
        launchRes = await execCommand(this.orcaCli, fallbackArgs, {
          cwd: this.rootPath,
          timeoutMs: 20_000
        })
      }
      if (launchRes.code === 0 && launchRes.stdout.trim()) {
        try {
          const parsed = JSON.parse(launchRes.stdout) as {
            ok?: boolean
            result?: {
              terminalId?: string
              workspaceId?: string
              outcome?: { terminalId?: string; workspaceId?: string }
            }
          }
          if (parsed.ok !== false) {
            const termId =
              parsed.result?.terminalId ?? parsed.result?.outcome?.terminalId
            const wsId =
              parsed.result?.workspaceId ?? parsed.result?.outcome?.workspaceId
            const allowedWtRoots = Object.values(run.worktrees)
              .map((w) => w.worktreePath)
              .filter(Boolean)
            if (wsId) this.guardrails.registerWorkspace(wsId, 'managed_coding', allowedWtRoots)
            if (termId) this.guardrails.registerTerminal(termId, 'managed_coding', allowedWtRoots)
            for (const subId of Object.keys(run.worktrees)) {
              run.worktrees[subId] = {
                ...run.worktrees[subId],
                ...(wsId ? { orcaWorkspaceId: wsId } : {}),
                ...(termId ? { coderTerminalId: termId } : {})
              }
            }
            return true
          }
        } catch {
          // fall back below
        }
      }
    }

    for (const subId of run.targetSubRepos) {
      const sub = manifest.subRepos.find((s) => s.id === subId)
      if (!sub) continue
      const subPath = path.resolve(this.rootPath, sub.relativePath)
      if (!existsSync(path.join(subPath, '.git'))) continue

      const branchName = `harbor/issue-${String(run.issueNumber).replace(/[^a-zA-Z0-9_-]/g, '')}`
      const existingBinding = run.worktrees[subId]

      // If rework round and we have a sessionId + workspaceId, resume the original session!
      if (
        run.reviewRound > 0 &&
        existingBinding?.orcaWorkspaceId &&
        existingBinding.coderSessionId
      ) {
        try {
          const resumed = await this.orca.host.call('agent.resume', {
            workspaceId: existingBinding.orcaWorkspaceId,
            agent: run.assignedCoderAgent as 'codex' | 'codebuddy' | 'antigravity' | 'zcode' | 'claude' | 'gemini' | 'opencode' | 'cursor',
            sessionId: existingBinding.coderSessionId
          })
          this.guardrails.registerTerminal(resumed.terminalId, 'managed_coding')
          await this.orca.host.call('terminal.sendText', {
            terminalId: resumed.terminalId,
            text: `Please fix the cross-review blocker findings:\n${
              run.reviewReport?.findings.map((f) => `- [${f.severity}] ${f.message}`).join('\n') ?? ''
            }`,
            enter: true
          })
          launchedAnyLive = true
          continue
        } catch {
          // Fall back to fresh launch in existing workspace
        }
      }

      const matchingProject = projects.find((p) => p.path === subPath)
      if (!matchingProject) continue

      // Prefer Orca CLI when a specific --model is configured so --model & --effort pass cleanly
      if (run.assignedCoderModel) {
        const args = [
          'worktree',
          'create',
          '--repo',
          `id:${matchingProject.id}`,
          '--name',
          branchName,
          '--no-parent',
          '--agent',
          run.assignedCoderAgent,
          '--model',
          run.assignedCoderModel,
          '--effort',
          this.persisted.roleMapping.coderEffort || 'high',
          '--prompt',
          promptBrief,
          '--json'
        ]
        const cliRes = await execCommand(this.orcaCli, args, {
          cwd: subPath,
          timeoutMs: 25_000
        })
        if (cliRes.code === 0) {
          run.worktrees[subId] = {
            subRepoId: subId,
            branch: branchName,
            worktreePath: subPath,
            coderAgent: run.assignedCoderAgent
          }
          launchedAnyLive = true
          continue
        }
      }

      try {
        const created = await this.orca.host.call('workspace.create', {
          projectId: matchingProject.id,
          name: branchName,
          baseBranch: sub.defaultBranch || 'main',
          agent: run.assignedCoderAgent,
          prompt: promptBrief
        })
        this.guardrails.registerWorkspace(created.workspaceId, 'managed_coding')
        if (created.terminalId) {
          this.guardrails.registerTerminal(created.terminalId, 'managed_coding')
        }
        run.worktrees[subId] = {
          subRepoId: subId,
          branch: branchName,
          worktreePath: subPath,
          orcaWorkspaceId: created.workspaceId,
          coderTerminalId: created.terminalId,
          coderAgent: run.assignedCoderAgent
        }
        launchedAnyLive = true
      } catch (err) {
        this.pushNotice(`Workspace create warning for ${sub.name}: ${String(err)}`)
      }
    }

    return launchedAnyLive
  }

  private buildCoderPromptBrief(run: WorkflowRun, node: PipelineNode): string {
    const sections: string[] = []
    if (this.rootPath && typeof node.config.roleFile === 'string') {
      const rolePath = path.join(this.rootPath, node.config.roleFile)
      if (existsSync(rolePath)) {
        sections.push(readFileSync(rolePath, 'utf8').trim())
      }
    }
    if (typeof node.config.customPrompt === 'string' && node.config.customPrompt.trim()) {
      sections.push(`## Additional Stage Instructions\n${node.config.customPrompt.trim()}`)
    }
    if (this.rootPath && Array.isArray(node.config.sopFiles)) {
      for (const sopRel of node.config.sopFiles) {
        const sopPath = path.join(this.rootPath, String(sopRel))
        if (existsSync(sopPath)) {
          sections.push(readFileSync(sopPath, 'utf8').trim())
        }
      }
    }

    const lessons = this.knowledge.recallLessonsForTask(
      this.rootPath,
      run.targetSubRepos,
      `${run.issueTitle} ${run.issueBody}`,
      5
    )
    if (lessons.length > 0) {
      sections.push(
        `## Mandatory Engineering Memory Guardrails\n${lessons
          .map((l) => `- AVOID: ${l.antiPattern}\n  RULE: ${l.correctRule}`)
          .join('\n')}`
      )
    }

    sections.push(
      `## Task Specification (${run.issueKey})\nTitle: ${run.issueTitle}\n\n${run.issueBody}`
    )
    if (run.adminGuidance) {
      sections.push(`## Maintainer Approval Guidance\n${run.adminGuidance}`)
    }
    return sections.join('\n\n---\n\n')
  }

  private async assembleLinkedPrGroup(
    run: WorkflowRun,
    manifest: HarborWorkspaceManifest
  ): Promise<LinkedPrGroup> {
    const mergeOrder = topologicalSortSubRepos(manifest.subRepos, run.targetSubRepos)
    const items: LinkedPrItem[] = []

    for (const subId of mergeOrder) {
      const sub = manifest.subRepos.find((s) => s.id === subId)
      if (!sub) continue
      const token = await this.orca.secrets.get(`tracker.${sub.provider}.token`)
      const binding = run.worktrees[subId]
      const branch =
        binding?.branch ?? `harbor/issue-${String(run.issueNumber).replace(/[^a-zA-Z0-9_-]/g, '')}`
      const wtDir =
        binding?.worktreePath ??
        (this.rootPath ? path.resolve(this.rootPath, sub.relativePath) : process.cwd())

      let prItem: LinkedPrItem | null = null
      if (existsSync(path.join(wtDir, '.git'))) {
        prItem = await this.codeAdapter.createOrFindPullRequest(
          sub,
          wtDir,
          branch,
          `feat(${sub.name}): ${run.issueTitle}`,
          `Automated Harbor PR for ${run.issueKey}\n\nAdmin Guidance: ${run.adminGuidance || 'Standard SOP'}`,
          token
        )
      }

      if (!prItem) {
        // Offline / local preview PR descriptor so full workflow & UI controls work seamlessly in local dry-runs
        const syntheticNum = Number(String(run.issueNumber).replace(/\D/g, '') || '1')
        prItem = {
          subRepoId: sub.id,
          subRepoName: sub.name,
          provider: sub.provider,
          remoteSlug: sub.remoteSlug,
          prNumber: syntheticNum,
          title: `feat(${sub.name}): ${run.issueTitle}`,
          branch,
          baseBranch: sub.defaultBranch || 'main',
          url: `https://github.com/${sub.remoteSlug}/pull/${syntheticNum}`,
          worktreePath: wtDir,
          orcaWorkspaceId: binding?.orcaWorkspaceId,
          ciStatus: 'success',
          mergeable: true,
          state: 'open'
        }
      }
      items.push(prItem)
    }

    const group: LinkedPrGroup = {
      groupId: `prgrp_${run.runId}`,
      runId: run.runId,
      issueKey: run.issueKey,
      items,
      mergeOrder,
      preflightReady: true,
      preflightBlockers: [],
      selectedReleaseLevel: 'patch',
      selectedActions: manifest.subRepos
        .filter((s) => mergeOrder.includes(s.id))
        .flatMap((s) => s.releaseWorkflows ?? []),
      postSanitizedPublicReply: run.isPublicSource
    }
    this.recomputePrGroupPreflight(group)
    return group
  }

  private recomputePrGroupPreflight(group: LinkedPrGroup): void {
    const blockers: string[] = []
    for (const it of group.items) {
      if (it.state === 'merged') continue
      if (!it.mergeable) blockers.push(`${it.subRepoName}#${it.prNumber}: merge conflict`)
      if (it.ciStatus === 'failure') blockers.push(`${it.subRepoName}#${it.prNumber}: CI failed`)
      if (it.ciStatus === 'pending') blockers.push(`${it.subRepoName}#${it.prNumber}: CI pending`)
    }
    group.preflightBlockers = blockers
    group.preflightReady =
      blockers.length === 0 && group.items.some((it) => it.state === 'open')
  }

  private async executeCrossAgentReview(
    run: WorkflowRun,
    manifest: HarborWorkspaceManifest,
    node?: PipelineNode
  ): Promise<CrossReviewReport> {
    this.recordAgentDispatch(run.assignedReviewerAgent)
    const testFindings: CrossReviewReport['findings'] = []
    let testsPassed = true

    const rawDiffParts: string[] = []
    for (const subId of run.targetSubRepos) {
      const sub = manifest.subRepos.find((s) => s.id === subId)
      const wt = run.worktrees[subId]
      if (sub && wt?.worktreePath && existsSync(wt.worktreePath)) {
        const fullDiff = await execCommand('git', ['diff', sub.defaultBranch || 'main'], {
          cwd: wt.worktreePath,
          timeoutMs: 12_000
        })
        if (fullDiff.code === 0 && fullDiff.stdout.trim()) {
          const pruned = compressUnifiedDiffForReview(fullDiff.stdout, 10_000, 3_500)
          if (pruned.compressed) {
            rawDiffParts.push(`### Sub-Repository: ${sub.name} (${sub.id})\n${pruned.compressed}`)
          }
        }

        const testSpec = detectPolyglotTestCommand(wt.worktreePath)
        if (testSpec) {
          const testRes = await execCommand(testSpec.cmd, testSpec.args, {
            cwd: wt.worktreePath,
            timeoutMs: 60_000
          })
          if (testRes.code !== 0) {
            testsPassed = false
            const errTail = (testRes.stderr || testRes.stdout).trim().slice(-220)
            testFindings.push({
              severity: 'blocker',
              subRepoId: subId,
              message: `Automated test suite (${testSpec.label}) failed in ${sub.name}: ${errTail}`
            })
          }
        }
      }
    }

    const lower = `${run.issueTitle} ${run.issueBody}`.toLowerCase()
    const defaultReleaseLevel: ReleaseLevel = /(?:breaking|major|重构)/i.test(lower)
      ? 'major'
      : /(?:feat|feature|新增|支持)/i.test(lower)
        ? 'minor'
        : /(?:doc|chore|注释)/i.test(lower)
          ? 'none'
          : 'patch'

    const defaultActions = manifest.subRepos
      .filter((s) => run.targetSubRepos.includes(s.id))
      .flatMap((s) => s.releaseWorkflows ?? [])

    let rolePrompt: string | undefined
    let customPrompt: string | undefined
    let sopSummary: string | undefined
    if (node && typeof node.config.customPrompt === 'string' && node.config.customPrompt.trim()) {
      customPrompt = node.config.customPrompt.trim()
    }
    if (this.rootPath && node) {
      if (typeof node.config.roleFile === 'string') {
        const rp = path.join(this.rootPath, node.config.roleFile)
        if (existsSync(rp)) rolePrompt = readFileSync(rp, 'utf8').trim()
      }
      if (Array.isArray(node.config.sopFiles)) {
        const sops: string[] = []
        for (const sf of node.config.sopFiles) {
          const sp = path.join(this.rootPath, String(sf))
          if (existsSync(sp)) sops.push(readFileSync(sp, 'utf8').trim())
        }
        if (sops.length > 0) sopSummary = sops.join('\n\n')
      }
    }

    return runRealOrFallbackCrossReview({
      rootPath: this.rootPath,
      run,
      manifest,
      reviewerAgent: run.assignedReviewerAgent,
      reviewerModel: run.assignedReviewerModel,
      rolePrompt,
      customPrompt,
      sopSummary,
      compressedDiff: rawDiffParts.join('\n\n'),
      testFindings,
      testsPassed,
      defaultReleaseLevel,
      defaultActions
    })
  }

  private async executeReleaseAndCloseNode(
    run: WorkflowRun,
    manifest: HarborWorkspaceManifest,
    node: PipelineNode
  ): Promise<void> {
    const mode = String(node.config.mode ?? 'release_and_close')
    const tokenKey =
      manifest.issueSource.tokenSecretKey || `tracker.${manifest.issueSource.provider}.token`
    const token = await this.orca.secrets.get(tokenKey)

    if (mode === 'reply_wait_feedback') {
      run.stage = 'waiting_user_feedback'
      const draft = sanitizePublicReply(
        run.triageReport?.publicSanitizedDraft ||
          'Could you share additional reproduction details so we can proceed?',
        manifest.subRepos,
        this.rootPath
      )
      if (!run.issueKey.startsWith('local:')) {
        await this.issueAdapter.postIssueComment(
          manifest.issueSource,
          run.issueNumber,
          draft,
          token
        )
        if (typeof node.config.applyLabel === 'string') {
          await this.issueAdapter.addIssueLabels(
            manifest.issueSource,
            run.issueNumber,
            [node.config.applyLabel],
            token
          )
        }
      }
      await this.locks.releaseLock(this.rootPath, run.issueKey)
      this.pushNotice(`Replied to ${run.issueKey} awaiting reporter info`)
      return
    }

    if (mode === 'close_invalid') {
      run.stage = 'closed_invalid'
      run.completedAt = Date.now()
      const draft = sanitizePublicReply(
        run.triageReport?.publicSanitizedDraft || 'Closing as out-of-scope or non-actionable.',
        manifest.subRepos,
        this.rootPath
      )
      if (!run.issueKey.startsWith('local:')) {
        await this.issueAdapter.closeIssue(manifest.issueSource, run.issueNumber, draft, token)
      }
      await this.locks.releaseLock(this.rootPath, run.issueKey)
      const settings = await this.orca.settings.get()
      await sweepExpiredWorktrees(
        this.rootPath,
        this.persisted.runs,
        manifest,
        Number(settings.worktreeRetentionHours ?? 24)
      )
      this.pushNotice(`Auto-closed invalid issue ${run.issueKey}`)
      return
    }

    // Full Post-Merge Release Tag + Action Execution + Sanitized Public Issue Closure + Memory Evolution
    run.stage = 'releasing'
    const releaseLevel = run.prGroup?.selectedReleaseLevel ?? 'none'
    const selectedActions = run.prGroup?.selectedActions ?? []
    const createdTags: string[] = []

    if (this.rootPath && (releaseLevel !== 'none' || selectedActions.length > 0)) {
      for (const subId of run.prGroup?.mergeOrder ?? run.targetSubRepos) {
        const sub = manifest.subRepos.find((s) => s.id === subId)
        if (!sub) continue
        const subDir = path.resolve(this.rootPath, sub.relativePath)
        if (!existsSync(path.join(subDir, '.git'))) continue
        const pub = await this.codeAdapter.publishReleaseTagAndTriggerActions(
          sub,
          subDir,
          releaseLevel,
          selectedActions,
          `Release for ${run.issueKey}: ${run.issueTitle}`
        )
        if (pub.tagCreated) createdTags.push(`${sub.name}@${pub.tagCreated}`)
      }
    }

    if (!run.issueKey.startsWith('local:') && node.config.postSanitizedPublicClosure !== false) {
      const versionNote =
        createdTags.length > 0 ? ` (${createdTags.map((t) => t.split('@')[1]).join(', ')})` : ''
      const closingMsg = sanitizePublicReply(
        `Resolved and merged into main${versionNote}. Thank you for your contribution!`,
        manifest.subRepos,
        this.rootPath
      )
      await this.issueAdapter.closeIssue(manifest.issueSource, run.issueNumber, closingMsg, token)
    }

    if (this.rootPath) {
      this.knowledge.recordResolvedIssue(this.rootPath, {
        issueKey: run.issueKey,
        title: run.issueTitle,
        bodySnippet: run.issueBody.slice(0, 400),
        resolutionSummary:
          run.triageReport?.internalSummary ?? `Resolved across ${run.targetSubRepos.join(', ')}`,
        prUrl: run.prGroup?.items[0]?.url,
        subRepos: run.targetSubRepos,
        resolvedAt: Date.now()
      })
      if (run.targetSubRepos.length > 1) {
        this.knowledge.writeAutoAdr(this.rootPath, run)
      }
    }

    await this.locks.releaseLock(this.rootPath, run.issueKey)
    run.stage = 'completed'
    run.completedAt = Date.now()
    const settings = await this.orca.settings.get()
    await sweepExpiredWorktrees(
      this.rootPath,
      this.persisted.runs,
      manifest,
      Number(settings.worktreeRetentionHours ?? 24)
    )
    run.timeline.push({
      at: Date.now(),
      nodeId: node.id,
      stage: 'completed',
      actor: 'harbor',
      summary: `Completed workflow${createdTags.length ? ` & published ${createdTags.join(', ')}` : ''}`
    })
    this.pushNotice(`Completed ${run.issueKey}${createdTags.length ? ` [${createdTags.join(', ')}]` : ''}`)
  }

  /** Handles human decisions from Sidebar Panel OR Serverless Mobile IM Cards. */
  async resolveHumanGate(input: ResolveGateInput): Promise<HarborDashboardState> {
    const gate = this.persisted.pendingGates.find((g) => g.gateId === input.gateId)
    if (!gate) return this.buildDashboardState()

    this.persisted.pendingGates = this.persisted.pendingGates.filter((g) => g.gateId !== input.gateId)
    const run = this.persisted.runs.find((r) => r.runId === gate.runId)
    if (!run) return this.broadcastState()
    run.pendingGateId = undefined

    const manifest =
      (this.rootPath && loadWorkspaceManifest(this.rootPath)) || {
        version: 1,
        projectName: 'Harbor',
        issueSource: {
          id: 'default',
          provider: run.sourceProvider,
          repoOrProject: run.sourceRepo,
          isPublicCollectionRepo: run.isPublicSource
        },
        subRepos: []
      }
    const pipeline = this.rootPath ? loadPipelineSpec(this.rootPath) : loadPipelineSpec(process.cwd())
    const gateNode = pipeline.nodes.find((n) => n.id === gate.nodeId)

    // Distill engineering memory automatically when admin rejects, sends back for rework, or adds architectural constraint!
    if (
      this.rootPath &&
      input.comment &&
      input.comment.trim().length > 8 &&
      !input.comment.startsWith('Approved remotely by')
    ) {
      this.knowledge.distillLessonFromFeedback(
        this.rootPath,
        run,
        'human_gate',
        input.decision === 'approve'
          ? `Missing explicit constraint in ${run.targetSubRepos.join(', ')}`
          : `Rejected/Rework on ${run.issueKey} (${run.issueTitle})`,
        input.comment.trim(),
        false
      )
    }

    const tokenKey =
      manifest.issueSource.tokenSecretKey || `tracker.${manifest.issueSource.provider}.token`
    const token = await this.orca.secrets.get(tokenKey)
    if (input.publicReplyDraft !== undefined && run.triageReport) {
      run.triageReport.publicSanitizedDraft = sanitizePublicReply(
        input.publicReplyDraft,
        manifest.subRepos,
        this.rootPath
      )
    }

    if (input.decision === 'reject') {
      run.stage = 'closed_invalid'
      if (!run.issueKey.startsWith('local:')) {
        const closeReply = sanitizePublicReply(
          input.publicReplyDraft ||
            run.triageReport?.publicSanitizedDraft ||
            'Thank you for your feedback. After review, we are closing this item as out of current scope.',
          manifest.subRepos,
          this.rootPath
        )
        await this.issueAdapter.closeIssue(manifest.issueSource, run.issueNumber, closeReply, token)
      }
      await this.locks.releaseLock(this.rootPath, run.issueKey)
      this.pushNotice(`Rejected & closed ${run.issueKey}`)
      return this.broadcastState()
    }

    if (input.decision === 'request_info') {
      run.stage = 'waiting_user_feedback'
      if (!run.issueKey.startsWith('local:')) {
        const askReply = sanitizePublicReply(
          input.publicReplyDraft ||
            run.triageReport?.publicSanitizedDraft ||
            'Could you share additional reproduction details or logs so we can proceed?',
          manifest.subRepos,
          this.rootPath
        )
        await this.issueAdapter.postIssueComment(
          manifest.issueSource,
          run.issueNumber,
          askReply,
          token
        )
      }
      await this.locks.releaseLock(this.rootPath, run.issueKey)
      this.pushNotice(`Requested reporter feedback on ${run.issueKey}`)
      return this.broadcastState()
    }

    if (input.postPublicReplyNow && !run.issueKey.startsWith('local:') && run.triageReport?.publicSanitizedDraft) {
      await this.issueAdapter.postIssueComment(
        manifest.issueSource,
        run.issueNumber,
        sanitizePublicReply(run.triageReport.publicSanitizedDraft, manifest.subRepos, this.rootPath),
        token
      )
    }

    if (input.decision === 'arbitrate_rework') {
      run.adminGuidance = input.comment || run.adminGuidance
      const coderNode = pipeline.nodes.find((n) => n.kind === 'coding_agent')
      if (coderNode) {
        run.currentNodeId = coderNode.id
        await this.advanceRunThroughDag(run, pipeline, manifest)
      }
      return this.broadcastState()
    }

    // Approved!
    if (input.comment) run.adminGuidance = input.comment
    if (input.overrideSubRepos && input.overrideSubRepos.length > 0) {
      run.targetSubRepos = input.overrideSubRepos
    }
    if (input.overrideAgent) {
      run.assignedCoderAgent = input.overrideAgent
      run.assignedReviewerAgent = this.pickDistinctReviewer(
        input.overrideAgent,
        run.assignedReviewerAgent
      )
    }
    if (input.overrideModel !== undefined) {
      run.assignedCoderModel = input.overrideModel || undefined
    }
    if (run.prGroup && input.releaseLevel) {
      run.prGroup.selectedReleaseLevel = input.releaseLevel
    }
    if (run.prGroup && input.postMergeActions) {
      run.prGroup.selectedActions = input.postMergeActions
    }

    // If this was the final merge gate, trigger atomic PR group merge first
    if (gate.gateType === 'final_merge_approval' && run.prGroup) {
      await this.mergeLinkedPrGroup({
        groupId: run.prGroup.groupId,
        strategy: 'squash',
        releaseLevel: input.releaseLevel ?? run.prGroup.selectedReleaseLevel,
        triggerActions: input.postMergeActions ?? run.prGroup.selectedActions,
        closePublicIssue: true
      })
      return this.buildDashboardState()
    }

    if (gateNode) {
      const next = this.findNextNode(pipeline, gateNode, 'approved')
      if (next) {
        run.currentNodeId = next.id
        await this.advanceRunThroughDag(run, pipeline, manifest)
      }
    }
    return this.broadcastState()
  }

  /** One-Click Topological Atomic Group Merge across all linked sub-repository PRs. */
  async mergeLinkedPrGroup(input: MergePrGroupInput): Promise<{
    ok: boolean
    mergedRepos: string[]
    failedRepo?: string
    error?: string
    state: HarborDashboardState
  }> {
    const group = this.persisted.prGroups.find((g) => g.groupId === input.groupId)
    if (!group) {
      return {
        ok: false,
        mergedRepos: [],
        error: 'PR group not found',
        state: await this.buildDashboardState()
      }
    }

    group.selectedReleaseLevel = input.releaseLevel
    group.selectedActions = input.triggerActions
    this.recomputePrGroupPreflight(group)
    if (!group.preflightReady) {
      return {
        ok: false,
        mergedRepos: [],
        error: `Pre-flight blocked: ${group.preflightBlockers.join('; ')}`,
        state: await this.broadcastState()
      }
    }

    const mergedRepos: string[] = []
    const isLocalDryRun = group.issueKey.startsWith('local:')

    for (const subId of group.mergeOrder) {
      const item = group.items.find((it) => it.subRepoId === subId)
      if (!item || item.state === 'merged') continue

      if (isLocalDryRun) {
        item.state = 'merged'
        item.mergedAt = Date.now()
        mergedRepos.push(subId)
        continue
      }

      const token = await this.orca.secrets.get(`tracker.${item.provider}.token`)
      const res = await this.codeAdapter.mergePullRequest(item, input.strategy, token)
      if (!res.ok) {
        this.pushNotice(`Atomic merge halted at ${item.subRepoName}: ${res.error}`)
        return {
          ok: false,
          mergedRepos,
          failedRepo: item.subRepoName,
          error: res.error,
          state: await this.broadcastState()
        }
      }
      item.state = 'merged'
      item.mergedAt = Date.now()
      mergedRepos.push(subId)
    }

    // All PRs in group merged -> advance run to ReleaseAndClose node!
    const run = this.persisted.runs.find((r) => r.runId === group.runId)
    if (run) {
      this.persisted.pendingGates = this.persisted.pendingGates.filter((g) => g.runId !== run.runId)
      run.pendingGateId = undefined
      const manifest =
        (this.rootPath && loadWorkspaceManifest(this.rootPath)) || {
          version: 1,
          projectName: 'Harbor',
          issueSource: {
            id: 'default',
            provider: run.sourceProvider,
            repoOrProject: run.sourceRepo,
            isPublicCollectionRepo: run.isPublicSource
          },
          subRepos: []
        }
      const pipeline = this.rootPath ? loadPipelineSpec(this.rootPath) : loadPipelineSpec(process.cwd())
      const curNode = pipeline.nodes.find((n) => n.id === run.currentNodeId)
      const releaseNode =
        (curNode ? this.findNextNode(pipeline, curNode, 'merged') : null) ??
        pipeline.nodes.find(
          (n) =>
            n.kind === 'release_and_close' &&
            (!n.config.mode || n.config.mode === 'release_and_close')
        )
      if (releaseNode) {
        run.currentNodeId = releaseNode.id
        await this.executeReleaseAndCloseNode(run, manifest, releaseNode)
      } else {
        run.stage = 'completed'
        await this.locks.releaseLock(this.rootPath, run.issueKey)
      }
    }

    return { ok: true, mergedRepos, state: await this.broadcastState() }
  }

  /** Individual Single-Repo Merge Fallback when admin wants to land one sub-repo independently. */
  async mergeSingleSubRepoPr(
    input: MergeSinglePrInput
  ): Promise<{ ok: boolean; error?: string; state: HarborDashboardState }> {
    const group = this.persisted.prGroups.find((g) => g.groupId === input.groupId)
    const item = group?.items.find((it) => it.subRepoId === input.subRepoId)
    if (!group || !item) {
      return { ok: false, error: 'PR item not found', state: await this.buildDashboardState() }
    }

    if (group.issueKey.startsWith('local:')) {
      item.state = 'merged'
      item.mergedAt = Date.now()
    } else {
      const token = await this.orca.secrets.get(`tracker.${item.provider}.token`)
      const res = await this.codeAdapter.mergePullRequest(item, input.strategy, token)
      if (!res.ok) {
        return { ok: false, error: res.error, state: await this.broadcastState() }
      }
      item.state = 'merged'
      item.mergedAt = Date.now()
    }

    this.pushNotice(`Merged ${item.subRepoName}#${item.prNumber} individually`)
    if (group.items.every((it) => it.state === 'merged')) {
      const run = this.persisted.runs.find((r) => r.runId === group.runId)
      if (run) {
        this.persisted.pendingGates = this.persisted.pendingGates.filter(
          (g) => g.runId !== run.runId
        )
        run.pendingGateId = undefined
        const manifest =
          (this.rootPath && loadWorkspaceManifest(this.rootPath)) || {
            version: 1,
            projectName: 'Harbor',
            issueSource: {
              id: 'default',
              provider: run.sourceProvider,
              repoOrProject: run.sourceRepo,
              isPublicCollectionRepo: run.isPublicSource
            },
            subRepos: []
          }
        const pipeline = this.rootPath
          ? loadPipelineSpec(this.rootPath)
          : loadPipelineSpec(process.cwd())
        const curNode = pipeline.nodes.find((n) => n.id === run.currentNodeId)
        const releaseNode =
          (curNode ? this.findNextNode(pipeline, curNode, 'merged') : null) ??
          pipeline.nodes.find(
            (n) =>
              n.kind === 'release_and_close' &&
              (!n.config.mode || n.config.mode === 'release_and_close')
          )
        if (releaseNode) {
          run.currentNodeId = releaseNode.id
          await this.executeReleaseAndCloseNode(run, manifest, releaseNode)
        } else {
          run.stage = 'completed'
          await this.locks.releaseLock(this.rootPath, run.issueKey)
        }
      }
    }
    return { ok: true, state: await this.broadcastState() }
  }

  /** Reacts to live Orca `agent.status.changed` events (handles completion + Quota Rate-Limit Failover). */
  async onAgentStatusChanged(payload: PluginEvents['agent.status.changed']): Promise<void> {
    const matchingRun = this.persisted.runs.find((r) =>
      Object.values(r.worktrees).some(
        (w) =>
          (payload.terminalId && w.coderTerminalId === payload.terminalId) ||
          (payload.workspaceId && w.orcaWorkspaceId === payload.workspaceId)
      )
    )
    if (!matchingRun) return

    // Record sessionId for `agent.resume` rework loops!
    if (payload.sessionId) {
      for (const wt of Object.values(matchingRun.worktrees)) {
        if (
          (payload.terminalId && wt.coderTerminalId === payload.terminalId) ||
          (payload.workspaceId && wt.orcaWorkspaceId === payload.workspaceId)
        ) {
          wt.coderSessionId = payload.sessionId
        }
      }
    }

    // Check Quota Rate Limit Failover when agent blocks or fails
    if (
      (payload.state === 'blocked' || payload.mainAgent?.outcome === 'failure') &&
      payload.terminalId &&
      this.persisted.roleMapping.fallbackAgent !== 'none' &&
      matchingRun.assignedCoderAgent !== this.persisted.roleMapping.fallbackAgent
    ) {
      try {
        const termOut = await this.orca.host.call('terminal.read', {
          terminalId: payload.terminalId,
          maxLines: 80
        })
        if (detectQuotaOrRateLimit(termOut.lines.join('\n'))) {
          const prev = matchingRun.assignedCoderAgent
          const fallback = this.persisted.roleMapping.fallbackAgent
          matchingRun.assignedCoderAgent = fallback
          this.recordFailover(prev)
          this.pushNotice(`Quota limit detected on ${prev}; auto-failing over to ${fallback}!`)
          if (payload.workspaceId) {
            await this.orca.host.call('agent.launch', {
              workspaceId: payload.workspaceId,
              agent: fallback,
              prompt: `Continue task ${matchingRun.issueKey} (${matchingRun.issueTitle}) from current worktree state.`
            })
          }
          await this.broadcastState()
          return
        }
      } catch {
        // ignore terminal read failure
      }
    }

    // When coding agent finishes, mark matching sub-repo binding(s) completed and advance only when ALL settled!
    if (payload.state === 'done' && matchingRun.stage === 'coding') {
      for (const wt of Object.values(matchingRun.worktrees)) {
        if (
          (payload.terminalId && wt.coderTerminalId === payload.terminalId) ||
          (payload.workspaceId && wt.orcaWorkspaceId === payload.workspaceId)
        ) {
          wt.codingCompleted = true
        }
      }
      const bindings = Object.values(matchingRun.worktrees)
      const allSettled =
        bindings.length > 0 &&
        bindings.every((w) => (!w.coderTerminalId && !w.orcaWorkspaceId) || w.codingCompleted)
      if (allSettled && this.rootPath) {
        const manifest = loadWorkspaceManifest(this.rootPath)
        const pipeline = loadPipelineSpec(this.rootPath)
        const curNode = pipeline.nodes.find((n) => n.id === matchingRun.currentNodeId)
        const nextNode = curNode ? this.findNextNode(pipeline, curNode) : null
        if (manifest && nextNode) {
          matchingRun.currentNodeId = nextNode.id
          await this.advanceRunThroughDag(matchingRun, pipeline, manifest)
          await this.broadcastState()
        }
      }
    }
  }

  async saveConnectorSecrets(input: SaveConnectorInput): Promise<HarborDashboardState> {
    if (input.clearProviderTokenKey) {
      await this.orca.secrets.delete(input.clearProviderTokenKey)
    } else if (input.providerTokenKey && input.providerTokenValue !== undefined) {
      if (input.providerTokenValue.trim()) {
        await this.orca.secrets.set(input.providerTokenKey, input.providerTokenValue.trim())
      }
    }

    if (input.clearImPlatform) {
      await this.imBridge.clearPlatformSecrets(input.clearImPlatform)
    } else if (input.imPlatform === 'feishu') {
      if (input.feishuAppId?.trim()) {
        await this.orca.secrets.set('im.feishu.appId', input.feishuAppId.trim())
      }
      if (input.feishuAppSecret?.trim()) {
        await this.orca.secrets.set('im.feishu.appSecret', input.feishuAppSecret.trim())
      }
      if (input.feishuChatId?.trim()) {
        await this.orca.secrets.set('im.feishu.chatId', input.feishuChatId.trim())
      }
    } else if (input.imPlatform === 'dingtalk') {
      if (input.dingtalkClientId?.trim()) {
        await this.orca.secrets.set('im.dingtalk.clientId', input.dingtalkClientId.trim())
      }
      if (input.dingtalkClientSecret?.trim()) {
        await this.orca.secrets.set('im.dingtalk.clientSecret', input.dingtalkClientSecret.trim())
      }
      if (input.dingtalkWebhookUrl?.trim()) {
        await this.orca.secrets.set('im.dingtalk.webhookUrl', input.dingtalkWebhookUrl.trim())
      }
    } else if (input.imPlatform === 'telegram') {
      if (input.telegramBotToken?.trim()) {
        await this.orca.secrets.set('im.telegram.botToken', input.telegramBotToken.trim())
      }
      if (input.telegramChatId?.trim()) {
        await this.orca.secrets.set('im.telegram.chatId', input.telegramChatId.trim())
      }
    } else if (input.imPlatform === 'slack') {
      if (input.slackAppToken?.trim()) {
        await this.orca.secrets.set('im.slack.appToken', input.slackAppToken.trim())
      }
      if (input.slackBotToken?.trim()) {
        await this.orca.secrets.set('im.slack.botToken', input.slackBotToken.trim())
      }
      if (input.slackChannelId?.trim()) {
        await this.orca.secrets.set('im.slack.channelId', input.slackChannelId.trim())
      }
    } else if (input.imPlatform === 'wecom') {
      if (input.wecomWebhookUrl?.trim()) {
        await this.orca.secrets.set('im.wecom.webhookUrl', input.wecomWebhookUrl.trim())
      }
    }

    const currentSettings = await this.orca.settings.get()
    const explicitEnable =
      input.enableIm !== undefined
        ? input.enableIm
        : input.imChannelEnabled !== undefined
          ? input.imChannelEnabled
          : undefined
    const autoEnableOnSave =
      explicitEnable === undefined && Boolean(input.imPlatform && !input.clearImPlatform)
    const nextEnable =
      explicitEnable !== undefined
        ? explicitEnable
        : autoEnableOnSave
          ? true
          : Boolean(currentSettings.enableImBridge)
    if (explicitEnable !== undefined || autoEnableOnSave) {
      await this.orca.settings.set('enableImBridge', nextEnable)
    }
    await this.imBridge.startConfiguredBridges(nextEnable)

    this.pushNotice('Updated encrypted connector credentials in OS keyring')
    return this.broadcastState()
  }

  async updateRoleMapping(patch: Partial<LocalRoleProfileMapping>): Promise<HarborDashboardState> {
    const mergedCustom = {
      ...(this.persisted.roleMapping.customSlots ?? {}),
      ...(patch.customSlots ?? {})
    }
    this.persisted.roleMapping = {
      ...this.persisted.roleMapping,
      ...patch,
      customSlots: mergedCustom
    }
    const allowedSettingsAgents = new Set([
      'codex',
      'antigravity',
      'zcode',
      'codebuddy',
      'claude',
      'gemini',
      'opencode',
      'cursor'
    ])
    if (patch.coderAgent && allowedSettingsAgents.has(patch.coderAgent)) {
      await this.orca.settings.set('defaultCoderAgent', patch.coderAgent).catch(() => undefined)
    }
    if (patch.coderModel !== undefined) {
      await this.orca.settings.set('defaultCoderModel', patch.coderModel).catch(() => undefined)
    }
    if (patch.reviewerAgent && allowedSettingsAgents.has(patch.reviewerAgent)) {
      await this.orca.settings.set('defaultReviewerAgent', patch.reviewerAgent).catch(() => undefined)
    }
    if (patch.reviewerModel !== undefined) {
      await this.orca.settings.set('defaultReviewerModel', patch.reviewerModel).catch(() => undefined)
    }
    if (patch.fallbackAgent && (patch.fallbackAgent === 'none' || allowedSettingsAgents.has(patch.fallbackAgent))) {
      await this.orca.settings.set('fallbackAgent', patch.fallbackAgent).catch(() => undefined)
    }
    this.pushNotice('Saved local role -> CLI/model mapping')
    return this.broadcastState()
  }

  private recordAgentDispatch(agent: OrcaAgentKind): void {
    const cur = this.persisted.agentStats[agent] ?? {
      agent,
      totalDispatches: 0,
      firstPassApprovals: 0,
      totalRepairRounds: 0,
      failoverTriggers: 0,
      activeSessions: 0
    }
    cur.totalDispatches += 1
    this.persisted.agentStats[agent] = cur
  }

  private recordFailover(agent: OrcaAgentKind): void {
    const cur = this.persisted.agentStats[agent]
    if (cur) cur.failoverTriggers += 1
  }

  private recordReviewTelemetry(
    coder: OrcaAgentKind,
    _reviewer: OrcaAgentKind,
    report: CrossReviewReport
  ): void {
    const coderStat = this.persisted.agentStats[coder]
    if (!coderStat) return
    if (report.verdict === 'approved' && report.round === 1) {
      coderStat.firstPassApprovals += 1
    } else if (report.verdict === 'blocker') {
      coderStat.totalRepairRounds += 1
    }
  }
}
