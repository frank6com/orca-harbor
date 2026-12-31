// Shared domain models across Harbor Worker, Sidebar Panel, and Custom Visual Pipeline Editor.

export type SupportedLocale = 'zh-CN' | 'en'

export type IssueProviderKind = 'github' | 'gitlab' | 'gitea' | 'jira' | 'zentao'
export type CodeHostKind = 'github' | 'gitlab' | 'gitea'

export type OrcaAgentKind =
  | 'codex'
  | 'codebuddy'
  | 'antigravity'
  | 'zcode'
  | 'claude'
  | 'gemini'
  | 'opencode'
  | 'cursor'
  | (string & {})

export interface DiscoveredModelOption {
  id: string
  label: string
  description?: string
  isDefault: boolean
  efforts: string[]
  defaultEffort?: string
}

export interface DiscoveredAgentInfo {
  id: OrcaAgentKind
  name: string
  installed: boolean
  models: DiscoveredModelOption[]
  modelProbeNote?: string
  loginCommand?: string
}

export interface PipelineStepView {
  nodeId: string
  stepNumber: number
  kind: PipelineNodeKind
  label: string
  executorSummary: string
  isHumanGate: boolean
  isAgentStep: boolean
}

export interface RoleSlotBinding {
  slot: string
  label: string
  agent: OrcaAgentKind
  model: string
  effort: string
}

export interface PipelineEditorMetadata {
  projectName: string
  initialized: boolean
  subRepos: Array<{ id: string; name: string; relativePath: string }>
  roleFiles: string[]
  sopFiles: string[]
  filePreviews?: Record<string, string>
  agents: DiscoveredAgentInfo[]
  roleSlots: RoleSlotBinding[]
}

export type ReleaseLevel = 'none' | 'patch' | 'minor' | 'major'

export type PipelineNodeKind =
  | 'issue_source'
  | 'context_enricher'
  | 'readonly_agent'
  | 'condition_router'
  | 'human_gate'
  | 'coding_agent'
  | 'cross_review_agent'
  | 'linked_pr_group'
  | 'release_and_close'

export interface NodePosition {
  x: number
  y: number
}

export interface PipelineNode {
  id: string
  kind: PipelineNodeKind
  label: string
  position: NodePosition
  config: Record<string, unknown>
}

export interface PipelineEdge {
  id: string
  from: string
  to: string
  label?: string
}

export interface HarborPipelineSpec {
  version: number
  name: string
  description?: string
  nodes: PipelineNode[]
  edges: PipelineEdge[]
}

export interface IssueSourceConfig {
  id: string
  provider: IssueProviderKind
  /** e.g. "frank6com/public-feedback" or Jira project key "HAR" or ZenTao product ID */
  repoOrProject: string
  /** Optional self-hosted base URL, e.g. https://gitlab.company.com or https://zentao.company.com */
  baseUrl?: string
  /** Public feedback repository flag: enables strict dual-track sanitization */
  isPublicCollectionRepo: boolean
  filterLabels?: string[]
  excludeLabels?: string[]
  /** Secret key name stored inside orca.secrets */
  tokenSecretKey?: string
}

export interface SubRepoConfig {
  id: string
  name: string
  /** Relative folder path inside the root orchestration repo, e.g. "Projects/MoonServ" */
  relativePath: string
  roleDescription?: string
  provider: CodeHostKind
  /** e.g. "frank6com/MoonServ" */
  remoteSlug: string
  cloneUrl: string
  baseUrl?: string
  defaultBranch: string
  /** Sub-repos that must merge/release BEFORE this sub-repo */
  dependsOn?: string[]
  /** Contract/schema globs for lightweight cross-repo contract indexing */
  contractGlobs?: string[]
  /** Optional post-merge GitHub Actions workflow filenames or GitLab pipeline triggers */
  releaseWorkflows?: string[]
}

