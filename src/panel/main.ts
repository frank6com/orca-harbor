// Harbor Sidebar Panel (`ui: "html"`, `whenHidden: "keep"`).
// State-separated UX:
// - View A (Home/No Project): Prompts opening a project or picking an existing registered project.
// - View B (Detected Uninitialized Workspace): Auto-fills real project name, Git remote, discovered
//   sub-repositories checklist, and existing SOPs/Skills for 1-click guided `.harbor/` initialization.
// - View C (Active Multi-Repo Console): Compact metrics + 4 clean segmented tabs (Gates & PR Merge,
//   Multi-Repo Matrix & In-App Browser Quick Views, Evolving Memory & Stats, Models & IM Bridges).

import { resolveLocale } from '../i18n/locales'
import '../protocol'
import {
  formatEffortLabel,
  getMergedModelChoices,
  WORKFLOW_PRESETS,
  type WorkflowPresetId
} from '../shared/model-catalog'
import type {
  DiscoveredAgentInfo,
  ExternalIssue,
  HarborDashboardState,
  ImPlatform,
  IssueProviderKind,
  OnboardingDiscoveryView,
  OrcaAgentKind,
  PendingHumanGate,
  ReleaseLevel,
  SimilarIssueHit,
  SubRepoConfig,
  WorkflowRun
} from '../shared/types'
import {
  formatLessonHitBadgeHtml,
  renderConflictGuardBannerHtml,
  renderInlineDiffPreviewsHtml
} from './diff-drawer'
import {
  captureFocusAndScroll,
  isUserActivelyEditingForm,
  restoreFocusAndScroll
} from './dom-focus'
import { ICONS } from './icons'
import { PANEL_CSS } from './styles'

const styleTag = document.createElement('style')
styleTag.textContent = PANEL_CSS
document.head.append(styleTag)

const rootEl = document.createElement('div')
rootEl.className = 'hb-shell'
document.body.append(rootEl)

type ConsoleTab = 'workbench' | 'repos' | 'settings'

interface UiDraftState {
  activeTab: ConsoleTab
  toast: string | null
  busyAction: string | null
  initialSyncCheckedRoot: string | null
  // Onboarding draft synced per rootPath
  seededForRoot: string | null
  projectName: string
  useSeparatePublicRepo: boolean
  issueProvider: IssueProviderKind
  issueRepo: string
  issueBaseUrl: string
  checkedSubRepoIds: Set<string>
  extraSubRepoInput: string
  // Workbench inline source editor & auth quick-fix
  editingIssueSource: boolean
  editSourceProvider: IssueProviderKind
  editSourceRepo: string
  editSourcePublic: boolean
  inlineGithubToken: string
  // New task / issue creator
  showNewTaskForm: boolean
  createOnRemoteGithub: boolean
  quickTitle: string
  quickBody: string
  // 5-Step Lifecycle Card drafts
  gateComments: Record<string, string>
  gatePublicDrafts: Record<string, string>
  gatePostPublicNow: Record<string, boolean>
  gateAgents: Record<string, OrcaAgentKind>
  gateSubRepos: Record<string, string[]>
  groupReleases: Record<string, ReleaseLevel>
  groupActions: Record<string, string[]>
  groupCustomAction: Record<string, string>
  // Sub-Repo topology & workflow inline drafts
  subRepoDepsDraft: Record<string, string[]>
  subRepoWfDraft: Record<string, string>
  subRepoRoleDraft: Record<string, string>
  // RAG & Memory drafts
  ragQuery: string
  ragHits: SimilarIssueHit[]
  newLessonRepos: string
  newLessonAnti: string
  newLessonRule: string
  // Settings drafts (per-platform dedicated fields)
  customModelModeSlots: Set<string>
  imPlatform: ImPlatform
  feishuAppId: string
  feishuAppSecret: string
  feishuChatId: string
  dingtalkWebhookUrl: string
  dingtalkClientId: string
  dingtalkClientSecret: string
  telegramBotToken: string
  telegramChatId: string
  slackAppToken: string
  slackBotToken: string
  slackChannelId: string
  wecomWebhookUrl: string
  trackerTokenSlot: string
  trackerTokenVal: string
}

let serverState: HarborDashboardState | null = null
let imeComposing = false
let deferredBackgroundState: HarborDashboardState | null = null

document.addEventListener('compositionstart', () => {
  imeComposing = true
})
document.addEventListener('compositionend', () => {
  imeComposing = false
})
document.addEventListener('focusout', () => {
  // Flush any background state update that arrived while the user was typing
  setTimeout(() => {
    if (deferredBackgroundState && !isUserActivelyEditingForm(imeComposing)) {
      const pending = deferredBackgroundState
      deferredBackgroundState = null
      applyServerState(pending, false)
    }
  }, 60)
})
const ui: UiDraftState = {
  activeTab: 'workbench',
  toast: null,
  busyAction: null,
  initialSyncCheckedRoot: null,
  seededForRoot: null,
  projectName: '',
  useSeparatePublicRepo: false,
  issueProvider: 'github',
  issueRepo: '',
  issueBaseUrl: '',
  checkedSubRepoIds: new Set(),
  extraSubRepoInput: '',
  editingIssueSource: false,
  editSourceProvider: 'github',
  editSourceRepo: '',
  editSourcePublic: false,
  inlineGithubToken: '',
  showNewTaskForm: false,
  createOnRemoteGithub: false,
  quickTitle: '',
  quickBody: '',
  gateComments: {},
  gatePublicDrafts: {},
  gatePostPublicNow: {},
  gateAgents: {},
  gateSubRepos: {},
  groupReleases: {},
  groupActions: {},
  groupCustomAction: {},
  subRepoDepsDraft: {},
  subRepoWfDraft: {},
  subRepoRoleDraft: {},
  ragQuery: '',
  ragHits: [],
  newLessonRepos: '*',
  newLessonAnti: '',
  newLessonRule: '',
  customModelModeSlots: new Set(),
  imPlatform: 'feishu',
  feishuAppId: '',
  feishuAppSecret: '',
  feishuChatId: '',
  dingtalkWebhookUrl: '',
  dingtalkClientId: '',
  dingtalkClientSecret: '',
  telegramBotToken: '',
  telegramChatId: '',
  slackAppToken: '',
  slackBotToken: '',
  slackChannelId: '',
  wecomWebhookUrl: '',
  trackerTokenSlot: 'tracker.github.token',
  trackerTokenVal: ''
}

function seedOnboardingFromDiscovery(disc: OnboardingDiscoveryView | null): void {
  if (!disc) return
  if (ui.seededForRoot === disc.rootPath) return
  ui.seededForRoot = disc.rootPath
  ui.projectName = disc.suggestedProjectName
  ui.issueProvider = disc.suggestedIssueProvider
  ui.issueRepo = disc.suggestedIssueRepo
  ui.useSeparatePublicRepo = false
  ui.checkedSubRepoIds = new Set(disc.subRepoCandidates.map((c) => c.id))
}

function applyServerState(next: HarborDashboardState, isBackgroundPush = false): void {
  if (isBackgroundPush && isUserActivelyEditingForm(imeComposing)) {
    deferredBackgroundState = next
    return
  }
  deferredBackgroundState = null
  serverState = next
  if (!next.initialized && next.discovery) {
    seedOnboardingFromDiscovery(next.discovery)
  }
  if (
    next.initialized &&
    next.rootWorkspacePath &&
    !next.issueSync.checkedAt &&
    ui.initialSyncCheckedRoot !== next.rootWorkspacePath
  ) {
    ui.initialSyncCheckedRoot = next.rootWorkspacePath
    void rpc('harbor.syncNow').then((synced) => applyServerState(synced)).catch(() => undefined)
  }
  render()
}

async function rpc<K extends keyof import('orca').PluginRequests>(
  name: K,
  input?: import('orca').PluginRequests[K]['input']
): Promise<import('orca').PluginRequests[K]['output']> {
  if (input === undefined) {
    return (orca.plugin.request as (n: string) => Promise<import('orca').PluginRequests[K]['output']>)(
      name
    )
  }
  const cleanInput = JSON.parse(JSON.stringify(input))
  return (
    orca.plugin.request as (
      n: string,
      i: unknown
    ) => Promise<import('orca').PluginRequests[K]['output']>
  )(name, cleanInput)
}

async function fetchLatestState(workspaceId?: string, forceRedetect = false): Promise<void> {
  ui.busyAction = 'sync'
  render()
  try {
    const payload: { workspaceId?: string; forceRedetect?: boolean } = { forceRedetect }
    if (workspaceId) payload.workspaceId = workspaceId
    const next = await rpc('harbor.getState', payload)
    ui.busyAction = null
    ui.toast = null
    applyServerState(next)
  } catch (err) {
    ui.busyAction = null
    ui.toast = String(err)
    render()
  }
}

function isZhLocale(): boolean {
  const pref = serverState?.localeOverride ?? 'auto'
  return resolveLocale(pref, orca.locale) === 'zh-CN'
}

function esc(str: string | number | null | undefined): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatRelativeTime(ts: number | null | undefined, zh: boolean): string {
  if (!ts) return ''
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (sec < 15) return zh ? '刚刚' : 'just now'
  if (sec < 60) return zh ? `${sec}秒前` : `${sec}s ago`
  const min = Math.floor(sec / 60)
  if (min < 60) return zh ? `${min}分钟前` : `${min}m ago`
  const hr = Math.floor(min / 60)
  return zh ? `${hr}小时前` : `${hr}h ago`
}

function shortenPath(p: string | null): string {
  if (!p) return ''
  const parts = p.split('/').filter(Boolean)
  if (parts.length <= 3) return p
  return `…/${parts.slice(-3).join('/')}`
}

function render(): void {
  const s = serverState
  const zh = isZhLocale()

  if (!s) {
    rootEl.innerHTML = `
      <div class="hb-content">
        <div class="hb-empty-box">
          <span class="hb-spinning">${ICONS.refresh}</span>
          <div class="hb-section-sub">${zh ? '正在检测当前工作区…' : 'Inspecting active workspace…'}</div>
        </div>
      </div>
    `
    return
  }

  const headerHtml = renderHeader(s, zh)
  const toastHtml = ui.toast
    ? `<div class="hb-toast">
         <span>${esc(ui.toast)}</span>
         <button class="hb-btn hb-btn-xs" data-action="dismiss-toast">OK</button>
       </div>`
    : ''

  let bodyHtml = ''
  if (!s.rootWorkspacePath || (!s.initialized && s.discovery?.isHomeDir)) {
    bodyHtml = renderNoProjectSelectedView(s, zh)
  } else if (!s.initialized) {
    bodyHtml = renderGuidedOnboardingView(s, zh)
  } else {
    bodyHtml = renderActiveConsoleView(s, zh)
  }

  const focusSnap = captureFocusAndScroll()
  rootEl.innerHTML = `${headerHtml}<div class="hb-content">${toastHtml}${bodyHtml}</div>`
  bindEvents(s, zh)
  restoreFocusAndScroll(rootEl, focusSnap)
}

function renderHeader(s: HarborDashboardState, zh: boolean): string {
  const options =
    s.availableWorkspaces.length > 0
      ? s.availableWorkspaces
      : s.rootWorkspacePath
        ? [
            {
              path: s.rootWorkspacePath,
              name: s.rootProjectName,
              initialized: s.initialized,
              isHomeDir: Boolean(s.discovery?.isHomeDir)
            }
          ]
        : []

  const selectHtml =
    options.length > 0
      ? `<select class="hb-ws-select" id="hb-ws-select" title="${esc(s.rootWorkspacePath)}">
           ${options
             .map(
               (opt) =>
                 `<option value="${esc(opt.path)}" ${
                   opt.path === s.rootWorkspacePath ? 'selected' : ''
                 }>${esc(opt.name)}${opt.initialized ? ' · Harbor' : ''}</option>`
             )
             .join('')}
         </select>`
      : `<div class="hb-ws-select">Harbor</div>`

  const dotClass = s.initialized ? 'ready' : 'setup'
  const dotTitle = s.initialized
    ? zh
      ? '已启用 .harbor 编排配置'
      : '.harbor configured'
    : zh
      ? '待初始化编排配置'
      : 'Ready to initialize'

  const isSyncing = ui.busyAction === 'sync' || s.syncInProgress

  return `
    <header class="hb-header">
      <div class="hb-brand-left">
        <span class="hb-logo-mark">${ICONS.anchor}</span>
        <div class="hb-ws-picker-wrap">
          <div class="hb-row-wrap" style="gap:5px;flex-wrap:nowrap;">
            <span class="hb-status-dot ${dotClass}" title="${esc(dotTitle)}"></span>
            ${selectHtml}
          </div>
          <div class="hb-ws-path" title="${esc(s.rootWorkspacePath)}">${esc(
            shortenPath(s.rootWorkspacePath) || (zh ? '未选择项目目录' : 'No project folder open')
          )}</div>
        </div>
      </div>
      <div class="hb-header-actions">
        <button class="hb-btn hb-btn-xs hb-btn-icon ${isSyncing ? 'hb-spinning' : ''}" data-action="refresh" title="${
          zh ? '重新扫描 / 立即同步' : 'Rescan / Sync Now'
        }">
          ${ICONS.refresh}
        </button>
        <button class="hb-btn hb-btn-xs" data-action="toggle-lang" title="Switch Language">
          ${zh ? 'EN' : '中'}
        </button>
      </div>
    </header>
  `
}

function renderNoProjectSelectedView(s: HarborDashboardState, zh: boolean): string {
  const realProjects = s.availableWorkspaces.filter((w) => !w.isHomeDir)
  return `
    <div class="hb-card hb-card-highlight">
      <div class="hb-section-title">${ICONS.folderGit} ${
        zh ? '打开编排主仓以开始自动检测' : 'Open an Orchestration Root Folder'
      }</div>
      <p class="hb-section-sub">
        ${
          zh
            ? '当前焦点位于系统用户主目录 (~)。请在 Orca 左侧打开或点击你的主项目文件夹，Harbor 将自动识别主子仓拓扑、Git 远端、SOP 与 Skills 并自动填表引导初始化。'
            : 'Focus is currently on your OS home folder (~). Click or open a project folder in Orca to auto-discover sub-repositories, Git remotes, SOPs, and skills.'
        }
      </p>
      ${
        realProjects.length > 0
          ? `<div class="hb-field">
               <span class="hb-label">${zh ? '已打开的可用项目：' : 'Detected Open Projects:'}</span>
               <div class="hb-pill-row">
                 ${realProjects
                   .map(
                     (p) =>
                       `<button class="hb-btn hb-btn-xs hb-btn-primary" data-select-ws="${esc(p.path)}">
                          ${ICONS.folderGit} ${esc(p.name)}
                        </button>`
                   )
                   .join('')}
               </div>
             </div>`
          : ''
      }
    </div>
  `
}

