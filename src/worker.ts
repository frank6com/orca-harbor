// Harbor Trusted Worker Entry Point (`export default function activate(orca)`).
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { HarborOrchestrationEngine } from './worker/engine'

let activeEngine: HarborOrchestrationEngine | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const engine = new HarborOrchestrationEngine(orca)
  activeEngine = engine

  // Kick off async state hydration without blocking synchronous hook/handler registration
  const ready = engine.initialize().catch((err) => {
    orca.log(`Harbor worker init warning: ${String(err)}`)
  })

  // 1. Synchronous Fail-Closed Security Guardrails Hooks
  orca.hooks.on('agent.tool.before', (event) => engine.guardrails.inspectToolCall(event))
  orca.hooks.on('terminal.send', (event) => engine.guardrails.inspectTerminalSend(event))
  orca.hooks.on('agent.launch.before', (event, next) => {
    if (!event.workspaceId) return
    return next({
      ...event,
      env: {
        ...event.env,
        HARBOR_ORCHESTRATED: '1'
      }
    })
  })

  // 2. Orca Workspace & Agent Lifecycle Event Subscriptions
  orca.events.on('workspace.changed', async (payload) => {
    await ready
    await engine.refreshActiveRootWorkspace(payload.context?.workspaceId, true)
    await engine.broadcastState()
  })

  orca.events.on('workspace.created', async () => {
    await ready
    await engine.broadcastState()
  })

  orca.events.on('workspace.removed', async (payload) => {
    engine.guardrails.unregisterWorkspace(payload.workspaceId)
    await ready
    await engine.broadcastState()
  })

  orca.events.on('agent.status.changed', async (payload) => {
    await ready
    await engine.onAgentStatusChanged(payload)
  })

  // React dynamically to Settings edits in Orca's Settings UI
  orca.settings.onDidChange(async ({ key }) => {
    await ready
    const all = await orca.settings.get()
    await engine.syncSettingsIntoProfile(all)
    if (key === 'pollIntervalSec') {
      engine.configurePollTimer(Number(all.pollIntervalSec ?? 120))
    }
    if (key === 'enableImBridge') {
      await engine.imBridge.startConfiguredBridges(Boolean(all.enableImBridge))
    }
    await engine.broadcastState()
  })

  // 3. Command Palette Commands
  orca.commands.register('harbor.initWorkspace', async () => {
    await ready
    await engine.initAndCloneSubRepos()
    return 'Harbor: Multi-repo workspace initialized and synced.'
  })

  orca.commands.register('harbor.syncNow', async () => {
    await ready
    const state = await engine.pollAndSyncNow()
    return `Harbor synced: ${state.funnel.awaitingHumanGate} pending gates, ${state.funnel.readyToMergeGroups} PR groups.`
  })

  orca.commands.register('harbor.openPipelineCanvas', async () => {
    await ready
    const res = await engine.openPipelineCanvas()
    return res.opened
      ? `Opened ${res.path}`
      : 'Initialize .harbor workspace first to open pipeline.harbor.yaml.'
  })

  orca.commands.register('harbor.reclaimExpiredLocks', async () => {
    await ready
    const reclaimed = await engine.locks.reclaimExpiredLocks(
      (await engine.buildDashboardState()).rootWorkspacePath
    )
    await engine.broadcastState()
    return `Harbor reclaimed ${reclaimed} expired Git task lock(s).`
  })

  // 4. Typed Sidebar Panel RPC Handlers
  orca.panels.handle('harbor.getState', async (input) => {
    await ready
    if (input?.forceRedetect) {
      await engine.refreshActiveRootWorkspace(input.workspaceId, true)
    }
    return engine.buildDashboardState(input?.workspaceId)
  })

  orca.panels.handle('harbor.getEditorMetadata', async () => {
    await ready
    return engine.getEditorMetadata()
  })

  orca.panels.handle('harbor.probeAgentsAndModels', async () => {
    await ready
    return engine.probeHostAndAlignDefaults(true)
  })

  orca.panels.handle('harbor.selectWorkspace', async ({ rootPath }) => {
    await ready
    return engine.selectWorkspaceManually(rootPath)
  })

  orca.panels.handle('harbor.rescanDiscovery', async () => {
    await ready
    return engine.broadcastState()
  })

  orca.panels.handle('harbor.scaffoldHarbor', async (input) => {
    await ready
    return engine.scaffoldInCurrentWorkspace(input)
  })

  orca.panels.handle('harbor.initSubRepos', async () => {
    await ready
    return engine.initAndCloneSubRepos()
  })

  orca.panels.handle('harbor.syncNow', async () => {
    await ready
    return engine.pollAndSyncNow()
  })

  orca.panels.handle('harbor.openPipelineCanvas', async () => {
    await ready
    return engine.openPipelineCanvas()
  })

  orca.panels.handle('harbor.openWorkspaceFile', async ({ relativePath }) => {
    await ready
    return engine.openWorkspaceFile(relativePath)
  })

  orca.panels.handle('harbor.updateEnginePrefs', async (patch) => {
    await ready
    return engine.updateEnginePrefs(patch)
  })

  orca.panels.handle('harbor.updateSubRepoConfig', async (input) => {
    await ready
    return engine.updateSubRepoConfig(input)
  })

  orca.panels.handle('harbor.applyPipelinePreset', async ({ presetId }) => {
    await ready
    return engine.applyPipelinePreset(presetId)
  })

  orca.panels.handle('harbor.openInOrcaBrowser', async ({ url }) => {
    await ready
    return engine.openInOrcaBrowser(url)
  })

  orca.panels.handle('harbor.openWorkspaceTerminal', async ({ localPath, command }) => {
    await ready
    return engine.openWorkspaceTerminal(localPath, command)
  })

  orca.panels.handle('harbor.resolveGate', async (input) => {
    await ready
    return engine.resolveHumanGate(input)
  })

  orca.panels.handle('harbor.mergePrGroup', async (input) => {
    await ready
    return engine.mergeLinkedPrGroup(input)
  })

  orca.panels.handle('harbor.mergeSinglePr', async (input) => {
    await ready
    return engine.mergeSingleSubRepoPr(input)
  })

  orca.panels.handle('harbor.createManualRun', async ({ title, body, targetSubRepos, createOnRemote }) => {
    await ready
    return engine.createManualDryRun(title, body, targetSubRepos, createOnRemote)
  })

  orca.panels.handle('harbor.triageIssue', async ({ issueKey }) => {
    await ready
    return engine.triageInboxIssue(issueKey)
  })

  orca.panels.handle('harbor.dismissIssue', async ({ issueKey }) => {
    await ready
    return engine.dismissInboxIssue(issueKey)
  })

  orca.panels.handle('harbor.setAutoPilot', async ({ enabled }) => {
    await ready
    return engine.setAutoPilot(enabled)
  })

  orca.panels.handle('harbor.updateIssueSource', async (input) => {
    await ready
    return engine.updateIssueSourceConfig(input)
  })

  orca.panels.handle('harbor.focusRunTerminal', async ({ runId, subRepoId }) => {
    await ready
    return engine.focusRunTerminal(runId, subRepoId)
  })

  orca.panels.handle('harbor.completeCodingAndAdvance', async ({ runId }) => {
    await ready
    return engine.completeCodingAndAdvance(runId)
  })

  orca.panels.handle('harbor.approveLesson', async ({ lessonId }) => {
    await ready
    const state = await engine.buildDashboardState()
    if (state.rootWorkspacePath) {
      engine.knowledge.approveLesson(state.rootWorkspacePath, lessonId)
    }
    return engine.broadcastState()
  })

  orca.panels.handle('harbor.deleteLesson', async ({ lessonId }) => {
    await ready
    const state = await engine.buildDashboardState()
    if (state.rootWorkspacePath) {
      engine.knowledge.deleteLesson(state.rootWorkspacePath, lessonId)
    }
    return engine.broadcastState()
  })

  orca.panels.handle('harbor.addManualLesson', async ({ subReposCsv, antiPattern, correctRule }) => {
    await ready
    const state = await engine.buildDashboardState()
    if (state.rootWorkspacePath) {
      const subRepos = subReposCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      engine.knowledge.appendLesson(state.rootWorkspacePath, {
        id: `lesson_${Date.now()}`,
        createdAt: Date.now(),
        subRepos: subRepos.length > 0 ? subRepos : ['*'],
        pathPatterns: [],
        antiPattern: antiPattern.trim(),
        correctRule: correctRule.trim(),
        sourceIssueKey: 'manual',
        approved: true
      })
    }
    return engine.broadcastState()
  })

  orca.panels.handle('harbor.searchKnowledge', async ({ query }) => {
    await ready
    const state = await engine.buildDashboardState()
    return engine.knowledge.searchHistoricalKnowledge(state.rootWorkspacePath, query, 6)
  })

  orca.panels.handle('harbor.reclaimExpiredLocks', async () => {
    await ready
    const state = await engine.buildDashboardState()
    const reclaimed = await engine.locks.reclaimExpiredLocks(state.rootWorkspacePath)
    return { reclaimed, state: await engine.broadcastState() }
  })

  orca.panels.handle('harbor.updateRoleMapping', async (patch) => {
    await ready
    return engine.updateRoleMapping(patch)
  })

  orca.panels.handle('harbor.saveConnectorConfig', async (input) => {
    await ready
    return engine.saveConnectorSecrets(input)
  })

  orca.panels.handle('harbor.testImCard', async ({ platform }) => {
    await ready
    return engine.imBridge.sendTestCard(platform)
  })

  orca.panels.handle('harbor.setLanguage', async ({ language }) => {
    await ready
    await orca.settings.set('language', language)
    return engine.broadcastState()
  })

  orca.panels.handle('harbor.setPanelTab', async (payload) => {
    await ready
    orca.panels.post('harbor.switchTab', payload)
    return { ok: true }
  })
}

export function deactivate(): void {
  activeEngine?.dispose()
  activeEngine = null
}