export interface HarborWorkspaceManifest {
  version: number
  projectName: string
  orchestratorRepoSlug?: string
  orchestratorProvider?: CodeHostKind
  linkedSopFiles?: string[]
  linkedSkillDirs?: string[]
  issueSource: IssueSourceConfig
  subRepos: SubRepoConfig[]
}

export interface AvailableWorkspaceOption {
  path: string
  name: string
  initialized: boolean
  isHomeDir: boolean
}

export interface OnboardingSubRepoPreview {
  id: string
  name: string
  relativePath: string
  roleDescription?: string
  provider: CodeHostKind
  remoteSlug: string
  cloneUrl: string
  baseUrl?: string
  defaultBranch: string
  cloned: boolean
  source: 'manifest' | 'gitmodules' | 'filesystem'
  dependsOn: string[]
}

export interface OnboardingDiscoveryView {
  rootPath: string
  isHomeDir: boolean
  suggestedProjectName: string
  rootGitInitialized: boolean
  rootBranch: string
  rootRemoteSlug: string | null
  rootRemoteProvider: CodeHostKind | null
  suggestedIssueProvider: IssueProviderKind
  suggestedIssueRepo: string
  subRepoCandidates: OnboardingSubRepoPreview[]
  manifestFile: string | null
  detectedVersion: string | null
  sopFiles: string[]
  skillNames: string[]
  agentDocFiles: string[]
}

export interface ExternalIssue {
  key: string
  number: number | string
  title: string
  body: string
  author: string
  labels: string[]
  assignees: string[]
  state: 'open' | 'closed'
  url: string
  provider: IssueProviderKind
  repoOrProject: string
  createdAt: string
  updatedAt: string
}

export interface GitTaskLock {
  issueKey: string
  refName: string
  holder: string
  machineId: string
  stage: string
  claimedAt: number
  heartbeatAt: number
  leaseUntil: number
  expired?: boolean
}

export interface SimilarIssueHit {
  issueKey: string
  title: string
  resolutionSummary: string
  prUrl?: string
  score: number
}

export interface RepoContractSnapshot {
  subRepoId: string
  files: string[]
  summary: string
  updatedAt: number
}

export type TriageVerdict = 'proceed' | 'needs_info' | 'invalid'

export interface DualTrackTriageReport {
  verdict: TriageVerdict
  confidence: number
  internalSummary: string
  targetSubRepos: string[]
  suspectedFiles: string[]
  architectureNotes: string
  riskLevel: 'low' | 'medium' | 'high'
  recommendedCoderAgent: OrcaAgentKind
  publicSanitizedDraft: string
  similarIssues: SimilarIssueHit[]
  executionSource?: 'live_cli' | 'heuristic_fallback'
  executionNote?: string
}

export type ReviewVerdict = 'approved' | 'blocker' | 'escalate'

export interface ReviewFinding {
  severity: 'blocker' | 'warning' | 'nit'
  subRepoId: string
  file?: string
  message: string
}

export interface CrossReviewReport {
  reviewerAgent: OrcaAgentKind
  reviewerModel?: string
  verdict: ReviewVerdict
  round: number
  summary: string
  findings: ReviewFinding[]
  testsPassed: boolean
  suggestedReleaseLevel: ReleaseLevel
  suggestedActions: string[]
  evidencePaths: string[]
  executionSource?: 'live_cli' | 'heuristic_fallback'
  executionNote?: string
}

export type CiCheckStatus = 'success' | 'failure' | 'pending' | 'unknown'

export interface LinkedPrItem {
  subRepoId: string
  subRepoName: string
  provider: CodeHostKind
  remoteSlug: string
  prNumber: number
  title: string
  branch: string
  baseBranch: string
  url: string
  worktreePath?: string
  orcaWorkspaceId?: string
  ciStatus: CiCheckStatus
  mergeable: boolean
  state: 'open' | 'merged' | 'closed'
  mergedAt?: number
}