function renderGuidedOnboardingView(s: HarborDashboardState, zh: boolean): string {
  const d = s.discovery
  if (!d) return ''

  const assetPills: string[] = []
  if (d.rootRemoteSlug) {
    assetPills.push(`<span class="hb-pill blue mono">${ICONS.gitBranch} ${esc(d.rootRemoteSlug)} (${esc(d.rootBranch)})</span>`)
  }
  if (d.detectedVersion) {
    assetPills.push(`<span class="hb-pill mono">v${esc(d.detectedVersion)}</span>`)
  }
  if (d.manifestFile) {
    assetPills.push(`<span class="hb-pill emerald">${ICONS.check} ${esc(d.manifestFile)}</span>`)
  }
  if (d.sopFiles.length > 0) {
    assetPills.push(
      `<span class="hb-pill emerald">${ICONS.book} ${d.sopFiles.length} ${zh ? '份已有 SOP' : 'SOPs'}</span>`
    )
  }
  if (d.skillNames.length > 0) {
    assetPills.push(
      `<span class="hb-pill emerald">${ICONS.sparkles} ${d.skillNames.length} Skills</span>`
    )
  }
  for (const doc of d.agentDocFiles.filter((f) => f !== 'README.md')) {
    assetPills.push(`<span class="hb-pill">${esc(doc)}</span>`)
  }

  const checkedCount = d.subRepoCandidates.filter((c) => ui.checkedSubRepoIds.has(c.id)).length

  return `
    <!-- Auto-Detection Summary Banner -->
    <div class="hb-card hb-card-highlight">
      <div class="hb-section-head">
        <h3 class="hb-section-title">${ICONS.sparkles} ${
          zh ? '已自动扫描项目结构 · 待初始化' : 'Workspace Auto-Detected · Ready for Setup'
        }</h3>
        <button class="hb-btn hb-btn-xs" data-action="rescan">${ICONS.refresh} ${
          zh ? '重扫' : 'Rescan'
        }</button>
      </div>
      <p class="hb-section-sub">
        ${
          zh
            ? `当前项目尚未包含 .harbor 编排配置。Harbor 已扫描目录并自动提取以下信息，核对无误后即可一键初始化（原有 SOP 与文件会被直接关联复用，不会被覆盖）：`
            : `No .harbor config found yet. Harbor scanned this directory and pre-filled your topology below (existing SOPs and manifests will be linked non-destructively):`
        }
      </p>
      <div class="hb-pill-row">${assetPills.join('')}</div>

      <div class="hb-field">
        <label class="hb-label">${zh ? '主项目名称' : 'Workspace Project Name'}</label>
        <input class="hb-input" id="hb-onb-name" value="${esc(ui.projectName)}" />
      </div>
    </div>

    <!-- Step 1: Issue Collection Source -->
    <div class="hb-card">
      <h3 class="hb-section-title">1. ${
        zh ? '需求 Issue 采集源配置' : 'Issue Collection Source'
      }</h3>
      <div class="hb-mode-grid">
        <button type="button" class="hb-mode-card ${!ui.useSeparatePublicRepo ? 'active' : ''}" data-issue-mode="same">
          <span class="hb-mode-title">${zh ? '使用当前主仓 Issues' : 'Root Repo Issues'}</span>
          <span class="hb-mode-desc">${esc(d.suggestedIssueRepo)}</span>
        </button>
        <button type="button" class="hb-mode-card ${ui.useSeparatePublicRepo ? 'active' : ''}" data-issue-mode="public">
          <span class="hb-mode-title">${zh ? '独立公网收集仓 / 外部源' : 'Separate Public / External'}</span>
          <span class="hb-mode-desc">${
            zh ? '闭源项目专用 · 开启防泄密脱敏' : 'Closed-source · Dual-track leak guard'
          }</span>
        </button>
      </div>

      ${
        ui.useSeparatePublicRepo
          ? `<div class="hb-row-wrap" style="align-items:flex-end;">
               <div class="hb-field" style="width:122px;">
                 <label class="hb-label">${zh ? '平台' : 'Provider'}</label>
                 <select class="hb-select" id="hb-onb-provider">
                   <option value="github" ${ui.issueProvider === 'github' ? 'selected' : ''}>GitHub</option>
                   <option value="gitlab" ${ui.issueProvider === 'gitlab' ? 'selected' : ''}>GitLab</option>
                   <option value="gitea" ${ui.issueProvider === 'gitea' ? 'selected' : ''}>Gitea</option>
                   <option value="jira" ${ui.issueProvider === 'jira' ? 'selected' : ''}>Jira</option>
                   <option value="zentao" ${ui.issueProvider === 'zentao' ? 'selected' : ''}>禅道 ZenTao</option>
                 </select>
               </div>
               <div class="hb-field" style="flex:1;">
                 <label class="hb-label">${zh ? '仓库或项目标识' : 'Repo Slug / Project Key'}</label>
                 <input class="hb-input mono" id="hb-onb-repo" value="${esc(ui.issueRepo)}" placeholder="owner/public-feedback" />
               </div>
             </div>
             ${
               ui.issueProvider !== 'github'
                 ? `<div class="hb-field">
                      <label class="hb-label">${zh ? '私有化服务地址 (可选)' : 'Self-Hosted Base URL (Optional)'}</label>
                      <input class="hb-input mono" id="hb-onb-baseurl" value="${esc(ui.issueBaseUrl)}" placeholder="https://gitlab.example.com" />
                    </div>`
                 : ''
             }
             <div class="hb-pill-row">
               <span class="hb-pill amber">${ICONS.shield} ${
                 zh
                   ? '已启用双轨防泄密沙箱：自动阻断本地私有路径与子仓源码外泄至公网评论'
                   : 'Dual-track leak guard active: strips private paths & repo slugs from public replies'
               }</span>
             </div>`
          : `<div class="hb-field">
               <label class="hb-label">${zh ? '已检测到的主仓 Issue 地址（可按需修改）' : 'Detected Issue Repository'}</label>
               <input class="hb-input mono" id="hb-onb-repo" value="${esc(ui.issueRepo)}" />
             </div>`
      }
    </div>

    <!-- Step 2: Auto-Discovered Sub-Repositories Checklist -->
    <div class="hb-card">
      <div class="hb-section-head">
        <h3 class="hb-section-title">2. ${
          zh
            ? `已识别的子项目仓库 (${checkedCount}/${d.subRepoCandidates.length})`
            : `Discovered Sub-Repositories (${checkedCount}/${d.subRepoCandidates.length})`
        }</h3>
        ${
          d.subRepoCandidates.length > 0
            ? `<button class="hb-btn hb-btn-xs" data-action="toggle-all-subs">${
                checkedCount === d.subRepoCandidates.length
                  ? zh
                    ? '取消全选'
                    : 'Clear'
                  : zh
                    ? '全选'
                    : 'Select All'
              }</button>`
            : ''
        }
      </div>

      ${
        d.subRepoCandidates.length > 0
          ? `<div class="hb-subrepo-list">
               ${d.subRepoCandidates
                 .map((sub) => {
                   const checked = ui.checkedSubRepoIds.has(sub.id)
                   return `
                     <label class="hb-subrepo-item ${checked ? 'checked' : ''}">
                       <input type="checkbox" data-subrepo-check="${esc(sub.id)}" ${
                         checked ? 'checked' : ''
                       } />
                       <div class="hb-subrepo-body">
                         <div class="hb-subrepo-top">
                           <span class="hb-subrepo-name">${esc(sub.name)}</span>
                           <span class="hb-pill ${sub.cloned ? 'emerald' : 'amber'}">
                             ${sub.cloned ? (zh ? '本地已就绪' : 'Cloned') : zh ? '待克隆' : 'Not Cloned'}
                           </span>
                         </div>
                         <div class="hb-subrepo-slug">${esc(sub.relativePath)} → ${esc(sub.remoteSlug)}</div>
                         ${
                           sub.roleDescription
                             ? `<div class="hb-subrepo-role">${esc(sub.roleDescription)}</div>`
                             : ''
                         }
                         ${
                           sub.dependsOn.length > 0
                             ? `<div class="hb-pill-row" style="margin-top:2px;">
                                  <span class="hb-pill mono">${zh ? '前置依赖:' : 'after:'} ${esc(
                                    sub.dependsOn.join(', ')
                                  )}</span>
                                </div>`
                             : ''
                         }
                       </div>
                     </label>
                   `
                 })
                 .join('')}
             </div>`
          : `<div class="hb-section-sub">${
              zh
                ? '当前目录下暂未扫描到嵌套的子项目 Git 仓库，可在下方手动补充（或仅作为单仓编排启用）。'
                : 'No nested sub-repositories detected yet. Add sub-repos below or initialize as a single root repo.'
            }</div>`
      }

      <details class="hb-disclosure">
        <summary>
          <span>${ICONS.plus} ${zh ? '手动补充其他子仓库（可选）' : 'Add Extra Sub-Repositories (Optional)'}</span>
        </summary>
        <div class="hb-field">
          <label class="hb-label">${zh ? '格式：相对路径=owner/repo（多个用逗号分隔）' : 'Format: path=owner/repo (comma-separated)'}</label>
          <input class="hb-input mono" id="hb-onb-extra" value="${esc(ui.extraSubRepoInput)}" placeholder="Projects/NewService=frank6com/NewService" />
        </div>
      </details>
    </div>

    <!-- Primary Submit Action -->
    <button class="hb-btn hb-btn-emerald hb-btn-block" data-action="scaffold-submit" ${
      ui.busyAction === 'scaffold' ? 'disabled' : ''
    }>
      ${ICONS.sparkles}
      ${
        ui.busyAction === 'scaffold'
          ? zh
            ? '正在生成 .harbor 配置…'
            : 'Initializing .harbor…'
          : zh
            ? `初始化 ${ui.projectName || d.suggestedProjectName} 工作流 (${checkedCount} 个子仓)`
            : `Initialize ${ui.projectName || d.suggestedProjectName} (${checkedCount} Sub-Repos)`
      }
    </button>
  `
}

function previewNextSemverTag(latestTag: string, level: ReleaseLevel): string | null {
  if (level === 'none') return null
  const match = latestTag.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/)
  const major = match ? Number.parseInt(match[1], 10) : 0
  const minor = match ? Number.parseInt(match[2], 10) : 1
  const patch = match ? Number.parseInt(match[3], 10) : 0
  if (level === 'major') return `v${major + 1}.0.0`
  if (level === 'minor') return `v${major}.${minor + 1}.0`
  return `v${major}.${minor}.${patch + 1}`
}

function renderActiveConsoleView(s: HarborDashboardState, zh: boolean): string {
  const activeRuns = s.runs.filter(
    (r) => r.stage !== 'completed' && r.stage !== 'closed_invalid'
  )
  const waitingForUserCount = activeRuns.filter(
    (r) =>
      r.stage === 'awaiting_plan_approval' ||
      r.stage === 'awaiting_final_merge' ||
      r.stage === 'escalated_human'
  ).length

  return `
    <!-- Clean 3-Mode Navigation: Main 5-Step Workbench | Sub-Repos & Memory | Config & Canvas -->
    <nav class="hb-seg-tabs" role="tablist">
      <button class="hb-seg-tab ${ui.activeTab === 'workbench' ? 'active' : ''}" data-tab="workbench">
        ${zh ? '闭环工作台' : 'Workbench'}
        ${waitingForUserCount > 0 ? `<span class="hb-tab-count">${waitingForUserCount}</span>` : ''}
      </button>
      <button class="hb-seg-tab ${ui.activeTab === 'repos' ? 'active' : ''}" data-tab="repos">
        ${zh ? '子仓与记忆' : 'Repos & Mem'} (${s.repos.length})
      </button>
      <button class="hb-seg-tab ${ui.activeTab === 'settings' ? 'active' : ''}" data-tab="settings">
        ${ICONS.settings} ${zh ? '配置与编排' : 'Setup'}
      </button>
    </nav>

    ${
      ui.activeTab === 'workbench'
        ? renderWorkbenchTab(s, zh)
        : ui.activeTab === 'repos'
          ? `${renderReposTab(s, zh)}${renderMemoryAndStatsTab(s, zh)}`
          : renderSettingsTab(s, zh)
    }
  `
}

function renderWorkbenchTab(s: HarborDashboardState, zh: boolean): string {
  const src = s.issueSource
  const isGithub = !src || src.provider === 'github'
  const hasSavedGithubToken = s.hostEnv.savedTrackerTokens.includes('tracker.github.token')
  const needsAuthBanner =
    s.issueSync.authRequired ||
    (isGithub && !s.hostEnv.ghAuthenticated && !hasSavedGithubToken && s.issueSync.ok === false)

  const trackedIssueKeys = new Set(s.runs.map((r) => r.issueKey))
  const pendingInboxIssues = s.inboxIssues.filter((it) => !trackedIssueKeys.has(it.key))

  const activeRuns = s.runs.filter(
    (r) => r.stage !== 'completed' && r.stage !== 'closed_invalid'
  )
  const archivedRuns = s.runs.filter(
    (r) => r.stage === 'completed' || r.stage === 'closed_invalid'
  )

  const sourceWebUrl =
    src?.provider === 'github'
      ? `${(src.baseUrl || 'https://github.com').replace(/\/+$/, '')}/${src.repoOrProject}/issues`
      : ''

  const parts: string[] = []

  // =========================================================================
  // Zone 0: Issue Source Connection Readiness + Auto-Pilot Toggle
  // =========================================================================
  parts.push(`
    <div class="hb-source-card ${needsAuthBanner ? 'needs-auth' : ''}">
      <div class="hb-row-between">
        <div class="hb-row-wrap" style="gap:5px;min-width:0;">
          <span class="hb-status-dot ${needsAuthBanner ? 'setup' : 'ready'}"></span>
          <strong style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            ${esc(src?.repoOrProject || s.rootProjectName)}
          </strong>
          <span class="hb-pill ${src?.isPublicCollectionRepo ? 'amber' : 'blue'}">
            ${
              src?.isPublicCollectionRepo
                ? zh
                  ? '公网采集仓·防泄密'
                  : 'Public Tracker'
                : zh
                  ? '主仓 Issues'
                  : 'Main Issues'
            }
          </span>
        </div>
        <div class="hb-row-wrap" style="gap:4px;flex-shrink:0;">
          ${
            sourceWebUrl
              ? `<button class="hb-btn hb-btn-xs hb-btn-icon" data-orca-url="${esc(sourceWebUrl)}" title="${
                  zh ? '在内置浏览器查看 Issues 页面' : 'Open Issues in Orca Browser'
                }">${ICONS.globe}</button>`
              : ''
          }
          <button class="hb-btn hb-btn-xs" data-action="toggle-edit-source">
            ${ui.editingIssueSource ? (zh ? '收起' : 'Close') : zh ? '改源' : 'Edit'}
          </button>
          <button class="hb-btn hb-btn-xs ${ui.busyAction === 'sync' || s.syncInProgress ? 'hb-spinning' : ''}" data-action="sync-now">
            ${ICONS.refresh} ${zh ? '同步' : 'Sync'}
          </button>
        </div>
      </div>

      <div class="hb-row-between">
        <span class="hb-section-sub" style="font-size:10.5px;">
          ${
            s.autoPilotEnabled
              ? zh
                ? '自动巡航中：新拉取的 Open Issue 自动进入 AI 初审'
                : 'Auto-Pilot ON: new open issues enter AI triage automatically'
              : zh
                ? '手动选单模式：拉取待办列表后，由你点选启动初审'
                : 'Manual Queue: pick issues below to start AI triage'
          }
        </span>
        <button type="button" class="hb-autopilot-toggle ${s.autoPilotEnabled ? 'on' : ''}" data-action="toggle-autopilot">
          <span class="hb-mini-dot ${s.autoPilotEnabled ? 'on' : ''}"></span>
          ${zh ? (s.autoPilotEnabled ? '自动巡航: 开' : '自动巡航: 关') : s.autoPilotEnabled ? 'Auto: ON' : 'Auto: OFF'}
        </button>
      </div>

      ${
        ui.editingIssueSource
          ? `<div class="hb-track-box" style="gap:6px;">
               <div class="hb-slot-grid">
                 <select class="hb-select" id="hb-edit-src-prov">
                   ${(['github', 'gitlab', 'gitea', 'jira', 'zentao'] as const)
                     .map(
                       (p) =>
                         `<option value="${p}" ${ui.editSourceProvider === p ? 'selected' : ''}>${p.toUpperCase()}</option>`
                     )
                     .join('')}
                 </select>
                 <label class="hb-row-wrap" style="font-size:11px;cursor:pointer;">
                   <input type="checkbox" id="hb-edit-src-pub" ${ui.editSourcePublic ? 'checked' : ''} style="accent-color:var(--hb-accent);" />
                   <span>${zh ? '外部公开收集仓' : 'Public Repo'}</span>
                 </label>
               </div>
               <div class="hb-row-wrap" style="flex-wrap:nowrap;">
                 <input class="hb-input mono" id="hb-edit-src-repo" value="${esc(
                   ui.editSourceRepo
                 )}" placeholder="frank6com/public-issues" />
                 <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="save-issue-source">
                   ${zh ? '保存并同步' : 'Save'}
                 </button>
               </div>
             </div>`
          : ''
      }

      ${
        needsAuthBanner
          ? `<div class="hb-track-box" style="border-color:var(--hb-amber-border);background:var(--hb-amber-soft);gap:6px;">
               <div style="font-size:11px;font-weight:600;color:var(--hb-amber);">
                 ${ICONS.lock} ${esc(
                   s.issueSync.errorMessage ||
                     (zh
                       ? '访问该私有仓库需要 GitHub 访问令牌（只需粘贴一次，加密存入系统钥匙串）'
                       : 'GitHub PAT required to poll private issues & open/merge PRs')
                 )}
               </div>
               <div class="hb-row-wrap" style="flex-wrap:nowrap;">
                 <input class="hb-input mono" type="password" id="hb-inline-gh-token" value="${esc(
                   ui.inlineGithubToken
                 )}" placeholder="${
                   zh ? '粘贴 GitHub PAT (ghp_... 或 github_pat_...)' : 'Paste GitHub PAT'
                 }" />
                 <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="save-inline-gh-token">
                   ${zh ? '保存并拉取' : 'Save & Sync'}
                 </button>
               </div>
             </div>`
          : !s.issueSync.ok && s.issueSync.errorMessage
            ? `<div class="hb-section-sub" style="color:var(--hb-amber);">${esc(s.issueSync.errorMessage)}</div>`
            : ''
      }
    </div>
  `)

  // =========================================================================
  // Zone 1: Step ① — Open Issues Queue + "+ 新建需求"
  // =========================================================================
  parts.push(`
    <div class="hb-card">
      <div class="hb-section-head">
        <h3 class="hb-section-title">
          <span class="hb-pill blue mono">STEP 1</span>
          ${zh ? `待处理 Issue 池 (${pendingInboxIssues.length})` : `Open Issues Queue (${pendingInboxIssues.length})`}
        </h3>
        <button class="hb-btn hb-btn-xs ${ui.showNewTaskForm ? 'hb-btn-primary' : ''}" data-action="toggle-new-task">
          ${ICONS.plus} ${zh ? '新建需求' : 'New Task'}
        </button>
      </div>

      ${
        ui.showNewTaskForm
          ? `<div class="hb-track-box" style="border-color:var(--hb-accent-border);gap:7px;">
               <div style="font-size:11.5px;font-weight:650;">
                 ${zh ? '发起新改进需求（直接进入五步开发闭环）' : 'Create New Requirement'}
               </div>
               <input class="hb-input" id="hb-quick-title" value="${esc(ui.quickTitle)}" placeholder="${
                 zh ? '需求标题：例如 升级鉴权令牌刷新协议并在 shared-protocol 与 cloud-gateway 同步适配' : 'Requirement title…'
               }" />
               <textarea class="hb-textarea" id="hb-quick-body" placeholder="${
                 zh ? '详细描述、重现步骤或架构约束（可选）…' : 'Details or constraints (optional)…'
               }">${esc(ui.quickBody)}</textarea>
               ${
                 isGithub && (s.hostEnv.ghAuthenticated || hasSavedGithubToken)
                   ? `<label class="hb-row-wrap" style="font-size:11px;cursor:pointer;">
                        <input type="checkbox" id="hb-quick-remote" ${
                          ui.createOnRemoteGithub ? 'checked' : ''
                        } style="accent-color:var(--hb-accent);" />
                        <span>${
                          zh
                            ? `同时在 GitHub (${esc(src?.repoOrProject)}) 创建真实 Issue`
                            : `Also open real GitHub Issue in ${esc(src?.repoOrProject)}`
                        }</span>
                      </label>`
                   : ''
               }
               <div class="hb-row-wrap">
                 <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="launch-quick">
                   ${ICONS.play} ${zh ? '提交并开始 AI 初审' : 'Submit & Start AI Triage'}
                 </button>
                 <button class="hb-btn hb-btn-xs" data-action="toggle-new-task">${
                   zh ? '取消' : 'Cancel'
                 }</button>
               </div>
             </div>`
          : ''
      }

      ${
        pendingInboxIssues.length > 0
          ? pendingInboxIssues
              .slice(0, 12)
              .map((iss) => renderInboxIssueRow(iss, zh))
              .join('')
          : `<div class="hb-section-sub">
               ${
                 needsAuthBanner
                   ? zh
                     ? '配置上方 GitHub 令牌后即可自动同步远端待办 Issues；你也可以随时点右上角「+ 新建需求」直接体验完整闭环。'
                     : 'Save a GitHub token above to sync remote issues, or click "+ New Task" to start immediately.'
                   : zh
                     ? `仓库 ${esc(
                         src?.repoOrProject || ''
                       )} 当前没有未处理的 Open Issues。在 GitHub 新提 Issue 后点「同步」，或点「+ 新建需求」即可启动。`
                     : 'No untriaged open issues right now. Submit an issue on GitHub and click Sync, or click "+ New Task".'
               }
             </div>`
      }
    </div>
  `)

  // =========================================================================
  // Zone 2: Live Dynamic Pipeline Steps & Active Run Cards (100% Driven by pipeline.harbor.yaml!)
  // =========================================================================
  if (activeRuns.length === 0) {
    parts.push(`
      <div class="hb-card">
        <div class="hb-section-head">
          <div class="hb-section-title">
            <span class="hb-pill mono">${s.pipelineSteps.length} STEPS</span>
            ${zh ? '当前生效的动态流程链路' : 'Active Pipeline Step Sequence'}
          </div>
          <button class="hb-btn hb-btn-xs" data-action="open-canvas">
            ${ICONS.layers} ${zh ? '打开 Harbor Flow 编排' : 'Harbor Flow'}
          </button>
        </div>
        ${renderDynamicStepperHtml(s, null, zh)}
        <div class="hb-section-sub">
          ${
            zh
              ? '以上步骤顺序与数量 100% 实时读取自你的流水线配置（非写死）。点击右上角「调整顺序 / 增删环节」可自由上下移动任意步骤、插入新 Agent 或删减卡点，此处会实时联动变化。'
              : 'Steps above reflect your live .harbor/pipeline.harbor.yaml order. Click "Edit Steps" to reorder, insert, or remove any stage.'
          }
        </div>
      </div>
    `)
  } else {
    const conflictBanner = renderConflictGuardBannerHtml(s.fileConflicts, zh)
    if (conflictBanner) parts.push(conflictBanner)
    for (const run of activeRuns) {
      parts.push(renderUnifiedRunLifecycleCard(s, run, zh))
    }
  }

  // =========================================================================
  // Zone 3: Archived / Completed Closed-Loop Runs
  // =========================================================================
  if (archivedRuns.length > 0) {
    parts.push(`
      <details class="hb-disclosure">
        <summary>
          <span>${ICONS.check} ${
            zh ? `已闭环 / 已归档记录 (${archivedRuns.length})` : `Completed & Closed (${archivedRuns.length})`
          }</span>
        </summary>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${archivedRuns
            .slice(0, 10)
            .map(
              (r) => `
            <div class="hb-track-box">
              <div class="hb-row-between">
                <strong style="font-size:11.5px;">#${esc(r.issueNumber)} ${esc(r.issueTitle)}</strong>
                <span class="hb-pill ${r.stage === 'completed' ? 'emerald' : 'mono'}">
                  ${r.stage === 'completed' ? (zh ? '已合入闭环' : 'Merged') : zh ? '已驳回关单' : 'Closed'}
                </span>
              </div>
              <div class="hb-ws-path">${esc(r.targetSubRepos.join(' → ') || '-')} · ${esc(
                r.timeline[r.timeline.length - 1]?.summary || ''
              )}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </details>
    `)
  }

  return parts.join('')
}

