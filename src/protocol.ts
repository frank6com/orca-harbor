// Typed Panel/Editor <-> Trusted Worker RPC Contract for Harbor (frank6com.harbor).
import type {
  HarborDashboardState,
  HarborEnginePrefs,
  ImPlatform,
  IssueProviderKind,
  LocalRoleProfileMapping,
  OrcaAgentKind,
  PipelineEditorMetadata,
  ReleaseLevel,
  SimilarIssueHit,
  SubRepoConfig
} from './shared/types'

export interface ResolveGateInput {
  gateId: string
  decision: 'approve' | 'reject' | 'request_info' | 'arbitrate_rework'
  comment?: string
  overrideSubRepos?: string[]
  overrideAgent?: OrcaAgentKind
  overrideModel?: string
  publicReplyDraft?: string
  postPublicReplyNow?: boolean
  releaseLevel?: ReleaseLevel
  postMergeActions?: string[]
}

export interface MergePrGroupInput {
  groupId: string
  strategy: 'squash' | 'merge' | 'rebase'
  releaseLevel: ReleaseLevel
  triggerActions: string[]
  closePublicIssue: boolean
}

export interface MergeSinglePrInput {
  groupId: string
  subRepoId: string
  strategy: 'squash' | 'merge' | 'rebase'
}

export interface ScaffoldWorkspaceInput {
  projectName: string
  issueProvider: IssueProviderKind
  issueRepo: string
  issueBaseUrl?: string
  isPublicIssueRepo: boolean
  /** Structured discovered sub-repositories selected by user in onboarding checklist */
  selectedSubRepos?: SubRepoConfig[]
  /** Optional extra manual CSV entries (dir=owner/repo) */
  subReposCsv?: string
  /** Existing SOP markdown files discovered in root repo to link automatically */
  linkedSopFiles?: string[]
}

export interface SaveConnectorInput {
  providerTokenKey?: string
  providerTokenValue?: string
  clearProviderTokenKey?: string
  imPlatform?: ImPlatform
  imChannelEnabled?: boolean
  clearImPlatform?: ImPlatform
  feishuAppId?: string
  feishuAppSecret?: string
  feishuChatId?: string
  dingtalkClientId?: string
  dingtalkClientSecret?: string
  dingtalkWebhookUrl?: string
  slackAppToken?: string
  slackBotToken?: string
  slackChannelId?: string
  telegramBotToken?: string
  telegramChatId?: string
  wecomWebhookUrl?: string
  enableIm?: boolean
}

declare module 'orca' {
  interface PluginRequests {
    'harbor.getState': { input?: { workspaceId?: string; forceRedetect?: boolean }; output: HarborDashboardState }
    'harbor.getEditorMetadata': { output: PipelineEditorMetadata }
    'harbor.probeAgentsAndModels': { output: HarborDashboardState }
    'harbor.selectWorkspace': { input: { rootPath: string }; output: HarborDashboardState }
    'harbor.rescanDiscovery': { output: HarborDashboardState }
    'harbor.scaffoldHarbor': { input: ScaffoldWorkspaceInput; output: HarborDashboardState }
    'harbor.initSubRepos': { output: HarborDashboardState }
    'harbor.syncNow': { output: HarborDashboardState }
    'harbor.openPipelineCanvas': { output: { opened: boolean; path: string | null } }
    'harbor.openWorkspaceFile': {
      input: { relativePath: string }
      output: { opened: boolean; path: string | null }
    }
    'harbor.updateEnginePrefs': {
      input: Partial<HarborEnginePrefs>
      output: HarborDashboardState
    }
    'harbor.updateSubRepoConfig': {
      input: {
        subRepoId: string
        dependsOn: string[]
        releaseWorkflows: string[]
        roleDescription?: string
      }
      output: HarborDashboardState
    }
    'harbor.applyPipelinePreset': {
      input: { presetId: 'dual_gate' | 'fast_single_gate' | 'lean_direct' }
      output: HarborDashboardState
    }
    'harbor.openInOrcaBrowser': { input: { url: string }; output: { opened: boolean } }
    'harbor.openWorkspaceTerminal': { input: { localPath: string; command?: string }; output: { opened: boolean } }
    'harbor.resolveGate': { input: ResolveGateInput; output: HarborDashboardState }
    'harbor.mergePrGroup': {
      input: MergePrGroupInput
      output: { ok: boolean; mergedRepos: string[]; failedRepo?: string; error?: string; state: HarborDashboardState }
    }
    'harbor.mergeSinglePr': {
      input: MergeSinglePrInput
      output: { ok: boolean; error?: string; state: HarborDashboardState }
    }
    'harbor.createManualRun': {
      input: { title: string; body: string; targetSubRepos?: string[]; createOnRemote?: boolean }
      output: HarborDashboardState
    }
    'harbor.triageIssue': { input: { issueKey: string }; output: HarborDashboardState }
    'harbor.dismissIssue': { input: { issueKey: string }; output: HarborDashboardState }
    'harbor.setAutoPilot': { input: { enabled: boolean }; output: HarborDashboardState }
    'harbor.updateIssueSource': {
      input: {
        provider: IssueProviderKind
        repoOrProject: string
        baseUrl?: string
        isPublicCollectionRepo: boolean
      }
      output: HarborDashboardState
    }
    'harbor.focusRunTerminal': {
      input: { runId: string; subRepoId?: string }
      output: { opened: boolean; detail?: string }
    }
    'harbor.completeCodingAndAdvance': {
      input: { runId: string }
      output: HarborDashboardState
    }
    'harbor.approveLesson': { input: { lessonId: string }; output: HarborDashboardState }
    'harbor.deleteLesson': { input: { lessonId: string }; output: HarborDashboardState }
    'harbor.addManualLesson': {
      input: { subReposCsv: string; antiPattern: string; correctRule: string }
      output: HarborDashboardState
    }
    'harbor.searchKnowledge': {
      input: { query: string }
      output: { hits: SimilarIssueHit[]; matchedLessonsCount: number }
    }
    'harbor.reclaimExpiredLocks': { output: { reclaimed: number; state: HarborDashboardState } }
    'harbor.updateRoleMapping': { input: Partial<LocalRoleProfileMapping>; output: HarborDashboardState }
    'harbor.saveConnectorConfig': { input: SaveConnectorInput; output: HarborDashboardState }
    'harbor.testImCard': { input: { platform: ImPlatform }; output: { sent: boolean; detail: string } }
    'harbor.setLanguage': { input: { language: 'auto' | 'zh-CN' | 'en' }; output: HarborDashboardState }
    'harbor.setPanelTab': {
      input: { tab: 'overview' | 'repos' | 'memory' | 'settings'; imPlatform?: ImPlatform }
      output: { ok: boolean }
    }
  }

  interface PluginPanelEvents {
    'harbor.stateChanged': HarborDashboardState
    'harbor.switchTab': { tab: 'overview' | 'repos' | 'memory' | 'settings'; imPlatform?: ImPlatform }
  }
}