export interface LinkedPrGroup {
  groupId: string
  runId: string
  issueKey: string
  items: LinkedPrItem[]
  mergeOrder: string[]
  preflightReady: boolean
  preflightBlockers: string[]
  selectedReleaseLevel: ReleaseLevel
  selectedActions: string[]
  postSanitizedPublicReply: boolean
}

export type HumanGateType = 'triage_approval' | 'final_merge_approval' | 'arbitration'

export interface PendingHumanGate {
  gateId: string
  runId: string
  nodeId: string
  issueKey: string
  issueTitle: string
  issueUrl: string
  gateType: HumanGateType
  createdAt: number
  triageReport?: DualTrackTriageReport
  reviewReport?: CrossReviewReport
  prGroup?: LinkedPrGroup
  suggestedRepos: string[]
  suggestedAgent: OrcaAgentKind
  suggestedModel?: string
}

export type WorkflowStage =
  | 'queued'
  | 'enriching'
  | 'triaging'
  | 'awaiting_plan_approval'
  | 'coding'
  | 'creating_prs'
  | 'cross_reviewing'
  | 'awaiting_final_merge'
  | 'releasing'
  | 'completed'
  | 'closed_invalid'
  | 'waiting_user_feedback'
  | 'failed'

export interface RunTimelineEntry {
  at: number
  nodeId: string
  stage: WorkflowStage
  actor: string
  summary: string
}

export interface SubRepoWorktreeBinding {
  subRepoId: string
  branch: string
  worktreePath: string
  orcaWorkspaceId?: string
  coderTerminalId?: string
  coderSessionId?: string
  coderAgent?: OrcaAgentKind
  reviewerTerminalId?: string
  reviewerAgent?: OrcaAgentKind
  codingCompleted?: boolean
  cleanedUpAt?: number
}

export interface SubRepoDiffSummary {
  subRepoId: string
  subRepoName: string
  statLine: string
  changedFiles: string[]
  patchPreview: string
}

export interface CrossRunFileConflict {
  subRepoId: string
  subRepoName: string
  files: string[]
  issueKeys: string[]
}

export interface WorkflowRun {
  runId: string
  issueKey: string
  issueNumber: number | string
  issueTitle: string
  issueUrl: string
  issueBody: string
  sourceProvider: IssueProviderKind
  sourceRepo: string
  isPublicSource: boolean
  currentNodeId: string
  stage: WorkflowStage
  reviewRound: number
  lockHolder: string
  targetSubRepos: string[]
  assignedCoderAgent: OrcaAgentKind
  assignedCoderModel?: string
  assignedReviewerAgent: OrcaAgentKind
  assignedReviewerModel?: string
  adminGuidance?: string
  worktrees: Record<string, SubRepoWorktreeBinding>
  triageReport?: DualTrackTriageReport
  reviewReport?: CrossReviewReport
  prGroup?: LinkedPrGroup
  diffPreviews?: SubRepoDiffSummary[]
  pendingGateId?: string
  timeline: RunTimelineEntry[]
  createdAt: number
  updatedAt: number
  completedAt?: number
}

export interface EngineeringLesson {
  id: string
  createdAt: number
  subRepos: string[]
  pathPatterns: string[]
  antiPattern: string
  correctRule: string
  sourceIssueKey: string
  sourcePrUrl?: string
  approved: boolean
  hitCount?: number
  lastHitAt?: number
}

export interface RepoTelemetryRow {
  id: string
  name: string
  role: 'orchestrator' | 'issue_source' | 'subrepo'
  roleDescription?: string
  provider: IssueProviderKind | CodeHostKind
  remoteSlug: string
  webUrl: string
  issuesUrl: string
  prsUrl: string
  actionsUrl: string
  tagsUrl: string
  localPath?: string
  cloned: boolean
  registeredInOrca: boolean
  defaultBranch: string
  currentBranch: string
  latestTag: string
  activeWorktreeCount: number
  dirtyFilesCount: number
  openIssueCount: number
  openPrCount: number
  ciStatus: CiCheckStatus
  dependsOn?: string[]
  releaseWorkflows?: string[]
}