function renderInboxIssueRow(iss: ExternalIssue, zh: boolean): string {
  return `
    <div class="hb-issue-row">
      <div class="hb-row-between" style="align-items:flex-start;">
        <div style="font-weight:650;font-size:12px;line-height:1.35;">
          <span class="mono" style="color:var(--hb-accent);">#${esc(iss.number)}</span>
          ${esc(iss.title)}
        </div>
      </div>
      <div class="hb-row-between">
        <div class="hb-row-wrap" style="gap:4px;">
          <span class="hb-ws-path">@${esc(iss.author)}</span>
          ${iss.labels
            .slice(0, 3)
            .map((l) => `<span class="hb-pill mono">${esc(l)}</span>`)
            .join('')}
        </div>
        <div class="hb-row-wrap" style="gap:4px;">
          ${
            iss.url
              ? `<button class="hb-btn hb-btn-xs" data-orca-url="${esc(iss.url)}">${
                  zh ? '原帖' : 'View'
                }</button>`
              : ''
          }
          <button class="hb-btn hb-btn-xs" data-dismiss-issue="${esc(iss.key)}" title="${
            zh ? '从待办池忽略' : 'Ignore'
          }">${zh ? '忽略' : 'Skip'}</button>
          <button class="hb-btn hb-btn-primary hb-btn-xs" data-triage-issue="${esc(iss.key)}">
            ${ICONS.play} ${zh ? '送交 AI 初审' : 'AI Triage'}
          </button>
        </div>
      </div>
    </div>
  `
}

function renderDynamicStepperHtml(
  s: HarborDashboardState,
  run: WorkflowRun | null,
  zh: boolean
): string {
  const steps = s.pipelineSteps
  if (steps.length === 0) {
    return `<div class="hb-section-sub">${zh ? '尚未配置任何流程步骤' : 'No steps configured'}</div>`
  }

  let currentIdx = -1
  let isWaitingGate = false
  if (run) {
    currentIdx = steps.findIndex((st) => st.nodeId === run.currentNodeId)
    if (currentIdx < 0) {
      if (run.stage === 'awaiting_plan_approval') {
        currentIdx = steps.findIndex((st) => st.isHumanGate)
      } else if (run.stage === 'coding') {
        currentIdx = steps.findIndex((st) => st.kind === 'coding_agent')
      } else if (run.stage === 'cross_reviewing') {
        currentIdx = steps.findIndex((st) => st.kind === 'cross_review_agent')
      } else if (run.stage === 'awaiting_final_merge' || run.stage === 'escalated_human') {
        currentIdx = steps.map((st) => st.isHumanGate).lastIndexOf(true)
      }
    }
    isWaitingGate =
      run.stage === 'awaiting_plan_approval' ||
      run.stage === 'awaiting_final_merge' ||
      run.stage === 'escalated_human'
  }

  return `
    <div class="hb-stepper">
      ${steps
        .map((st, idx) => {
          const isDone = run !== null && currentIdx >= 0 && idx < currentIdx
          const isCurrent = run !== null && idx === currentIdx
          const cls = isDone
            ? 'done'
            : isCurrent
              ? isWaitingGate || st.isHumanGate
                ? 'gate'
                : 'active'
              : ''
          const chip = `
            <div class="hb-step ${cls}">
              <span class="hb-step-num">${isDone ? '✓' : st.stepNumber}</span>
              <span>${esc(st.label)}</span>
              ${
                st.executorSummary
                  ? `<span class="hb-step-exec">(${esc(st.executorSummary)})</span>`
                  : ''
              }
            </div>
          `
          return idx < steps.length - 1 ? `${chip}<span class="hb-step-sep">→</span>` : chip
        })
        .join('')}
    </div>
  `
}