export interface AgentPerformanceStat {
  agent: OrcaAgentKind
  totalDispatches: number
  firstPassApprovals: number
  totalRepairRounds: number
  failoverTriggers: number
  activeSessions: number
}

export interface FunnelMetrics {
  pendingTriage: number
  awaitingHumanGate: number
  codingAndReviewing: number
  readyToMergeGroups: number
  completedCount: number
  activeLocksCount: number
}

export type ImPlatform = 'feishu' | 'dingtalk' | 'slack' | 'telegram' | 'wecom'

export interface ImBridgeStatus {
  platform: ImPlatform
  enabled: boolean
  configured: boolean
  connected: boolean
  mode: 'websocket' | 'stream' | 'socket_mode' | 'long_polling' | 'webhook'
  savedFields: string[]
  lastEventAt?: number
  error?: string
}

export interface LocalRoleProfileMapping {
  triageAgent: OrcaAgentKind
  triageModel: string
  triageEffort?: string
  coderAgent: OrcaAgentKind
  coderModel: string
  coderEffort: string
  reviewerAgent: OrcaAgentKind
  reviewerModel: string
  reviewerEffort?: string
  fallbackAgent: OrcaAgentKind | 'none'
  /** Arbitrary custom slot bindings defined in pipeline.harbor.yaml (e.g. "security", "docs") */
  customSlots?: Record<string, { agent: OrcaAgentKind; model: string; effort: string }>
}

export interface HostAuthAndAgentsStatus {
  agents: DiscoveredAgentInfo[]
  ghAuthenticated: boolean
  ghAccount: string | null
  savedTrackerTokens: string[]
  probedAt: number
}

export interface IssueSyncDiagnostic {
  ok: boolean
  authRequired: boolean
  httpStatus?: number
  errorMessage?: string
  checkedAt: number | null
}

export interface DetectedRepoWorkflow {
  subRepoId: string
  subRepoName: string
  workflowFile: string
}

export interface HarborEnginePrefs {
  pollIntervalSec: number
  autoClaimLock: boolean
  lockLeaseMinutes: number
  maxReviewRounds: number
  worktreeRetentionHours: number
}

export interface HarborDashboardState {
  initialized: boolean
  rootWorkspacePath: string | null
  rootProjectName: string
  availableWorkspaces: AvailableWorkspaceOption[]
  discovery: OnboardingDiscoveryView | null
  pipelinePath: string | null
  pipelineSlots: string[]
  pipelineSteps: PipelineStepView[]
  activePresetId: 'dual_gate' | 'fast_single_gate' | 'lean_direct' | 'custom'
  pipelineCapabilitiesZh: string[]
  pipelineCapabilitiesEn: string[]
  enginePrefs?: HarborEnginePrefs
  hostEnv: HostAuthAndAgentsStatus
  issueSource: IssueSourceConfig | null
  issueSync: IssueSyncDiagnostic
  autoPilotEnabled: boolean
  inboxIssues: ExternalIssue[]
  detectedWorkflows: DetectedRepoWorkflow[]
  localeOverride: 'auto' | SupportedLocale
  lastSyncedAt: number | null
  syncInProgress: boolean
  holderIdentity: string
  funnel: FunnelMetrics
  repos: RepoTelemetryRow[]
  pendingGates: PendingHumanGate[]
  prGroups: LinkedPrGroup[]
  runs: WorkflowRun[]
  locks: GitTaskLock[]
  fileConflicts?: CrossRunFileConflict[]
  lessons: EngineeringLesson[]
  contracts: RepoContractSnapshot[]
  agentStats: AgentPerformanceStat[]
  imMasterEnabled: boolean
  imBridges: ImBridgeStatus[]
  roleMapping: LocalRoleProfileMapping
  recentNotices: string[]
}