function renderUnifiedRunLifecycleCard(
  s: HarborDashboardState,
  run: WorkflowRun,
  zh: boolean
): string {
  const gate = s.pendingGates.find((g) => g.runId === run.runId) ?? null
  const grp =
    s.prGroups.find((g) => g.runId === run.runId) ?? run.prGroup ?? null
  const isGate = Boolean(gate)
  const isPreMergeGate = Boolean(gate && gate.gateType === 'triage_approval' && !grp)
  const isMergeGate = Boolean(
    grp && (run.stage === 'awaiting_final_merge' || run.stage === 'escalated_human' || gate?.gateType === 'final_merge_approval')
  )
  const isCodingNow = run.stage === 'coding' || run.stage === 'creating_prs'

  const matchedStep = s.pipelineSteps.find((st) => st.nodeId === run.currentNodeId)
  const stepPrefix = matchedStep
    ? zh
      ? `第 ${matchedStep.stepNumber}/${s.pipelineSteps.length} 步 [${matchedStep.label}]：`
      : `Step ${matchedStep.stepNumber}/${s.pipelineSteps.length} [${matchedStep.label}]: `
    : ''

  const subRepoRows = s.repos.filter((r) => r.role === 'subrepo')
  const stepHeadline = isPreMergeGate
    ? `${stepPrefix}${zh ? '等待你复审方案、确认涉及子仓并放行下一步' : 'Awaiting your plan review & sub-repo confirmation'}`
    : isMergeGate
      ? `${stepPrefix}${zh ? '等待你终审关联 PR 并决定合入与发版策略' : 'Awaiting your final merge & release decision'}`
      : isCodingNow
        ? `${stepPrefix}${zh ? `${run.assignedCoderAgent} 正在隔离子仓 Worktree 执行中` : `${run.assignedCoderAgent} running in isolated worktrees`}`
        : run.stage === 'waiting_user_feedback'
          ? `${stepPrefix}${zh ? '已发送回帖，等待提单用户补充信息' : 'Waiting for reporter feedback'}`
          : `${stepPrefix}${zh ? '正在执行当前节点任务…' : 'Executing current pipeline step…'}`

  let bodySectionHtml = ''

  if (isPreMergeGate && gate) {
    const chosenAgent = ui.gateAgents[gate.gateId] ?? gate.suggestedAgent
    const commentVal = ui.gateComments[gate.gateId] ?? ''
    const pubDraftVal =
      ui.gatePublicDrafts[gate.gateId] ?? gate.triageReport?.publicSanitizedDraft ?? ''
    const postNowChecked = Boolean(ui.gatePostPublicNow[gate.gateId])
    const selectedSubIds = new Set(
      ui.gateSubRepos[gate.gateId] ??
        (gate.suggestedRepos.length > 0 ? gate.suggestedRepos : run.targetSubRepos)
    )
    const isLiveTriage = gate.triageReport?.executionSource === 'live_cli'

    bodySectionHtml = `
      ${
        gate.triageReport
          ? `<div class="hb-track-box">
               <div class="hb-row-between">
                 <span style="font-weight:650;font-size:11px;color:var(--hb-accent);">
                   ${ICONS.shield} ${zh ? 'AI 初审评估结论' : 'AI Triage Analysis'}
                 </span>
                 <div class="hb-row-wrap" style="gap:4px;">
                   <span class="hb-pill ${isLiveTriage ? 'emerald' : 'mono'}" title="${esc(
                     gate.triageReport.executionNote || ''
                   )}">
                     ${
                       isLiveTriage
                         ? zh
                           ? 'CLI 实测推理'
                           : 'Live CLI'
                         : zh
                           ? '本地拓扑快审'
                           : 'Local Analyzer'
                     }
                   </span>
                   <span class="hb-pill mono">Risk: ${esc(gate.triageReport.riskLevel)}</span>
                 </div>
               </div>
               <div>${esc(gate.triageReport.internalSummary)}</div>
               ${
                 gate.triageReport.architectureNotes
                   ? `<div class="hb-ws-path">${esc(gate.triageReport.architectureNotes)}</div>`
                   : ''
               }
               ${
                 run.isPublicSource
                   ? `<div style="border-top:1px solid var(--hb-border);padding-top:6px;margin-top:3px;display:flex;flex-direction:column;gap:5px;">
                        <div class="hb-row-between">
                          <strong style="font-size:10.5px;color:var(--hb-fg);">
                            ${zh ? '对外脱敏回帖草稿（可直接编辑，提交时自动二次脱敏）：' : 'Editable Sanitized Public Reply Draft:'}
                          </strong>
                          <span class="hb-pill amber" style="font-size:9.5px;">${
                            zh ? '双轨防泄密保护' : 'Leak Guard'
                          }</span>
                        </div>
                        <textarea class="hb-textarea" style="min-height:52px;font-size:11px;" data-gate-pubdraft="${esc(
                          gate.gateId
                        )}">${esc(pubDraftVal)}</textarea>
                        ${
                          !run.issueKey.startsWith('local:')
                            ? `<label class="hb-row-wrap" style="font-size:10.5px;cursor:pointer;color:var(--hb-muted);">
                                 <input type="checkbox" data-gate-postnow="${esc(gate.gateId)}" ${
                                   postNowChecked ? 'checked' : ''
                                 } style="accent-color:var(--hb-accent);" />
                                 <span>${
                                   zh
                                     ? '批准开工时同步将上方回复发至公网 Issue（点「追问用户 / 驳回关单」也会使用上方内容）'
                                     : 'Post reply above to public issue upon approval (also used for Ask Info / Reject)'
                                 }</span>
                               </label>`
                            : ''
                        }
                      </div>`
                   : ''
               }
             </div>`
          : ''
      }

      ${
        subRepoRows.length > 0
          ? `<div class="hb-field">
               <label class="hb-label">${
                 zh
                   ? `勾选本次要修改的子仓 (${selectedSubIds.size} 个已选，自动建立隔离分支)`
                   : `Target Sub-Repos (${selectedSubIds.size} selected)`
               }</label>
               <div class="hb-repo-chip-grid">
                 ${subRepoRows
                   .map((sr) => {
                     const checked = selectedSubIds.has(sr.id)
                     return `
                       <label class="hb-repo-chip ${checked ? 'checked' : ''}">
                         <input type="checkbox" data-gate-repo="${esc(gate.gateId)}::${esc(
                           sr.id
                         )}" ${checked ? 'checked' : ''} />
                         <span>${esc(sr.name)}</span>
                       </label>
                     `
                   })
                   .join('')}
               </div>
             </div>`
          : ''
      }

      <div class="hb-field">
        <label class="hb-label">${zh ? '指派执行的编码 Agent' : 'Assign Coding Agent'}</label>
        <select class="hb-select" data-gate-agent="${esc(gate.gateId)}">
          ${renderAgentOptionsHtml(s.hostEnv.agents, chosenAgent, zh)}
        </select>
      </div>

      <textarea class="hb-textarea" data-gate-comment="${esc(gate.gateId)}" placeholder="${
        zh
          ? '填写审核意见或技术实现要求（不仅会下发给编码 Agent，有通用价值的规范还会沉淀进项目记忆库）…'
          : 'Maintainer instructions for the Coding Agent…'
      }">${esc(commentVal)}</textarea>

      <div class="hb-row-wrap">
        <button class="hb-btn hb-btn-emerald hb-btn-xs" style="flex:1;padding:7px 10px;" data-gate-resolve="${esc(
          gate.gateId
        )}::approve">
          ${ICONS.check} ${zh ? '批准并派发 Agent 开工' : 'Approve & Dispatch Agent'}
        </button>
        <button class="hb-btn hb-btn-xs" data-gate-resolve="${esc(
          gate.gateId
        )}::request_info">${zh ? '追问用户' : 'Ask Info'}</button>
        <button class="hb-btn hb-btn-danger hb-btn-xs" data-gate-resolve="${esc(
          gate.gateId
        )}::reject">${zh ? '驳回关单' : 'Close'}</button>
      </div>
    `
  }

  else if (isCodingNow) {
    const wtList = Object.values(run.worktrees)
    const issueSlug = `issue-${String(run.issueNumber).replace(/[^a-zA-Z0-9_-]/g, '')}`
    const relBriefPath = `.harbor/worktrees/${issueSlug}/HARBOR_TASK_BRIEF.md`
    bodySectionHtml = `
      <div class="hb-track-box">
        <div class="hb-row-between">
          <span style="font-weight:650;font-size:11px;color:var(--hb-accent);">
            ${ICONS.terminal} ${
              zh ? `已挂载主仓 SOP 并切出子仓隔离 Worktree：` : `Isolated Git worktrees active:`
            }
          </span>
          <button type="button" class="hb-btn hb-btn-xs" style="padding:1px 6px;font-size:10px;" data-open-ws-file="${esc(
            relBriefPath
          )}">${zh ? '任务书 ↗' : 'Brief ↗'}</button>
        </div>
        ${
          wtList.length > 0
            ? wtList
                .map(
                  (w) => `
                <div class="hb-row-between mono" style="font-size:10.5px;">
                  <span>${esc(w.subRepoId)}</span>
                  <span class="hb-ws-path">${esc(w.branch)}</span>
                </div>`
                )
                .join('')
            : `<div class="hb-ws-path">${esc(run.targetSubRepos.join(', '))}</div>`
        }
        <div class="hb-section-sub" style="font-size:10.5px;">
          ${
            zh
              ? '提示：Agent 正常结束后会自动流转下一步；若 Agent 在终端等待你确认或你已手动补改完毕，可直接点击下方按钮推进建 PR 与异构复核。'
              : 'Tip: Auto-advances when the CLI exits; if you finished or adjusted edits manually in terminal, click Advance below.'
          }
        </div>
      </div>
      <div class="hb-row-wrap">
        <button class="hb-btn hb-btn-xs" data-focus-run="${esc(run.runId)}">
          ${ICONS.terminal} ${zh ? '查看编码终端' : 'View Terminal'}
        </button>
        <button class="hb-btn hb-btn-primary hb-btn-xs" style="flex:1;" data-advance-coding="${esc(
          run.runId
        )}">
          ${ICONS.gitPullRequest} ${zh ? '确认编码完成 → 提 PR 并进复核' : 'Confirm Coded -> Open PR & Review'}
        </button>
      </div>
    `
  }

  else if (isMergeGate && grp) {
    const rel = ui.groupReleases[grp.groupId] ?? grp.selectedReleaseLevel
    const relevantWorkflows = s.detectedWorkflows.filter(
      (wf) => wf.subRepoId === 'orchestrator-root' || grp.mergeOrder.includes(wf.subRepoId)
    )
    const chosenActions = new Set(
      ui.groupActions[grp.groupId] ?? grp.selectedActions
    )
    const customWf = ui.groupCustomAction[grp.groupId] ?? ''

    // Compute exact next tag preview across target sub-repos!
    const tagPreviews =
      rel === 'none'
        ? []
        : grp.mergeOrder
            .map((subId) => {
              const repoRow = s.repos.find((r) => r.id === subId)
              const curTag = repoRow?.latestTag || 'v0.1.0'
              const nextTag = previewNextSemverTag(curTag, rel)
              return nextTag ? `${repoRow?.name || subId}: ${curTag} → ${nextTag}` : null
            })
            .filter(Boolean)

    bodySectionHtml = `
      ${
        run.reviewReport
          ? `<div class="hb-track-box" style="border-color:var(--hb-emerald-border);background:var(--hb-emerald-soft);">
               <div class="hb-row-between">
                 <span style="font-weight:650;font-size:11px;color:var(--hb-emerald);">
                   ${ICONS.check} ${
                     zh
                       ? `异构 Agent 复核报告 (${esc(run.reviewReport.reviewerAgent)} · 第 ${run.reviewReport.round} 轮)`
                       : `Cross-Agent Review (${esc(run.reviewReport.reviewerAgent)} · R${run.reviewReport.round})`
                   }
                 </span>
                 <div class="hb-row-wrap" style="gap:4px;">
                   <span class="hb-pill ${
                     run.reviewReport.executionSource === 'live_cli' ? 'emerald' : 'mono'
                   }" title="${esc(run.reviewReport.executionNote || '')}">
                     ${
                       run.reviewReport.executionSource === 'live_cli'
                         ? zh
                           ? 'CLI 实测审查'
                           : 'Live CLI'
                         : zh
                           ? '测试与契约预检'
                           : 'Test & Contract Check'
                     }
                   </span>
                   <span class="hb-pill emerald mono">${esc(run.reviewReport.verdict)}</span>
                 </div>
               </div>
               <div>${esc(run.reviewReport.summary)}</div>
               ${
                 run.reviewReport.findings.length > 0
                   ? `<div style="display:flex;flex-direction:column;gap:3px;margin-top:3px;font-size:10.5px;">
                        ${run.reviewReport.findings
                          .slice(0, 5)
                          .map(
                            (f) =>
                              `<div class="hb-ws-path">[${esc(f.severity)}] ${esc(f.subRepoId)}${
                                f.file ? `:${esc(f.file)}` : ''
                              } — ${esc(f.message)}</div>`
                          )
                          .join('')}
                      </div>`
                   : ''
               }
             </div>`
          : ''
      }

      ${renderInlineDiffPreviewsHtml(run.diffPreviews, zh)}

      <div class="hb-field">
        <label class="hb-label">${
          zh
            ? `待合入关联 PR 组（拓扑合入顺序：${grp.mergeOrder.join(' → ')}）`
            : `Linked PRs (Merge Order: ${grp.mergeOrder.join(' -> ')})`
        }</label>
        ${grp.items
          .map(
            (it) => `
          <div class="hb-track-box">
            <div class="hb-row-between">
              <span style="font-weight:650;">${esc(it.subRepoName)} #${it.prNumber}</span>
              <span class="hb-pill ${
                it.state === 'merged' ? 'emerald' : it.ciStatus === 'failure' ? 'danger' : 'blue'
              } mono">${it.state === 'merged' ? 'MERGED' : `CI:${it.ciStatus}`}</span>
            </div>
            <div class="hb-row-between">
              <span class="hb-ws-path">${esc(it.branch)} → ${esc(it.baseBranch)}</span>
              <div class="hb-row-wrap" style="gap:4px;">
                <button class="hb-btn hb-btn-xs" data-orca-url="${esc(it.url)}">${ICONS.globe} ${
                  zh ? '查看 PR' : 'View PR'
                }</button>
                ${
                  it.state === 'open'
                    ? `<button class="hb-btn hb-btn-xs" data-single-merge="${esc(
                        grp.groupId
                      )}::${esc(it.subRepoId)}">${zh ? '单独合入' : 'Merge 1'}</button>`
                    : ''
                }
              </div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>

      <div class="hb-track-box" style="gap:7px;">
        <div style="font-size:11px;font-weight:650;">
          ${zh ? '终审合入后动作判断（发版 Tag & GitHub Actions）' : 'Post-Merge Release Tag & Actions Decision'}
        </div>
        <div class="hb-field">
          <label class="hb-label">${zh ? '1. 是否自动打 Git Tag 发版' : '1. SemVer Git Tag Release'}</label>
          <select class="hb-select" data-group-release="${esc(grp.groupId)}">
            <option value="none" ${rel === 'none' ? 'selected' : ''}>${
              zh ? '不发版 — 仅合入 main 分支' : 'None — Merge into main only'
            }</option>
            <option value="patch" ${rel === 'patch' ? 'selected' : ''}>${
              zh ? 'patch 修订发版 (vX.Y.Z+1)' : 'patch Release (vX.Y.Z+1)'
            }</option>
            <option value="minor" ${rel === 'minor' ? 'selected' : ''}>${
              zh ? 'minor 特性发版 (vX.Y+1.0)' : 'minor Release (vX.Y+1.0)'
            }</option>
            <option value="major" ${rel === 'major' ? 'selected' : ''}>${
              zh ? 'major 重大发版 (vX+1.0.0)' : 'major Release (vX+1.0.0)'
            }</option>
          </select>
          ${
            tagPreviews.length > 0
              ? `<div class="hb-ws-path" style="color:var(--hb-emerald);">${
                  zh ? '预计生成标签：' : 'Next tags: '
                }${esc(tagPreviews.join(' · '))}</div>`
              : ''
          }
        </div>

        <div class="hb-field">
          <label class="hb-label">${
            zh ? '2. 是否触发 GitHub Actions 工作流（可选）' : '2. Trigger GitHub Actions Workflows (optional)'
          }</label>
          ${
            relevantWorkflows.length > 0
              ? `<div class="hb-repo-chip-grid">
                   ${relevantWorkflows
                     .map((wf) => {
                       const checked = chosenActions.has(wf.workflowFile)
                       return `
                         <label class="hb-repo-chip ${checked ? 'checked' : ''}">
                           <input type="checkbox" data-group-wf="${esc(grp.groupId)}::${esc(
                             wf.workflowFile
                           )}" ${checked ? 'checked' : ''} />
                           <span>${esc(wf.subRepoName)}:${esc(wf.workflowFile)}</span>
                         </label>
                       `
                     })
                     .join('')}
                 </div>`
              : `<input class="hb-input mono" data-group-custom-wf="${esc(
                  grp.groupId
                )}" value="${esc(customWf)}" placeholder="${
                  zh ? '留空不触发；或填 workflow 文件名如 release.yml' : 'Optional workflow file e.g. release.yml'
                }" />`
          }
        </div>
      </div>

      <div class="hb-row-wrap">
        <button class="hb-btn hb-btn-emerald" style="flex:1;padding:8px 12px;font-weight:650;" data-atomic-merge="${esc(
          grp.groupId
        )}" ${!grp.preflightReady ? 'disabled' : ''}>
          ${ICONS.gitMerge} ${
            zh
              ? `终审通过：一键联动合入 main (${grp.items.filter((i) => i.state === 'open').length} PR)`
              : `Approve & Atomic Merge to main`
          }
        </button>
        ${
          gate
            ? `<button class="hb-btn hb-btn-xs" data-gate-resolve="${esc(
                gate.gateId
              )}::arbitrate_rework">${zh ? '打回重修' : 'Rework'}</button>`
            : ''
        }
      </div>
    `
  }

  return `
    <div class="hb-card ${isGate ? 'hb-card-highlight' : ''}">
      <div class="hb-row-between">
        <div style="font-weight:650;font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          <span class="mono" style="color:var(--hb-accent);">#${esc(run.issueNumber)}</span>
          ${esc(run.issueTitle)}
        </div>
        <span class="hb-ws-path">${formatRelativeTime(run.updatedAt, zh)}</span>
      </div>

      ${renderDynamicStepperHtml(s, run, zh)}

      <div style="font-size:11.5px;font-weight:600;color:${
        isGate ? 'var(--hb-amber)' : 'var(--hb-fg-secondary)'
      };">
        ${esc(stepHeadline)}
      </div>

      ${bodySectionHtml}
    </div>
  `
}

function renderReposTab(s: HarborDashboardState, zh: boolean): string {
  const missingCloneCount = s.repos.filter((r) => r.role === 'subrepo' && !r.cloned).length
  const parts: string[] = []

  if (missingCloneCount > 0) {
    parts.push(`
      <div class="hb-card hb-card-highlight">
        <div class="hb-row-between">
          <span style="font-size:11.5px;font-weight:600;">
            ${zh ? `发现 ${missingCloneCount} 个子仓尚未克隆至本地` : `${missingCloneCount} sub-repo(s) not cloned locally`}
          </span>
          <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="init-subrepos">
            ${zh ? '一键拉齐并注册' : 'Clone & Register'}
          </button>
        </div>
      </div>
    `)
  }

  for (const r of s.repos) {
    const rolePillClass =
      r.role === 'orchestrator' ? 'blue' : r.role === 'issue_source' ? 'amber' : 'emerald'
    const roleText =
      r.role === 'orchestrator'
        ? zh
          ? '编排主仓'
          : 'Root'
        : r.role === 'issue_source'
          ? zh
            ? '采集仓'
            : 'Tracker'
          : zh
            ? '子仓'
            : 'Sub-Repo'

    parts.push(`
      <div class="hb-repo-card">
        <div class="hb-row-between">
          <div class="hb-row-wrap" style="gap:5px;">
            <span class="hb-pill ${rolePillClass}">${roleText}</span>
            <strong style="font-size:12.5px;">${esc(r.name)}</strong>
          </div>
          <span class="hb-pill mono">${
            r.role === 'issue_source'
              ? esc(r.provider)
              : r.cloned
                ? `${esc(r.currentBranch)} · ${esc(r.latestTag)}`
                : zh
                  ? '未克隆'
                  : 'not cloned'
          }</span>
        </div>

        ${
          r.roleDescription
            ? `<div class="hb-section-sub" style="font-size:11px;">${esc(r.roleDescription)}</div>`
            : ''
        }

        ${
          r.role === 'subrepo'
            ? `<div class="hb-pill-row">
                 <span class="hb-pill mono">
                   ${
                     r.dependsOn && r.dependsOn.length > 0
                       ? `${zh ? '前置合入依赖:' : 'after:'} ${esc(r.dependsOn.join(', '))}`
                       : zh
                         ? '最上游仓库（优先合入）'
                         : 'upstream root (merges first)'
                   }
                 </span>
                 ${
                   r.releaseWorkflows && r.releaseWorkflows.length > 0
                     ? `<span class="hb-pill blue mono">Actions: ${esc(
                         r.releaseWorkflows.join(', ')
                       )}</span>`
                     : ''
                 }
               </div>`
            : ''
        }

        <div class="hb-row-between">
          <span class="hb-ws-path">${esc(r.remoteSlug)}</span>
          ${
            r.role !== 'issue_source' && r.cloned
              ? `<span class="hb-ws-path">${r.activeWorktreeCount} WT · ${
                  r.dirtyFilesCount > 0 ? `${r.dirtyFilesCount} dirty` : 'clean'
                } · ${r.openPrCount} PR</span>`
              : ''
          }
        </div>

        <div class="hb-repo-links">
          <button class="hb-btn hb-btn-xs" data-orca-url="${esc(r.issuesUrl)}" title="${
            zh ? '在 Orca 内置浏览器查看 Issues' : 'Open Issues in Orca Browser'
          }">
            ${ICONS.globe} Issues
          </button>
          ${
            r.role !== 'issue_source'
              ? `<button class="hb-btn hb-btn-xs" data-orca-url="${esc(r.prsUrl)}">${ICONS.gitPullRequest} PRs</button>
                 <button class="hb-btn hb-btn-xs" data-orca-url="${esc(r.actionsUrl)}">${ICONS.activity} Actions</button>
                 <button class="hb-btn hb-btn-xs" data-orca-url="${esc(r.tagsUrl)}">${ICONS.tag} Tags</button>`
              : ''
          }
          ${
            r.localPath && r.cloned
              ? `<button class="hb-btn hb-btn-xs" data-open-term="${esc(r.localPath)}">${ICONS.terminal} ${
                  zh ? '终端' : 'Shell'
                }</button>`
              : ''
          }
          <button class="hb-btn hb-btn-xs hb-btn-icon" data-ext-url="${esc(r.webUrl)}" title="${
            zh ? '系统外部浏览器打开' : 'Open in External Browser'
          }">
            ${ICONS.externalLink}
          </button>
        </div>

        ${
          r.role === 'subrepo'
            ? (() => {
                const siblingSubs = s.repos.filter(
                  (other) => other.role === 'subrepo' && other.id !== r.id
                )
                const curDeps = new Set(ui.subRepoDepsDraft[r.id] ?? r.dependsOn ?? [])
                const curWfs =
                  ui.subRepoWfDraft[r.id] ?? (r.releaseWorkflows ?? []).join(', ')
                const curRoleDesc = ui.subRepoRoleDraft[r.id] ?? r.roleDescription ?? ''
                return `
                  <details class="hb-disclosure" style="margin-top:4px;">
                    <summary>
                      <span>${ICONS.settings} ${
                        zh
                          ? '编辑合入拓扑依赖 (dependsOn) 与默认发版工作流'
                          : 'Edit Topological Dependencies & Release Workflows'
                      }</span>
                    </summary>
                    <div style="display:flex;flex-direction:column;gap:6px;padding-top:4px;">
                      ${
                        siblingSubs.length > 0
                          ? `<div class="hb-field">
                               <label class="hb-label">${
                                 zh
                                   ? '前置依赖子仓（勾选的仓库必须在此仓之前先合入 PR）'
                                   : 'Upstream Sub-Repos (must merge before this repo)'
                               }</label>
                               <div class="hb-repo-chip-grid">
                                 ${siblingSubs
                                   .map((sib) => {
                                     const checked = curDeps.has(sib.id)
                                     return `
                                       <label class="hb-repo-chip ${checked ? 'checked' : ''}">
                                         <input type="checkbox" data-subcfg-dep="${esc(
                                           r.id
                                         )}::${esc(sib.id)}" ${checked ? 'checked' : ''} />
                                         <span>${esc(sib.name)}</span>
                                       </label>
                                     `
                                   })
                                   .join('')}
                               </div>
                             </div>`
                          : ''
                      }
                      <div class="hb-field">
                        <label class="hb-label">${
                          zh
                            ? '职责说明（供 AI 初审自动识别归属子仓参考）'
                            : 'Role Description (helps AI Triage route issues)'
                        }</label>
                        <input class="hb-input" data-subcfg-role="${esc(r.id)}" value="${esc(
                          curRoleDesc
                        )}" placeholder="${
                          zh ? '例如：核心鉴权网关与 OAuth 接口服务' : 'e.g. Core API gateway & auth service'
                        }" />
                      </div>
                      <div class="hb-field">
                        <label class="hb-label">${
                          zh
                            ? '默认发版工作流文件名（逗号分隔，终审时默认勾选）'
                            : 'Default Release Workflows (comma-separated)'
                        }</label>
                        <input class="hb-input mono" data-subcfg-wf="${esc(r.id)}" value="${esc(
                          curWfs
                        )}" placeholder="release.yml, deploy-prod.yml" />
                      </div>
                      <button type="button" class="hb-btn hb-btn-primary hb-btn-xs" style="align-self:flex-start;" data-save-subcfg="${esc(
                        r.id
                      )}">
                        ${ICONS.check} ${zh ? '保存子仓拓扑配置' : 'Save Sub-Repo Config'}
                      </button>
                    </div>
                  </details>
                `
              })()
            : ''
        }
      </div>
    `)
  }

  return parts.join('')
}

function renderMemoryAndStatsTab(s: HarborDashboardState, zh: boolean): string {
  return `
    <!-- BM25 Knowledge & Contract Search -->
    <div class="hb-card">
      <h3 class="hb-section-title">${ICONS.search} ${
        zh ? '历史 Issue 归因与跨仓契约检索 (BM25)' : 'Historical RAG & Contract Search'
      }</h3>
      <div class="hb-row-wrap" style="flex-wrap:nowrap;">
        <input class="hb-input" id="hb-rag-input" value="${esc(ui.ragQuery)}" placeholder="${
          zh ? '输入中英文关键词检索历史病灶与防坑规则…' : 'Search past issues, PR fixes & rules…'
        }" />
        <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="rag-search">${ICONS.search}</button>
      </div>
      ${ui.ragHits
        .map(
          (h) => `
        <div class="hb-track-box">
          <div class="hb-row-between">
            <strong style="font-size:11.5px;">${esc(h.title)}</strong>
            <span class="hb-pill blue mono">${h.score}</span>
          </div>
          <div class="hb-section-sub">${esc(h.resolutionSummary)}</div>
        </div>
      `
        )
        .join('')}
    </div>

    <!-- Self-Evolving Engineering Memory -->
    <div class="hb-card">
      <div class="hb-section-head">
        <h3 class="hb-section-title">${ICONS.book} ${
          zh ? '自进化工程记忆库' : 'Self-Evolving Memory'
        } (${s.lessons.length})</h3>
      </div>
      <p class="hb-section-sub">${
        zh
          ? '存储在主仓 .harbor/memory/lessons.jsonl，随 Git 共享并按子仓精准注入给编码与复核 Agent。'
          : 'Tracked in .harbor/memory/lessons.jsonl and injected into matching sub-repo tasks.'
      }</p>

      ${s.lessons
        .map(
          (l) => `
        <div class="hb-track-box">
          <div class="hb-row-between">
            <div class="hb-row-wrap" style="gap:4px;">
              <span class="hb-pill ${l.approved ? 'emerald' : 'amber'}">${
                l.approved ? (zh ? '已生效规则' : 'ACTIVE') : zh ? '待确认草稿' : 'DRAFT'
              }</span>
              ${formatLessonHitBadgeHtml(l, zh)}
            </div>
            <span class="hb-ws-path">${esc(l.subRepos.join(', '))}</span>
          </div>
          <div style="color:var(--hb-danger);font-size:11px;">✗ ${esc(l.antiPattern)}</div>
          <div style="color:var(--hb-emerald);font-size:11px;">✓ ${esc(l.correctRule)}</div>
          <div class="hb-row-wrap">
            ${
              !l.approved
                ? `<button class="hb-btn hb-btn-emerald hb-btn-xs" data-approve-lesson="${esc(l.id)}">${
                    zh ? '确认收录' : 'Approve'
                  }</button>`
                : ''
            }
            <button class="hb-btn hb-btn-danger hb-btn-xs" data-delete-lesson="${esc(l.id)}">${
              zh ? '移除' : 'Delete'
            }</button>
          </div>
        </div>
      `
        )
        .join('')}

      <details class="hb-disclosure">
        <summary><span>${ICONS.plus} ${zh ? '手动新增团队防坑记忆' : 'Add Engineering Guardrail Rule'}</span></summary>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <input class="hb-input mono" id="hb-les-repos" value="${esc(ui.newLessonRepos)}" placeholder="${
            zh ? '适用子仓 (如 shared-protocol, cloud-gateway 或 *)' : 'Sub-repos (e.g. cloud-gateway or *)'
          }" />
          <input class="hb-input" id="hb-les-anti" value="${esc(ui.newLessonAnti)}" placeholder="${
            zh ? '禁止的错误写法…' : 'Anti-pattern to avoid…'
          }" />
          <textarea class="hb-textarea" id="hb-les-rule" placeholder="${
            zh ? '必须遵守的正确规范…' : 'Mandatory engineering rule…'
          }">${esc(ui.newLessonRule)}</textarea>
          <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="add-lesson" style="align-self:flex-start;">
            ${zh ? '写入主仓记忆库' : 'Save Rule'}
          </button>
        </div>
      </details>
    </div>

    <!-- Heterogeneous Agent Throughput & Quality -->
    <div class="hb-card">
      <h3 class="hb-section-title">${ICONS.activity} ${
        zh ? '异构 Agent 一次通过率统计' : 'Agent Throughput & 1st-Pass Rate'
      }</h3>
      ${s.agentStats
        .map((st) => {
          const rate =
            st.totalDispatches > 0
              ? `${Math.round((st.firstPassApprovals / st.totalDispatches) * 100)}%`
              : '-'
          return `
            <div class="hb-row-between" style="padding:4px 0;border-bottom:1px solid var(--hb-border);">
              <span class="hb-pill mono">${esc(st.agent)}</span>
              <span class="hb-section-sub">${
                zh
                  ? `调度 ${st.totalDispatches} · 一次通过 ${rate} · 打回 ${st.totalRepairRounds} · 容灾 ${st.failoverTriggers}`
                  : `Runs ${st.totalDispatches} · 1st-Pass ${rate} · Repairs ${st.totalRepairRounds}`
              }</span>
            </div>
          `
        })
        .join('')}
    </div>

    <!-- Serverless Git Atomic Distributed Locks -->
    <div class="hb-card">
      <div class="hb-section-head">
        <h3 class="hb-section-title">${ICONS.lock} ${
          zh ? 'Git 原子分布式抢单锁' : 'Git-CAS Task Locks'
        } (${s.locks.length})</h3>
        <button class="hb-btn hb-btn-xs" data-action="reclaim-locks">${
          zh ? '回收过期锁' : 'Reclaim Stale'
        }</button>
      </div>
      <div class="hb-ws-path">refs/harbor/locks/* · ${esc(s.holderIdentity)}</div>
      ${
        s.locks.length > 0
          ? s.locks
              .map(
                (l) => `
              <div class="hb-row-between mono" style="font-size:10.5px;">
                <span>${esc(l.issueKey)}</span>
                <span class="hb-pill ${l.expired ? 'amber' : 'blue'}">${esc(l.holder)}</span>
              </div>`
              )
              .join('')
          : `<div class="hb-section-sub">${zh ? '当前无活跃抢单锁' : 'No active locks'}</div>`
      }
    </div>
  `
}

function renderAgentOptionsHtml(
  agents: readonly DiscoveredAgentInfo[],
  selectedId: string,
  zh: boolean
): string {
  const installed = agents.filter((a) => a.installed)
  const uninstalled = agents.filter((a) => !a.installed)
  const parts: string[] = []

  if (installed.length > 0) {
    parts.push(
      `<optgroup label="${zh ? '✓ 本机已安装可用' : '✓ Installed on This Mac'}">${installed
        .map(
          (a) =>
            `<option value="${esc(a.id)}" ${a.id === selectedId ? 'selected' : ''}>${esc(a.name)}</option>`
        )
        .join('')}</optgroup>`
    )
  }
  if (uninstalled.length > 0) {
    parts.push(
      `<optgroup label="${zh ? '未检测到本地 CLI' : 'Not Detected Locally'}">${uninstalled
        .map(
          (a) =>
            `<option value="${esc(a.id)}" ${a.id === selectedId ? 'selected' : ''}>${esc(
              a.name
            )} (${zh ? '未安装' : 'not installed'})</option>`
        )
        .join('')}</optgroup>`
    )
  }
  return parts.join('')
}

function getSlotState(
  s: HarborDashboardState,
  slot: string,
  zh: boolean
): { title: string; subtitle: string; agent: OrcaAgentKind; model: string; effort: string } {
  const rm = s.roleMapping
  if (slot === 'triage') {
    return {
      title: zh ? '只读初审槽位 (triage)' : 'Read-Only Triage (triage)',
      subtitle: zh ? '隔离评估外部 Issue 可行性与涉及子仓' : 'Evaluates incoming issues safely in read-only mode',
      agent: rm.triageAgent,
      model: rm.triageModel,
      effort: rm.triageEffort || 'medium'
    }
  }
  if (slot === 'coder') {
    return {
      title: zh ? '主力编码槽位 (coder)' : 'Primary Coder (coder)',
      subtitle: zh ? '在各目标子仓隔离 Worktree 中执行代码修改与自测' : 'Implements changes across isolated sub-repo worktrees',
      agent: rm.coderAgent,
      model: rm.coderModel,
      effort: rm.coderEffort || 'high'
    }
  }
  if (slot === 'reviewer') {
    return {
      title: zh ? '异构复核槽位 (reviewer)' : 'Cross-Reviewer (reviewer)',
      subtitle: zh ? '独立审查 PR Diff、测试结果并评估发版级别' : 'Audits PR diffs independently & recommends SemVer tag',
      agent: rm.reviewerAgent,
      model: rm.reviewerModel,
      effort: rm.reviewerEffort || 'high'
    }
  }
  const custom = rm.customSlots?.[slot]
  return {
    title: `${zh ? '自定义画布槽位' : 'Custom Pipeline Slot'} (${slot})`,
    subtitle: zh ? '来自 pipeline.harbor.yaml 自定义 Agent 节点' : 'Defined in pipeline.harbor.yaml node',
    agent: custom?.agent ?? rm.coderAgent,
    model: custom?.model ?? '',
    effort: custom?.effort ?? 'high'
  }
}

function renderSlotCardHtml(s: HarborDashboardState, slot: string, zh: boolean): string {
  const info = getSlotState(s, slot, zh)
  const agents = s.hostEnv.agents
  const agentMeta = agents.find((a) => a.id === info.agent)
  const agentShortName = (agentMeta?.name || info.agent).split(' ')[0]
  const probedModels = agentMeta?.models ?? []

  const modelChoices = getMergedModelChoices(probedModels, zh)
  const selectedChoice =
    modelChoices.find((m) => m.id === info.model) ??
    modelChoices.find((m) => m.isDefault) ??
    modelChoices[0]
  const effortChoices =
    selectedChoice && selectedChoice.efforts.length > 0
      ? selectedChoice.efforts
      : ['low', 'medium', 'high', 'xhigh', 'max']

  let modelDropdownHtml = ''
  if (modelChoices.length > 0) {
    modelDropdownHtml = `
      <select class="hb-select" data-slot-model-select="${esc(slot)}">
        <option value="" ${!info.model ? 'selected' : ''}>
          ${
            zh
              ? `跟随 ${agentShortName} 软件当前默认模型（推荐）`
              : `Follow ${agentShortName} client default model`
          }
        </option>
        ${modelChoices
          .map(
            (m) =>
              `<option value="${esc(m.id)}" ${info.model === m.id ? 'selected' : ''}>${esc(
                m.label
              )}</option>`
          )
          .join('')}
      </select>
    `
  } else {
    modelDropdownHtml = `
      <select class="hb-select" disabled>
        <option selected>${
          zh
            ? `直接使用 ${agentShortName} 软件内已选模型（该工具在自身界面切模型）`
            : `Uses model selected inside ${agentShortName} client`
        }</option>
      </select>
    `
  }

  return `
    <div class="hb-slot-card">
      <div class="hb-row-between">
        <strong style="font-size:12px;">${esc(info.title)}</strong>
        <span class="hb-pill ${agentMeta?.installed ? 'emerald' : 'amber'} mono">
          ${agentMeta?.installed ? (zh ? '本机已安装' : 'Installed') : zh ? '未安装' : 'Not Installed'}
        </span>
      </div>
      <div class="hb-section-sub" style="font-size:10.5px;">${esc(info.subtitle)}</div>

      <div class="hb-field">
        <label class="hb-label">${zh ? '1. 执行软件 (CLI)' : '1. Agent CLI Tool'}</label>
        <select class="hb-select" data-slot-agent="${esc(slot)}">
          ${renderAgentOptionsHtml(agents, info.agent, zh)}
        </select>
      </div>

      <div class="hb-field">
        <div class="hb-row-between">
          <label class="hb-label">${
            modelChoices.length > 0
              ? zh
                ? `2. 选用模型（已从本机软件读取 ${modelChoices.length} 个可用模型）`
                : `2. Model (${modelChoices.length} probed from installed CLI)`
              : zh
                ? '2. 选用模型'
                : '2. Model'
          }</label>
          ${
            agentMeta?.loginCommand && s.rootWorkspacePath
              ? `<button type="button" class="hb-btn hb-btn-xs" style="padding:1px 6px;font-size:10px;" data-login-cmd="${esc(
                  agentMeta.loginCommand
                )}">${zh ? '终端登录同步专属列表' : 'CLI Login'}</button>`
              : ''
          }
        </div>
        ${modelDropdownHtml}
        ${
          agentMeta?.modelProbeNote && agentMeta.loginCommand
            ? `<div class="hb-section-sub" style="font-size:10px;">${esc(agentMeta.modelProbeNote)}</div>`
            : ''
        }
      </div>

      <div class="hb-field">
        <label class="hb-label">${zh ? '3. 思考深度' : '3. Thinking Depth'}</label>
        <select class="hb-select" data-slot-effort="${esc(slot)}">
          ${effortChoices
            .map(
              (ef) =>
                `<option value="${esc(ef)}" ${info.effort === ef ? 'selected' : ''}>${esc(
                  formatEffortLabel(ef, zh)
                )}</option>`
            )
            .join('')}
        </select>
      </div>
    </div>
  `
}

function renderImPlatformFieldsHtml(s: HarborDashboardState, zh: boolean): string {
  const p = ui.imPlatform
  const status = s.imBridges.find((b) => b.platform === p)
  const savedSet = new Set(status?.savedFields ?? [])
  const savedHint = (fieldKey: string, normalPlaceholder: string) =>
    savedSet.has(fieldKey)
      ? zh
        ? `•••••••• (已保存在钥匙串，留空则保持不变)`
        : `•••••••• (Saved in keyring — leave blank to keep)`
      : normalPlaceholder

  if (p === 'feishu') {
    return `
      <div class="hb-field">
        <label class="hb-label">飞书 App ID ${savedSet.has('appId') ? '<span class="hb-pill emerald">已配置</span>' : ''}</label>
        <input class="hb-input mono" id="hb-feishu-appid" value="${esc(ui.feishuAppId)}" placeholder="${esc(
          savedHint('appId', 'cli_a6xxxxxxxxxxxx')
        )}" />
      </div>
      <div class="hb-field">
        <label class="hb-label">飞书 App Secret ${savedSet.has('appSecret') ? '<span class="hb-pill emerald">已配置</span>' : ''}</label>
        <input class="hb-input mono" type="password" id="hb-feishu-secret" value="${esc(ui.feishuAppSecret)}" placeholder="${esc(
          savedHint('appSecret', 'App Secret')
        )}" />
      </div>
      <div class="hb-field">
        <label class="hb-label">${zh ? '接收审批卡的群/会话 Chat ID' : 'Target Chat ID'} ${
          savedSet.has('chatId') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" id="hb-feishu-chat" value="${esc(ui.feishuChatId)}" placeholder="${esc(
          savedHint('chatId', 'oc_xxxxxxxxxxxxxx')
        )}" />
      </div>
      <div class="hb-section-sub" style="font-size:10.5px;">
        ${
          zh
            ? '指引：在飞书开放平台创建企业自建应用 → 开启机器人能力 → 在「事件与回调」中选择【使用长连接接收事件/卡片回调】，无需公网服务器即可在手机点击卡片放行。'
            : 'Guide: In Feishu Open Platform -> Events & Callbacks -> enable WebSocket Long-Connection mode (no public IP needed).'
        }
      </div>
    `
  }

  if (p === 'dingtalk') {
    return `
      <div class="hb-field">
        <label class="hb-label">${zh ? '钉钉群机器人 Webhook URL (用于推送卡片)' : 'Group Robot Webhook URL'} ${
          savedSet.has('webhookUrl') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" type="password" id="hb-ding-webhook" value="${esc(
          ui.dingtalkWebhookUrl
        )}" placeholder="${esc(
          savedHint('webhookUrl', 'https://oapi.dingtalk.com/robot/send?access_token=...')
        )}" />
      </div>
      <div class="hb-slot-grid">
        <div class="hb-field">
          <label class="hb-label">Stream Client ID (${zh ? '可选' : 'Optional'}) ${
            savedSet.has('clientId') ? '✓' : ''
          }</label>
          <input class="hb-input mono" id="hb-ding-id" value="${esc(ui.dingtalkClientId)}" placeholder="${esc(
            savedHint('clientId', 'dingxxxxxx')
          )}" />
        </div>
        <div class="hb-field">
          <label class="hb-label">Stream Secret (${zh ? '可选' : 'Optional'}) ${
            savedSet.has('clientSecret') ? '✓' : ''
          }</label>
          <input class="hb-input mono" type="password" id="hb-ding-secret" value="${esc(
            ui.dingtalkClientSecret
          )}" placeholder="${esc(savedHint('clientSecret', 'AppSecret'))}" />
        </div>
      </div>
      <div class="hb-section-sub" style="font-size:10.5px;">
        ${
          zh
            ? '指引：只填群 Webhook 即可向手机推送审批通知；填写钉钉开放平台应用的 Stream Client ID / Secret 可进一步接收互动卡片双向回调。'
            : 'Guide: Webhook delivers mobile notifications immediately; add Stream Client ID/Secret for interactive button callbacks.'
        }
      </div>
    `
  }

  if (p === 'telegram') {
    return `
      <div class="hb-field">
        <label class="hb-label">Telegram Bot Token (@BotFather) ${
          savedSet.has('botToken') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" type="password" id="hb-tg-token" value="${esc(
          ui.telegramBotToken
        )}" placeholder="${esc(savedHint('botToken', '123456789:ABCdefGHIjklMNO...'))}" />
      </div>
      <div class="hb-field">
        <label class="hb-label">Telegram Chat ID ${
          savedSet.has('chatId') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" id="hb-tg-chat" value="${esc(ui.telegramChatId)}" placeholder="${esc(
          savedHint('chatId', '例如 987654321 或 -100123456789')
        )}" />
      </div>
      <div class="hb-section-sub" style="font-size:10.5px;">
        ${
          zh
            ? '指引：无需任何公网回调配置！本机自动通过 getUpdates 长轮询连接，手机点击消息下方的 [Approve] / [Reject] 按钮即可毫秒级放行本地任务。'
            : 'Guide: Zero webhook setup needed! Uses outbound getUpdates long-polling with inline approval buttons.'
        }
      </div>
    `
  }

  if (p === 'slack') {
    return `
      <div class="hb-field">
        <label class="hb-label">App-Level Token (Socket Mode xapp-) ${
          savedSet.has('appToken') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" type="password" id="hb-slack-app" value="${esc(
          ui.slackAppToken
        )}" placeholder="${esc(savedHint('appToken', 'xapp-1-...'))}" />
      </div>
      <div class="hb-field">
        <label class="hb-label">Bot User OAuth Token (xoxb-) ${
          savedSet.has('botToken') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" type="password" id="hb-slack-bot" value="${esc(
          ui.slackBotToken
        )}" placeholder="${esc(savedHint('botToken', 'xoxb-...'))}" />
      </div>
      <div class="hb-field">
        <label class="hb-label">Channel ID ${
          savedSet.has('channelId') ? '<span class="hb-pill emerald">已配置</span>' : ''
        }</label>
        <input class="hb-input mono" id="hb-slack-chan" value="${esc(ui.slackChannelId)}" placeholder="${esc(
          savedHint('channelId', 'C0123456789')
        )}" />
      </div>
    `
  }

  // WeCom (企业微信) — only 1 clean field!
  return `
    <div class="hb-field">
      <label class="hb-label">${zh ? '企业微信群机器人 Webhook URL' : 'WeCom Group Robot Webhook URL'} ${
        savedSet.has('webhookUrl') ? '<span class="hb-pill emerald">已配置</span>' : ''
      }</label>
      <input class="hb-input mono" type="password" id="hb-wecom-url" value="${esc(
        ui.wecomWebhookUrl
      )}" placeholder="${esc(
        savedHint('webhookUrl', 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...')
      )}" />
    </div>
    <div class="hb-section-sub" style="font-size:10.5px;">
      ${
        zh
          ? '指引：在企业微信群设置中添加群机器人即可复制 Webhook URL，当流水线到达人工审批卡点时自动推送图文摘要卡片。'
          : 'Guide: Add a group robot in WeCom to obtain the Webhook URL for instant mobile gate notifications.'
      }
    </div>
  `
}

function renderSettingsTab(s: HarborDashboardState, zh: boolean): string {
  const rm = s.roleMapping
  const agents = s.hostEnv.agents
  const slots = s.pipelineSlots.length > 0 ? s.pipelineSlots : ['triage', 'coder', 'reviewer']
  const sameCoderAndReviewer =
    rm.coderAgent === rm.reviewerAgent && (rm.coderModel || '') === (rm.reviewerModel || '')

  const imMasterEnabled = s.imMasterEnabled
  const currentImStatus = s.imBridges.find((b) => b.platform === ui.imPlatform)
  const savedTokensSet = new Set(s.hostEnv.savedTrackerTokens)
  const currentSlotSaved = savedTokensSet.has(ui.trackerTokenSlot)

  const imChannelLabels: Record<ImPlatform, string> = {
    feishu: zh ? '飞书' : 'Feishu',
    dingtalk: zh ? '钉钉' : 'DingTalk',
    telegram: 'TG',
    slack: 'Slack',
    wecom: zh ? '企微' : 'WeCom'
  }

  const capPills = zh ? s.pipelineCapabilitiesZh : s.pipelineCapabilitiesEn

  return `
    <!-- Section 0: Intuitive Workflow Mode Switcher + Capability Summary + Full-Screen Designer Entry -->
    <div class="hb-card hb-card-highlight">
      <div class="hb-section-head">
        <h3 class="hb-section-title">${ICONS.layers} ${
          zh ? '工作流程模式与环节设置' : 'Workflow Mode & Stage Capabilities'
        }</h3>
        ${
          s.activePresetId === 'custom'
            ? `<span class="hb-pill amber">${zh ? '自定义流程' : 'Custom Flow'}</span>`
            : ''
        }
      </div>
      <p class="hb-section-sub">
        ${
          zh
            ? '点击下方任一预设可一键切换开发流程（自动写入主仓 .harbor/pipeline.harbor.yaml）；想细致开关每一步能力（如改打回轮次、挂载 SOP、防撞车锁、发版规则）可打开全屏流程设计器：'
            : 'Click a preset below to switch workflow modes in 1 click, or open the full-screen Workflow Designer to configure every stage capability:'
        }
      </p>

      <div class="hb-preset-list">
        ${WORKFLOW_PRESETS.map((pr) => {
          const isActive = s.activePresetId === pr.id
          return `
            <button type="button" class="hb-preset-card ${isActive ? 'active' : ''}" data-apply-preset="${pr.id}">
              <div class="hb-row-between" style="width:100%;">
                <strong style="font-size:12px;color:var(--hb-fg);">${esc(zh ? pr.titleZh : pr.titleEn)}</strong>
                ${
                  isActive
                    ? `<span class="hb-pill emerald">${zh ? '当前使用' : 'Active'}</span>`
                    : `<span class="hb-ws-path">${zh ? '点击切换' : 'Apply'}</span>`
                }
              </div>
              <div class="hb-preset-flow">${esc(zh ? pr.flowPreviewZh : pr.flowPreviewEn)}</div>
              <div class="hb-section-sub" style="font-size:10.5px;">${esc(
                zh ? pr.summaryZh : pr.summaryEn
              )}</div>
            </button>
          `
        }).join('')}
      </div>

      <div class="hb-pill-row">
        ${capPills.map((p) => `<span class="hb-pill blue">${esc(p)}</span>`).join('')}
      </div>

      <button class="hb-btn hb-btn-primary hb-btn-block" data-action="open-canvas">
        ${ICONS.layers} ${
          zh
            ? '打开 Harbor Flow 流程编排器（列表视图 / 画布视图）'
            : 'Open Harbor Flow Designer (List View / Graph View)'
        }
      </button>
      <div class="hb-row-wrap" style="margin-top:4px;">
        <button type="button" class="hb-btn hb-btn-xs" style="flex:1;" data-open-ws-file=".harbor/workspace.yaml">
          ${zh ? '查看 workspace.yaml ↗' : 'workspace.yaml ↗'}
        </button>
        <button type="button" class="hb-btn hb-btn-xs" style="flex:1;" data-open-ws-file=".harbor/sops/coding-standards.md">
          ${zh ? '编辑编码 SOP ↗' : 'Coding SOP ↗'}
        </button>
      </div>
    </div>

    <!-- Section 0.5: Direct Runtime, Git-Lock & Worktree Lifecycle Preferences -->
    ${(() => {
      const ep = s.enginePrefs ?? {
        pollIntervalSec: 120,
        autoClaimLock: true,
        lockLeaseMinutes: 120,
        maxReviewRounds: 2,
        worktreeRetentionHours: 24
      }
      return `
        <div class="hb-card">
          <h3 class="hb-section-title">${ICONS.activity} ${
            zh ? '运行策略、抢单锁与隔离工作区设置' : 'Polling, Locks & Worktree Lifecycle'
          }</h3>
          <p class="hb-section-sub">
            ${
              zh
                ? '无需翻找宿主深层设置，直接在此调整自动轮询频率、异构打回上限、分布式锁租约与本地 Worktree 磁盘自动回收：'
                : 'Control issue polling cadence, review loop caps, Git-CAS lock leases, and automatic worktree cleanup directly:'
            }
          </p>
          <div class="hb-slot-grid">
            <div class="hb-field">
              <label class="hb-label">${zh ? 'Issue 自动轮询周期' : 'Issue Poll Interval'}</label>
              <select class="hb-select" id="hb-pref-poll">
                ${[
                  { v: 0, l: zh ? '关闭定时 (仅手动点同步)' : 'Manual Only (0s)' },
                  { v: 60, l: zh ? '每 1 分钟 (60s)' : 'Every 1 min' },
                  { v: 120, l: zh ? '每 2 分钟 (120s · 默认)' : 'Every 2 min' },
                  { v: 300, l: zh ? '每 5 分钟 (300s)' : 'Every 5 min' },
                  { v: 900, l: zh ? '每 15 分钟 (900s)' : 'Every 15 min' }
                ]
                  .map(
                    (o) =>
                      `<option value="${o.v}" ${ep.pollIntervalSec === o.v ? 'selected' : ''}>${o.l}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="hb-field">
              <label class="hb-label">${zh ? '复核阻塞自动打回上限' : 'Max Auto Repair Loops'}</label>
              <select class="hb-select" id="hb-pref-rounds">
                ${[1, 2, 3, 4, 5]
                  .map(
                    (n) =>
                      `<option value="${n}" ${ep.maxReviewRounds === n ? 'selected' : ''}>${
                        zh ? `最多打回 ${n} 轮` : `Max ${n} round(s)`
                      }</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div class="hb-slot-grid">
            <div class="hb-field">
              <label class="hb-label">${zh ? '完结 Worktree 自动回收' : 'Worktree Cleanup TTL'}</label>
              <select class="hb-select" id="hb-pref-wt">
                ${[
                  { v: 0, l: zh ? '合入/关单后立即清理 (0h)' : 'Clean Immediately (0h)' },
                  { v: 6, l: zh ? '保留 6 小时后清理' : 'Retain 6 hours' },
                  { v: 24, l: zh ? '保留 24 小时后清理 (默认)' : 'Retain 24 hours' },
                  { v: 72, l: zh ? '保留 72 小时后清理' : 'Retain 72 hours' }
                ]
                  .map(
                    (o) =>
                      `<option value="${o.v}" ${
                        ep.worktreeRetentionHours === o.v ? 'selected' : ''
                      }>${o.l}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="hb-field">
              <label class="hb-label">${zh ? '分布式抢单锁租约时长' : 'Git Lock Lease TTL'}</label>
              <select class="hb-select" id="hb-pref-lease">
                ${[
                  { v: 60, l: zh ? '60 分钟过期可回收' : '60 minutes' },
                  { v: 120, l: zh ? '120 分钟过期 (默认)' : '120 minutes' },
                  { v: 240, l: zh ? '240 分钟过期' : '240 minutes' }
                ]
                  .map(
                    (o) =>
                      `<option value="${o.v}" ${ep.lockLeaseMinutes === o.v ? 'selected' : ''}>${o.l}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <label class="hb-row-between" style="font-size:11px;cursor:pointer;padding:5px 8px;border:1px solid var(--hb-border);border-radius:7px;">
            <span>${
              zh
                ? '启用无服务端 Git 原子分布式抢单锁 (refs/harbor/locks/*)'
                : 'Enable Serverless Git-CAS Distributed Task Locks'
            }</span>
            <input type="checkbox" id="hb-pref-lock" ${
              ep.autoClaimLock ? 'checked' : ''
            } style="accent-color:var(--hb-accent);" />
          </label>
        </div>
      `
    })()}

    <!-- Section 1: Dynamic Pipeline Role Slots -> Installed Agent & Probed Models -->
    <div class="hb-card">
      <div class="hb-section-head">
        <h3 class="hb-section-title">${ICONS.settings} ${
          zh ? '流水线角色槽位 & 模型绑定' : 'Pipeline Role Slots & Models'
        }</h3>
        <button class="hb-btn hb-btn-xs ${ui.busyAction === 'probe' ? 'hb-spinning' : ''}" data-action="probe-models">
          ${ICONS.refresh} ${zh ? '刷新本机模型' : 'Probe Models'}
        </button>
      </div>
      <p class="hb-section-sub">
        ${
          zh
            ? '下拉修改自动保存至你的个人本地环境（不污染主仓 Git）。已自动探测本机安装的 CLI 与可选模型，并同步流水线画布中的所有角色槽位：'
            : 'Changes auto-save locally per developer machine. Automatically synced with installed CLIs, probed models, and all pipeline slots:'
        }
      </p>

      ${
        sameCoderAndReviewer
          ? `<div class="hb-toast" style="background:var(--hb-amber-soft);border-color:var(--hb-amber-border);">
               <span>${
                 zh
                   ? '提示：当前「编码」与「复核」指向了同一工具与模型，建议为复核槽位选另一已安装工具以实现异构交叉制衡。'
                   : 'Tip: Coder and Reviewer share the same agent/model. Pick a distinct agent for stronger peer review.'
               }</span>
             </div>`
          : ''
      }

      ${slots.map((slot) => renderSlotCardHtml(s, slot, zh)).join('')}

      <div class="hb-field">
        <label class="hb-label">${
          zh ? '套餐限流自动容灾接力 (Quota Failover Agent)' : 'Quota Rate-Limit Failover Agent'
        }</label>
        <select class="hb-select" id="hb-role-fallback">
          <option value="none" ${rm.fallbackAgent === 'none' ? 'selected' : ''}>${
            zh ? '关闭自动切换 (遇到限流暂停等待)' : 'Disabled (Wait on rate limit)'
          }</option>
          ${renderAgentOptionsHtml(agents, rm.fallbackAgent, zh)}
        </select>
      </div>
    </div>

    <!-- Section 2: Per-Platform Dedicated Mobile IM Remote Approval Wizard -->
    <div class="hb-card">
      <div class="hb-section-head">
        <h3 class="hb-section-title">${ICONS.bell} ${
          zh ? '手机 IM 远程卡片审批（无公网长连接）' : 'Serverless Mobile IM Approval'
        }</h3>
        <label class="hb-row-wrap" style="font-size:11px;cursor:pointer;">
          <input type="checkbox" id="hb-im-enable" ${imMasterEnabled ? 'checked' : ''} style="accent-color:var(--hb-accent);" />
          <span>${zh ? '启用推送' : 'Enabled'}</span>
        </label>
      </div>

      <div class="hb-im-tabs" role="tablist">
        ${(['feishu', 'dingtalk', 'telegram', 'slack', 'wecom'] as const)
          .map((plat) => {
            const st = s.imBridges.find((b) => b.platform === plat)
            const dotCls = st?.connected ? 'on' : st?.configured ? 'cfg' : ''
            return `
              <button type="button" class="hb-im-tab ${ui.imPlatform === plat ? 'active' : ''}" data-im-tab="${plat}">
                <span class="hb-mini-dot ${dotCls}"></span>
                ${imChannelLabels[plat]}
              </button>
            `
          })
          .join('')}
      </div>

      ${renderImPlatformFieldsHtml(s, zh)}

      <div class="hb-row-wrap">
        <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="save-im">
          ${ICONS.check} ${zh ? `保存${imChannelLabels[ui.imPlatform]}配置` : `Save ${imChannelLabels[ui.imPlatform]}`}
        </button>
        <button class="hb-btn hb-btn-xs" data-action="test-im" ${
          !currentImStatus?.configured ? 'disabled' : ''
        }>
          ${ICONS.bell} ${zh ? '发送测试审批卡' : 'Send Test Card'}
        </button>
        ${
          currentImStatus?.configured
            ? `<button class="hb-btn hb-btn-danger hb-btn-xs" data-action="clear-im">${
                zh ? '清除此通道' : 'Clear'
              }</button>`
            : ''
        }
      </div>
    </div>

    <!-- Section 3: Code Host & Issue Tracker Auth (gh CLI Auto-Detected!) -->
    <div class="hb-card">
      <h3 class="hb-section-title">${ICONS.lock} ${
        zh ? '代码托管与 Issue 平台认证' : 'Git & Issue Tracker Authentication'
      }</h3>

      ${
        s.hostEnv.ghAuthenticated
          ? `<div class="hb-track-box" style="border-color:var(--hb-emerald-border);background:var(--hb-emerald-soft);">
               <div style="color:var(--hb-emerald);font-weight:650;font-size:11.5px;">
                 ${ICONS.check} ${
                   zh
                     ? `已检测到本机 GitHub CLI (gh) 登录态${
                         s.hostEnv.ghAccount ? ` (${esc(s.hostEnv.ghAccount)})` : ''
                       }`
                     : `GitHub CLI (gh) authenticated${
                         s.hostEnv.ghAccount ? ` as ${esc(s.hostEnv.ghAccount)}` : ''
                       }`
                 }
               </div>
               <div class="hb-section-sub" style="font-size:10.5px;">
                 ${
                   zh
                     ? 'GitHub 仓库拉取 Issue、创建/合入 PR 与发布 Tag 已直接复用本机登录态，无需在此重复填 Token。'
                     : 'GitHub issue polling, PR creation, merging, and tag releases work automatically via your local gh login.'
                 }
               </div>
             </div>`
          : `<p class="hb-section-sub">
               ${
                 zh
                   ? '公开 GitHub 仓库无需配置即可拉取 Issue；若需同步私有仓库 Issue 或自动提/合入 PR，请在下方存入令牌（或终端安装登录 gh CLI）。'
                   : 'Public GitHub repos poll zero-config; for private repos or automated PR creation/merging, save a PAT below (or login via gh CLI).'
               }
             </p>`
      }

      <details class="hb-disclosure" ${!s.hostEnv.ghAuthenticated ? 'open' : ''}>
        <summary>
          <span>${
            zh
              ? '配置 GitLab / Gitea / Jira / 禅道令牌（或覆盖 GitHub PAT）'
              : 'Configure GitLab / Gitea / Jira / ZenTao Token (or Custom PAT)'
          }</span>
        </summary>
        <div style="display:flex;flex-direction:column;gap:7px;">
          <div class="hb-row-between">
            <select class="hb-select" id="hb-tok-slot" style="flex:1;">
              <option value="tracker.github.token" ${ui.trackerTokenSlot === 'tracker.github.token' ? 'selected' : ''}>GitHub PAT ${savedTokensSet.has('tracker.github.token') ? '✓' : ''}</option>
              <option value="tracker.gitlab.token" ${ui.trackerTokenSlot === 'tracker.gitlab.token' ? 'selected' : ''}>GitLab Private Token ${savedTokensSet.has('tracker.gitlab.token') ? '✓' : ''}</option>
              <option value="tracker.gitea.token" ${ui.trackerTokenSlot === 'tracker.gitea.token' ? 'selected' : ''}>Gitea Access Token ${savedTokensSet.has('tracker.gitea.token') ? '✓' : ''}</option>
              <option value="tracker.jira.token" ${ui.trackerTokenSlot === 'tracker.jira.token' ? 'selected' : ''}>Jira (email:apiToken) ${savedTokensSet.has('tracker.jira.token') ? '✓' : ''}</option>
              <option value="tracker.zentao.token" ${ui.trackerTokenSlot === 'tracker.zentao.token' ? 'selected' : ''}>禅道 ZenTao Token ${savedTokensSet.has('tracker.zentao.token') ? '✓' : ''}</option>
            </select>
            ${
              currentSlotSaved
                ? `<span class="hb-pill emerald">${zh ? '已保存' : 'Saved'}</span>`
                : ''
            }
          </div>
          <div class="hb-row-wrap" style="flex-wrap:nowrap;">
            <input class="hb-input mono" type="password" id="hb-tok-val" value="${esc(
              ui.trackerTokenVal
            )}" placeholder="${
              currentSlotSaved
                ? zh
                  ? '•••••••• (输入新值覆盖)'
                  : '•••••••• (Enter new to overwrite)'
                : zh
                  ? '粘贴令牌加密存入系统钥匙串'
                  : 'Paste token into OS keyring'
            }" />
            <button class="hb-btn hb-btn-primary hb-btn-xs" data-action="save-token">${
              zh ? '保存' : 'Save'
            }</button>
            ${
              currentSlotSaved
                ? `<button class="hb-btn hb-btn-danger hb-btn-xs" data-action="clear-token">${
                    zh ? '清除' : 'Clear'
                  }</button>`
                : ''
            }
          </div>
        </div>
      </details>
    </div>
  `
}

function bindEvents(s: HarborDashboardState, zh: boolean): void {
  // Workspace Switcher
  const wsSel = document.getElementById('hb-ws-select') as HTMLSelectElement | null
  wsSel?.addEventListener('change', async () => {
    const next = await rpc('harbor.selectWorkspace', { rootPath: wsSel.value })
    applyServerState(next)
  })

  rootEl.querySelectorAll<HTMLElement>('[data-select-ws]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.selectWs
      if (!target) return
      const next = await rpc('harbor.selectWorkspace', { rootPath: target })
      applyServerState(next)
    })
  })

  // Onboarding live bindings
  const nameInp = document.getElementById('hb-onb-name') as HTMLInputElement | null
  nameInp?.addEventListener('input', () => {
    ui.projectName = nameInp.value
  })

  const provSel = document.getElementById('hb-onb-provider') as HTMLSelectElement | null
  provSel?.addEventListener('change', () => {
    ui.issueProvider = provSel.value as IssueProviderKind
    render()
  })

  const repoInp = document.getElementById('hb-onb-repo') as HTMLInputElement | null
  repoInp?.addEventListener('input', () => {
    ui.issueRepo = repoInp.value
  })

  const baseInp = document.getElementById('hb-onb-baseurl') as HTMLInputElement | null
  baseInp?.addEventListener('input', () => {
    ui.issueBaseUrl = baseInp.value
  })

  const extraInp = document.getElementById('hb-onb-extra') as HTMLInputElement | null
  extraInp?.addEventListener('input', () => {
    ui.extraSubRepoInput = extraInp.value
  })

  rootEl.querySelectorAll<HTMLElement>('[data-issue-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.issueMode
      ui.useSeparatePublicRepo = mode === 'public'
      if (!ui.useSeparatePublicRepo && s.discovery) {
        ui.issueProvider = s.discovery.suggestedIssueProvider
        ui.issueRepo = s.discovery.suggestedIssueRepo
      }
      render()
    })
  })

  rootEl.querySelectorAll<HTMLInputElement>('[data-subrepo-check]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.subrepoCheck!
      if (chk.checked) ui.checkedSubRepoIds.add(id)
      else ui.checkedSubRepoIds.delete(id)
      render()
    })
  })

  // Tabs
  rootEl.querySelectorAll<HTMLElement>('[data-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      ui.activeTab = tabBtn.dataset.tab as ConsoleTab
      render()
    })
  })

  // Generic data-action buttons
  rootEl.querySelectorAll<HTMLElement>('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.action
      if (act === 'dismiss-toast') {
        ui.toast = null
        render()
      } else if (act === 'refresh' || act === 'rescan') {
        ui.seededForRoot = null
        await fetchLatestState(undefined, true)
      } else if (act === 'sync-now') {
        ui.busyAction = 'sync'
        render()
        const next = await rpc('harbor.syncNow')
        ui.busyAction = null
        applyServerState(next)
      } else if (act === 'toggle-lang') {
        const nextLang = zh ? 'en' : 'zh-CN'
        const next = await rpc('harbor.setLanguage', { language: nextLang })
        applyServerState(next)
      } else if (act === 'toggle-all-subs' && s.discovery) {
        if (ui.checkedSubRepoIds.size === s.discovery.subRepoCandidates.length) {
          ui.checkedSubRepoIds.clear()
        } else {
          ui.checkedSubRepoIds = new Set(s.discovery.subRepoCandidates.map((c) => c.id))
        }
        render()
      } else if (act === 'scaffold-submit' && s.discovery) {
        ui.busyAction = 'scaffold'
        render()
        const selectedSubRepos: SubRepoConfig[] = s.discovery.subRepoCandidates
          .filter((c) => ui.checkedSubRepoIds.has(c.id))
          .map((c) => ({
            id: c.id,
            name: c.name,
            relativePath: c.relativePath,
            ...(c.roleDescription ? { roleDescription: c.roleDescription } : {}),
            provider: c.provider,
            remoteSlug: c.remoteSlug,
            cloneUrl: c.cloneUrl,
            ...(c.baseUrl ? { baseUrl: c.baseUrl } : {}),
            defaultBranch: c.defaultBranch || 'main',
            dependsOn: c.dependsOn ?? [],
            contractGlobs: ['openapi.yaml', 'openapi.json', '*.proto', 'src/shared/types.ts'],
            releaseWorkflows: []
          }))

        const next = await rpc('harbor.scaffoldHarbor', {
          projectName: ui.projectName.trim() || s.discovery.suggestedProjectName,
          issueProvider: ui.useSeparatePublicRepo ? ui.issueProvider : s.discovery.suggestedIssueProvider,
          issueRepo: ui.issueRepo.trim() || s.discovery.suggestedIssueRepo,
          ...(ui.issueBaseUrl.trim() ? { issueBaseUrl: ui.issueBaseUrl.trim() } : {}),
          isPublicIssueRepo: ui.useSeparatePublicRepo,
          selectedSubRepos,
          ...(ui.extraSubRepoInput.trim() ? { subReposCsv: ui.extraSubRepoInput.trim() } : {}),
          ...(s.discovery.sopFiles.length > 0 ? { linkedSopFiles: s.discovery.sopFiles } : {})
        })
        ui.busyAction = null
        ui.activeTab = 'workbench'
        ui.toast = zh
          ? `已初始化 .harbor/ 五步闭环工作台（已载入 ${next.repos.length} 个仓库）`
          : `Initialized .harbor/ 5-step workbench with ${next.repos.length} repositories`
        applyServerState(next)
      } else if (act === 'toggle-autopilot') {
        const next = await rpc('harbor.setAutoPilot', { enabled: !s.autoPilotEnabled })
        ui.toast = !s.autoPilotEnabled
          ? zh
            ? '已开启自动巡航：新拉取到的 Open Issue 将自动进入 AI 初审'
            : 'Auto-Pilot enabled'
          : zh
            ? '已切回手动选单模式：拉取待办列表后由你点选启动初审'
            : 'Switched to manual queue mode'
        applyServerState(next)
      } else if (act === 'toggle-edit-source') {
        ui.editingIssueSource = !ui.editingIssueSource
        if (ui.editingIssueSource && s.issueSource) {
          ui.editSourceProvider = s.issueSource.provider
          ui.editSourceRepo = s.issueSource.repoOrProject
          ui.editSourcePublic = s.issueSource.isPublicCollectionRepo
        }
        render()
      } else if (act === 'save-issue-source') {
        const prov =
          (document.getElementById('hb-edit-src-prov') as HTMLSelectElement | null)?.value ??
          ui.editSourceProvider
        const repo =
          (document.getElementById('hb-edit-src-repo') as HTMLInputElement | null)?.value ??
          ui.editSourceRepo
        const pub =
          (document.getElementById('hb-edit-src-pub') as HTMLInputElement | null)?.checked ??
          ui.editSourcePublic
        if (!repo.trim()) return
        ui.editingIssueSource = false
        ui.busyAction = 'sync'
        render()
        const next = await rpc('harbor.updateIssueSource', {
          provider: prov as IssueProviderKind,
          repoOrProject: repo.trim(),
          isPublicCollectionRepo: pub
        })
        ui.busyAction = null
        applyServerState(next)
      } else if (act === 'save-inline-gh-token') {
        const val =
          (document.getElementById('hb-inline-gh-token') as HTMLInputElement | null)?.value ??
          ui.inlineGithubToken
        if (!val.trim()) return
        ui.inlineGithubToken = ''
        ui.busyAction = 'sync'
        render()
        await rpc('harbor.saveConnectorConfig', {
          providerTokenKey: 'tracker.github.token',
          providerTokenValue: val.trim()
        })
        const next = await rpc('harbor.syncNow')
        ui.busyAction = null
        ui.toast = zh ? '已保存 GitHub 令牌并完成 Issues 同步' : 'Saved GitHub token and synced issues'
        applyServerState(next)
      } else if (act === 'toggle-new-task') {
        ui.showNewTaskForm = !ui.showNewTaskForm
        render()
      } else if (act === 'open-canvas') {
        const res = await rpc('harbor.openPipelineCanvas')
        if (!res.opened) {
          ui.toast = zh ? '无法自动打开画布，请检查 .harbor/pipeline.harbor.yaml' : 'Could not open pipeline.harbor.yaml'
          render()
        }
      } else if (act === 'init-subrepos') {
        ui.busyAction = 'sync'
        render()
        const next = await rpc('harbor.initSubRepos')
        ui.busyAction = null
        applyServerState(next)
      } else if (act === 'launch-quick') {
        const titleEl = document.getElementById('hb-quick-title') as HTMLInputElement | null
        const bodyEl = document.getElementById('hb-quick-body') as HTMLTextAreaElement | null
        const remoteEl = document.getElementById('hb-quick-remote') as HTMLInputElement | null
        const title = (titleEl?.value ?? ui.quickTitle).trim()
        if (!title) return
        const body = (bodyEl?.value ?? ui.quickBody).trim() || title
        const createOnRemote = remoteEl ? remoteEl.checked : false
        ui.quickTitle = ''
        ui.quickBody = ''
        ui.showNewTaskForm = false
        const next = await rpc('harbor.createManualRun', { title, body, createOnRemote })
        applyServerState(next)
      } else if (act === 'rag-search') {
        const inp = document.getElementById('hb-rag-input') as HTMLInputElement | null
        ui.ragQuery = inp?.value ?? ui.ragQuery
        const res = await rpc('harbor.searchKnowledge', { query: ui.ragQuery })
        ui.ragHits = res.hits
        render()
      } else if (act === 'add-lesson') {
        const reposVal = (document.getElementById('hb-les-repos') as HTMLInputElement | null)?.value ?? '*'
        const antiVal = (document.getElementById('hb-les-anti') as HTMLInputElement | null)?.value ?? ''
        const ruleVal = (document.getElementById('hb-les-rule') as HTMLTextAreaElement | null)?.value ?? ''
        if (!ruleVal.trim()) return
        ui.newLessonAnti = ''
        ui.newLessonRule = ''
        const next = await rpc('harbor.addManualLesson', {
          subReposCsv: reposVal,
          antiPattern: antiVal,
          correctRule: ruleVal
        })
        applyServerState(next)
      } else if (act === 'reclaim-locks') {
        const res = await rpc('harbor.reclaimExpiredLocks')
        ui.toast = zh ? `已回收 ${res.reclaimed} 个过期分布式锁` : `Reclaimed ${res.reclaimed} stale lock(s)`
        applyServerState(res.state)
      } else if (act === 'probe-models') {
        ui.busyAction = 'probe'
        render()
        const next = await rpc('harbor.probeAgentsAndModels')
        ui.busyAction = null
        ui.toast = zh
          ? `已完成探测：识别到 ${next.hostEnv.agents.filter((a) => a.installed).length} 个已安装 Agent`
          : `Probed ${next.hostEnv.agents.filter((a) => a.installed).length} installed Agent CLIs`
        applyServerState(next)
      } else if (act === 'save-im') {
        const p = ui.imPlatform
        const payload: import('../protocol').SaveConnectorInput = {
          imPlatform: p,
          enableIm: true
        }
        if (p === 'feishu') {
          payload.feishuAppId = (document.getElementById('hb-feishu-appid') as HTMLInputElement | null)?.value ?? ''
          payload.feishuAppSecret = (document.getElementById('hb-feishu-secret') as HTMLInputElement | null)?.value ?? ''
          payload.feishuChatId = (document.getElementById('hb-feishu-chat') as HTMLInputElement | null)?.value ?? ''
          ui.feishuAppId = ''
          ui.feishuAppSecret = ''
          ui.feishuChatId = ''
        } else if (p === 'dingtalk') {
          payload.dingtalkWebhookUrl = (document.getElementById('hb-ding-webhook') as HTMLInputElement | null)?.value ?? ''
          payload.dingtalkClientId = (document.getElementById('hb-ding-id') as HTMLInputElement | null)?.value ?? ''
          payload.dingtalkClientSecret = (document.getElementById('hb-ding-secret') as HTMLInputElement | null)?.value ?? ''
          ui.dingtalkWebhookUrl = ''
          ui.dingtalkClientId = ''
          ui.dingtalkClientSecret = ''
        } else if (p === 'telegram') {
          payload.telegramBotToken = (document.getElementById('hb-tg-token') as HTMLInputElement | null)?.value ?? ''
          payload.telegramChatId = (document.getElementById('hb-tg-chat') as HTMLInputElement | null)?.value ?? ''
          ui.telegramBotToken = ''
          ui.telegramChatId = ''
        } else if (p === 'slack') {
          payload.slackAppToken = (document.getElementById('hb-slack-app') as HTMLInputElement | null)?.value ?? ''
          payload.slackBotToken = (document.getElementById('hb-slack-bot') as HTMLInputElement | null)?.value ?? ''
          payload.slackChannelId = (document.getElementById('hb-slack-chan') as HTMLInputElement | null)?.value ?? ''
          ui.slackAppToken = ''
          ui.slackBotToken = ''
          ui.slackChannelId = ''
        } else if (p === 'wecom') {
          payload.wecomWebhookUrl = (document.getElementById('hb-wecom-url') as HTMLInputElement | null)?.value ?? ''
          ui.wecomWebhookUrl = ''
        }
        const next = await rpc('harbor.saveConnectorConfig', payload)
        ui.toast = zh ? '已加密保存通道配置并更新连接' : 'Saved IM channel credentials to OS keyring'
        applyServerState(next)
      } else if (act === 'clear-im') {
        const next = await rpc('harbor.saveConnectorConfig', {
          clearImPlatform: ui.imPlatform
        })
        ui.toast = zh ? '已清除该通道的已保存密钥' : 'Cleared channel credentials'
        applyServerState(next)
      } else if (act === 'test-im') {
        const res = await rpc('harbor.testImCard', { platform: ui.imPlatform })
        ui.toast = `${res.sent ? '✓' : '✗'} ${res.detail}`
        render()
      } else if (act === 'save-token') {
        const slot = (document.getElementById('hb-tok-slot') as HTMLSelectElement).value
        const val = (document.getElementById('hb-tok-val') as HTMLInputElement).value
        ui.trackerTokenSlot = slot
        ui.trackerTokenVal = ''
        const next = await rpc('harbor.saveConnectorConfig', {
          providerTokenKey: slot,
          providerTokenValue: val
        })
        ui.toast = zh ? '令牌已加密存入系统钥匙串' : 'Token saved to OS keyring'
        applyServerState(next)
      } else if (act === 'clear-token') {
        const slot = (document.getElementById('hb-tok-slot') as HTMLSelectElement).value
        const next = await rpc('harbor.saveConnectorConfig', {
          clearProviderTokenKey: slot
        })
        ui.toast = zh ? '已移除该平台令牌' : 'Removed saved token'
        applyServerState(next)
      }
    })
  })

  // Quick Task & Inline Token Draft Persistence across re-renders
  document.getElementById('hb-quick-title')?.addEventListener('input', (ev) => {
    ui.quickTitle = (ev.target as HTMLInputElement).value
  })
  document.getElementById('hb-quick-body')?.addEventListener('input', (ev) => {
    ui.quickBody = (ev.target as HTMLTextAreaElement).value
  })
  document.getElementById('hb-quick-remote')?.addEventListener('change', (ev) => {
    ui.createOnRemoteGithub = (ev.target as HTMLInputElement).checked
  })
  document.getElementById('hb-inline-gh-token')?.addEventListener('input', (ev) => {
    ui.inlineGithubToken = (ev.target as HTMLInputElement).value
  })

  // Step 1 Inbox Issue actions (Send to AI Triage / Dismiss)
  rootEl.querySelectorAll<HTMLElement>('[data-triage-issue]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const issueKey = btn.dataset.triageIssue!
      const next = await rpc('harbor.triageIssue', { issueKey })
      applyServerState(next)
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-dismiss-issue]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const issueKey = btn.dataset.dismissIssue!
      const next = await rpc('harbor.dismissIssue', { issueKey })
      applyServerState(next)
    })
  })

  // Step 3 Coding Terminal Focus & Manual Advance to PR/Review
  rootEl.querySelectorAll<HTMLElement>('[data-focus-run]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const runId = btn.dataset.focusRun!
      const res = await rpc('harbor.focusRunTerminal', { runId })
      if (!res.opened) {
        ui.toast = zh ? '已为主仓打开工作终端' : 'Opened workspace terminal'
        render()
      }
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-advance-coding]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const runId = btn.dataset.advanceCoding!
      const next = await rpc('harbor.completeCodingAndAdvance', { runId })
      applyServerState(next)
    })
  })

  // Step 2 Gate interactive controls (Sub-Repo chips, Agent selector, Guidance, Approve/Reject)
  rootEl.querySelectorAll<HTMLInputElement>('[data-gate-repo]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const [gateId, subId] = (chk.dataset.gateRepo ?? '').split('::')
      if (!gateId || !subId) return
      const gate = s.pendingGates.find((g) => g.gateId === gateId)
      const base =
        ui.gateSubRepos[gateId] ??
        (gate && gate.suggestedRepos.length > 0
          ? [...gate.suggestedRepos]
          : s.repos.filter((r) => r.role === 'subrepo').map((r) => r.id))
      const curSet = new Set(base)
      if (chk.checked) curSet.add(subId)
      else curSet.delete(subId)
      ui.gateSubRepos[gateId] = [...curSet]
      render()
    })
  })
  rootEl.querySelectorAll<HTMLSelectElement>('[data-gate-agent]').forEach((sel) => {
    sel.addEventListener('change', () => {
      ui.gateAgents[sel.dataset.gateAgent!] = sel.value as OrcaAgentKind
    })
  })
  rootEl.querySelectorAll<HTMLTextAreaElement>('[data-gate-comment]').forEach((ta) => {
    ta.addEventListener('input', () => {
      ui.gateComments[ta.dataset.gateComment!] = ta.value
    })
  })
  rootEl.querySelectorAll<HTMLTextAreaElement>('[data-gate-pubdraft]').forEach((ta) => {
    ta.addEventListener('input', () => {
      ui.gatePublicDrafts[ta.dataset.gatePubdraft!] = ta.value
    })
  })
  rootEl.querySelectorAll<HTMLInputElement>('[data-gate-postnow]').forEach((chk) => {
    chk.addEventListener('change', () => {
      ui.gatePostPublicNow[chk.dataset.gatePostnow!] = chk.checked
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-gate-resolve]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [gateId, decision] = (btn.dataset.gateResolve ?? '').split('::')
      if (!gateId || !decision) return
      const overrideSubs = ui.gateSubRepos[gateId]
      const pubDraft = ui.gatePublicDrafts[gateId]
      const postNow = ui.gatePostPublicNow[gateId]
      const next = await rpc('harbor.resolveGate', {
        gateId,
        decision: decision as 'approve' | 'reject' | 'request_info' | 'arbitrate_rework',
        ...(ui.gateComments[gateId] ? { comment: ui.gateComments[gateId] } : {}),
        ...(pubDraft !== undefined ? { publicReplyDraft: pubDraft } : {}),
        ...(postNow ? { postPublicReplyNow: true } : {}),
        ...(ui.gateAgents[gateId] ? { overrideAgent: ui.gateAgents[gateId] } : {}),
        ...(overrideSubs && overrideSubs.length > 0 ? { overrideSubRepos: overrideSubs } : {})
      })
      applyServerState(next)
    })
  })

  // Step 5 Final Merge: SemVer Tag preview, GitHub Actions selection & Atomic Group Merge
  rootEl.querySelectorAll<HTMLSelectElement>('[data-group-release]').forEach((sel) => {
    sel.addEventListener('change', () => {
      ui.groupReleases[sel.dataset.groupRelease!] = sel.value as ReleaseLevel
      render()
    })
  })
  rootEl.querySelectorAll<HTMLInputElement>('[data-group-wf]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const [groupId, wfFile] = (chk.dataset.groupWf ?? '').split('::')
      if (!groupId || !wfFile) return
      const grp = s.prGroups.find((g) => g.groupId === groupId)
      const curSet = new Set(ui.groupActions[groupId] ?? grp?.selectedActions ?? [])
      if (chk.checked) curSet.add(wfFile)
      else curSet.delete(wfFile)
      ui.groupActions[groupId] = [...curSet]
      render()
    })
  })
  rootEl.querySelectorAll<HTMLInputElement>('[data-group-custom-wf]').forEach((inp) => {
    inp.addEventListener('input', () => {
      ui.groupCustomAction[inp.dataset.groupCustomWf!] = inp.value
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-atomic-merge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const groupId = btn.dataset.atomicMerge!
      const grp = s.prGroups.find((g) => g.groupId === groupId)
      if (!grp) return
      const customWf = (ui.groupCustomAction[groupId] ?? '').trim()
      const triggerActions = [
        ...(ui.groupActions[groupId] ?? grp.selectedActions),
        ...(customWf ? [customWf] : [])
      ]
      const res = await rpc('harbor.mergePrGroup', {
        groupId,
        strategy: 'squash',
        releaseLevel: ui.groupReleases[groupId] ?? grp.selectedReleaseLevel,
        triggerActions,
        closePublicIssue: grp.postSanitizedPublicReply
      })
      if (!res.ok && res.error) ui.toast = res.error
      else if (res.ok) {
        ui.toast = zh
          ? `已按依赖拓扑合入 main (${res.mergedRepos.join(' → ')})`
          : `Merged into main (${res.mergedRepos.join(' -> ')})`
      }
      applyServerState(res.state)
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-single-merge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [groupId, subRepoId] = (btn.dataset.singleMerge ?? '').split('::')
      if (!groupId || !subRepoId) return
      const res = await rpc('harbor.mergeSinglePr', {
        groupId,
        subRepoId,
        strategy: 'squash'
      })
      if (!res.ok && res.error) ui.toast = res.error
      applyServerState(res.state)
    })
  })

  rootEl.querySelectorAll<HTMLElement>('[data-orca-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.dataset.orcaUrl
      if (url) void rpc('harbor.openInOrcaBrowser', { url })
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-ext-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.dataset.extUrl
      if (url) void orca.shell?.openExternal(url)
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-open-term]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const localPath = btn.dataset.openTerm
      if (localPath) void rpc('harbor.openWorkspaceTerminal', { localPath })
    })
  })

  rootEl.querySelectorAll<HTMLElement>('[data-open-ws-file]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rel = btn.dataset.openWsFile
      if (!rel) return
      const res = await rpc('harbor.openWorkspaceFile', { relativePath: rel })
      if (!res.opened) {
        ui.toast = zh ? `未找到文件 ${rel}` : `File not found: ${rel}`
        render()
      }
    })
  })

  // Sub-Repo topology (`dependsOn`) & release workflow inline editor bindings
  rootEl.querySelectorAll<HTMLInputElement>('[data-subcfg-dep]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const [repoId, depId] = (chk.dataset.subcfgDep ?? '').split('::')
      if (!repoId || !depId) return
      const repoRow = s.repos.find((r) => r.id === repoId)
      const curSet = new Set(ui.subRepoDepsDraft[repoId] ?? repoRow?.dependsOn ?? [])
      if (chk.checked) curSet.add(depId)
      else curSet.delete(depId)
      ui.subRepoDepsDraft[repoId] = [...curSet]
      render()
    })
  })
  rootEl.querySelectorAll<HTMLInputElement>('[data-subcfg-wf]').forEach((inp) => {
    inp.addEventListener('input', () => {
      ui.subRepoWfDraft[inp.dataset.subcfgWf!] = inp.value
    })
  })
  rootEl.querySelectorAll<HTMLInputElement>('[data-subcfg-role]').forEach((inp) => {
    inp.addEventListener('input', () => {
      ui.subRepoRoleDraft[inp.dataset.subcfgRole!] = inp.value
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-save-subcfg]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const subRepoId = btn.dataset.saveSubcfg!
      const repoRow = s.repos.find((r) => r.id === subRepoId)
      if (!repoRow) return
      const dependsOn = ui.subRepoDepsDraft[subRepoId] ?? repoRow.dependsOn ?? []
      const rawWf = ui.subRepoWfDraft[subRepoId] ?? (repoRow.releaseWorkflows ?? []).join(', ')
      const releaseWorkflows = rawWf
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean)
      const roleDescription =
        ui.subRepoRoleDraft[subRepoId] !== undefined
          ? ui.subRepoRoleDraft[subRepoId]
          : repoRow.roleDescription
      const next = await rpc('harbor.updateSubRepoConfig', {
        subRepoId,
        dependsOn,
        releaseWorkflows,
        roleDescription
      })
      ui.toast = zh
        ? `已保存子仓 ${repoRow.name} 的合入依赖与发版配置`
        : `Saved topology & workflow config for ${repoRow.name}`
      applyServerState(next)
    })
  })

  // Direct Runtime & Worktree Lifecycle Preferences auto-save bindings
  document.getElementById('hb-pref-poll')?.addEventListener('change', async (ev) => {
    const next = await rpc('harbor.updateEnginePrefs', {
      pollIntervalSec: Number((ev.target as HTMLSelectElement).value)
    })
    applyServerState(next)
  })
  document.getElementById('hb-pref-rounds')?.addEventListener('change', async (ev) => {
    const next = await rpc('harbor.updateEnginePrefs', {
      maxReviewRounds: Number((ev.target as HTMLSelectElement).value)
    })
    applyServerState(next)
  })
  document.getElementById('hb-pref-wt')?.addEventListener('change', async (ev) => {
    const next = await rpc('harbor.updateEnginePrefs', {
      worktreeRetentionHours: Number((ev.target as HTMLSelectElement).value)
    })
    applyServerState(next)
  })
  document.getElementById('hb-pref-lease')?.addEventListener('change', async (ev) => {
    const next = await rpc('harbor.updateEnginePrefs', {
      lockLeaseMinutes: Number((ev.target as HTMLSelectElement).value)
    })
    applyServerState(next)
  })
  document.getElementById('hb-pref-lock')?.addEventListener('change', async (ev) => {
    const next = await rpc('harbor.updateEnginePrefs', {
      autoClaimLock: (ev.target as HTMLInputElement).checked
    })
    applyServerState(next)
  })

  rootEl.querySelectorAll<HTMLElement>('[data-login-cmd]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cmd = btn.dataset.loginCmd
      if (!cmd || !s.rootWorkspacePath) return
      await rpc('harbor.openWorkspaceTerminal', { localPath: s.rootWorkspacePath, command: cmd })
      ui.toast = zh
        ? `已在终端启动 "${cmd}"，登录完成后点右上角「刷新本机模型」即可同步`
        : `Launched "${cmd}" in terminal. Click Probe Models after signing in.`
      render()
    })
  })

  // Memory approve / delete
  rootEl.querySelectorAll<HTMLElement>('[data-approve-lesson]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = await rpc('harbor.approveLesson', {
        lessonId: btn.dataset.approveLesson!
      })
      applyServerState(next)
    })
  })
  rootEl.querySelectorAll<HTMLElement>('[data-delete-lesson]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = await rpc('harbor.deleteLesson', {
        lessonId: btn.dataset.deleteLesson!
      })
      applyServerState(next)
    })
  })

  // Auto-saving Role Slot -> Agent / Model / Effort controls & IM tab switchers
  const saveSlotField = async (
    slot: string,
    patch: { agent?: OrcaAgentKind; model?: string; effort?: string }
  ) => {
    const cur = getSlotState(s, slot, zh)
    const nextAgent = patch.agent ?? cur.agent
    const nextModel = patch.model !== undefined ? patch.model : cur.model
    const nextEffort = patch.effort ?? cur.effort

    if (slot === 'triage') {
      const next = await rpc('harbor.updateRoleMapping', {
        triageAgent: nextAgent,
        triageModel: nextModel,
        triageEffort: nextEffort
      })
      applyServerState(next)
    } else if (slot === 'coder') {
      const next = await rpc('harbor.updateRoleMapping', {
        coderAgent: nextAgent,
        coderModel: nextModel,
        coderEffort: nextEffort
      })
      applyServerState(next)
    } else if (slot === 'reviewer') {
      const next = await rpc('harbor.updateRoleMapping', {
        reviewerAgent: nextAgent,
        reviewerModel: nextModel,
        reviewerEffort: nextEffort
      })
      applyServerState(next)
    } else {
      const next = await rpc('harbor.updateRoleMapping', {
        customSlots: {
          [slot]: { agent: nextAgent, model: nextModel, effort: nextEffort }
        }
      })
      applyServerState(next)
    }
  }

  rootEl.querySelectorAll<HTMLSelectElement>('[data-slot-agent]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const slot = sel.dataset.slotAgent!
      ui.customModelModeSlots.delete(slot)
      void saveSlotField(slot, { agent: sel.value as OrcaAgentKind, model: '' })
    })
  })

  rootEl.querySelectorAll<HTMLSelectElement>('[data-slot-effort]').forEach((sel) => {
    sel.addEventListener('change', () => {
      void saveSlotField(sel.dataset.slotEffort!, { effort: sel.value })
    })
  })

  rootEl.querySelectorAll<HTMLElement>('[data-apply-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const presetId = btn.dataset.applyPreset as WorkflowPresetId
      if (!presetId) return
      const next = await rpc('harbor.applyPipelinePreset', { presetId })
      const title = WORKFLOW_PRESETS.find((p) => p.id === presetId)
      ui.toast = zh
        ? `已切换工作流程为「${title?.titleZh || presetId}」`
        : `Switched workflow to "${title?.titleEn || presetId}"`
      applyServerState(next)
    })
  })

  rootEl.querySelectorAll<HTMLSelectElement>('[data-slot-model-select]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const slot = sel.dataset.slotModelSelect!
      if (sel.value === '__custom__') {
        ui.customModelModeSlots.add(slot)
        render()
        return
      }
      ui.customModelModeSlots.delete(slot)
      void saveSlotField(slot, { model: sel.value })
    })
  })

  rootEl.querySelectorAll<HTMLInputElement>('[data-slot-model-input]').forEach((inp) => {
    inp.addEventListener('change', () => {
      void saveSlotField(inp.dataset.slotModelInput!, { model: inp.value.trim() })
    })
  })

  rootEl.querySelectorAll<HTMLElement>('[data-slot-exit-custom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slot = btn.dataset.slotExitCustom!
      ui.customModelModeSlots.delete(slot)
      void saveSlotField(slot, { model: '' })
    })
  })

  document.getElementById('hb-role-fallback')?.addEventListener('change', async (ev) => {
    const val = (ev.target as HTMLSelectElement).value as OrcaAgentKind | 'none'
    const next = await rpc('harbor.updateRoleMapping', { fallbackAgent: val })
    applyServerState(next)
  })

  document.getElementById('hb-im-enable')?.addEventListener('change', async (ev) => {
    const checked = (ev.target as HTMLInputElement).checked
    const next = await rpc('harbor.saveConnectorConfig', { enableIm: checked })
    applyServerState(next)
  })

  rootEl.querySelectorAll<HTMLElement>('[data-im-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      ui.imPlatform = tab.dataset.imTab as ImPlatform
      render()
    })
  })

  document.getElementById('hb-tok-slot')?.addEventListener('change', (ev) => {
    ui.trackerTokenSlot = (ev.target as HTMLSelectElement).value
    render()
  })
  document.getElementById('hb-tok-val')?.addEventListener('input', (ev) => {
    ui.trackerTokenVal = (ev.target as HTMLInputElement).value
  })

  // Keep unsaved IM field edits intact across background polling re-renders
  const bindDraftInput = (
    id: string,
    assign: (val: string) => void
  ) => {
    const el = document.getElementById(id) as HTMLInputElement | null
    el?.addEventListener('input', () => assign(el.value))
  }
  bindDraftInput('hb-feishu-appid', (v) => (ui.feishuAppId = v))
  bindDraftInput('hb-feishu-secret', (v) => (ui.feishuAppSecret = v))
  bindDraftInput('hb-feishu-chat', (v) => (ui.feishuChatId = v))
  bindDraftInput('hb-ding-webhook', (v) => (ui.dingtalkWebhookUrl = v))
  bindDraftInput('hb-ding-id', (v) => (ui.dingtalkClientId = v))
  bindDraftInput('hb-ding-secret', (v) => (ui.dingtalkClientSecret = v))
  bindDraftInput('hb-tg-token', (v) => (ui.telegramBotToken = v))
  bindDraftInput('hb-tg-chat', (v) => (ui.telegramChatId = v))
  bindDraftInput('hb-slack-app', (v) => (ui.slackAppToken = v))
  bindDraftInput('hb-slack-bot', (v) => (ui.slackBotToken = v))
  bindDraftInput('hb-slack-chan', (v) => (ui.slackChannelId = v))
  bindDraftInput('hb-wecom-url', (v) => (ui.wecomWebhookUrl = v))
}

// Live subscriptions to Worker pushes, Orca Workspace Focus Switches, and Theme Switches!
orca.plugin.on('harbor.stateChanged', (next) => {
  applyServerState(next, true)
})

orca.plugin.on('harbor.switchTab', ({ tab, imPlatform }) => {
  ui.activeTab =
    tab === 'overview'
      ? 'workbench'
      : tab === 'memory'
        ? 'repos'
        : (tab as ConsoleTab)
  if (imPlatform) ui.imPlatform = imPlatform
  render()
})

orca.on('workspace.changed', (payload) => {
  void fetchLatestState(payload.context?.workspaceId, true)
})

orca.on('theme', () => {
  render()
})

render()
void fetchLatestState(undefined, true)
