// Official `orca/testing` Worker Integration & Security Guardrail Hook Tests.
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as workerModule from './worker'
import { detectQuotaOrRateLimit, HarborGuardrails } from './worker/guardrails'

test('worker scaffolds .harbor, drives end-to-end DAG run, merges PR group, and enforces guardrails', async () => {
  const tmpWorkspace = mkdtempSync(path.join(os.tmpdir(), 'harbor-worker-e2e-'))
  try {
    const host = mockHost({
      settings: { pollIntervalSec: 0, language: 'zh-CN' },
      results: {
        'workspace.readContext': null,
        'workspace.list': {
          workspaces: [
            {
              id: 'ws_home',
              kind: 'folder',
              name: '~',
              path: os.homedir(),
              branch: null,
              hostId: 'local'
            },
            {
              id: 'ws_root',
              kind: 'folder',
              name: 'OrchestratorRoot',
              path: tmpWorkspace,
              branch: null,
              hostId: 'local'
            }
          ],
          truncated: false
        },
        'project.list': {
          projects: [
            {
              id: 'proj_home',
              name: '~',
              kind: 'folder',
              hostId: 'local',
              path: os.homedir()
            },
            {
              id: 'proj_root',
              name: 'OrchestratorRoot',
              kind: 'folder',
              hostId: 'local',
              path: tmpWorkspace
            }
          ],
          truncated: false
        }
      }
    })

    const worker = await mountWorker(workerModule, { host })

    // 0. Verify uninitialized workspace skips OS home (~) and auto-discovers the real project folder!
    const initialState = await worker.request('harbor.getState', { forceRedetect: true })
    assert.equal(initialState.initialized, false)
    assert.equal(initialState.rootWorkspacePath, tmpWorkspace)
    assert.ok(initialState.discovery)
    assert.equal(initialState.discovery?.isHomeDir, false)

    // 1. Scaffold `.harbor/` in temporary root orchestration directory
    const afterScaffold = await worker.request('harbor.scaffoldHarbor', {
      projectName: 'AcmePlatform',
      issueProvider: 'github',
      issueRepo: 'frank6com/acme-public-issues',
      isPublicIssueRepo: true,
      subReposCsv: 'cloud-backend=frank6com/cloud-backend, client-app=frank6com/client-app'
    })
    assert.equal(afterScaffold.initialized, true)
    assert.equal(afterScaffold.repos.length, 4) // root + public issue tracker + 2 sub-repos

    // 2. Launch a requirement through Triage -> Triage Human Gate
    const afterCreateRun = await worker.request('harbor.createManualRun', {
      title: 'Add batch token refresh API to cloud-backend and update client-app UI',
      body: 'Ensure upstream cloud-backend endpoint lands before client-app SDK update.'
    })
    assert.equal(afterCreateRun.pendingGates.length, 1)
    const triageGate = afterCreateRun.pendingGates[0]
    assert.equal(triageGate.gateType, 'triage_approval')
    assert.deepEqual(triageGate.suggestedRepos, ['cloud-backend', 'client-app'])

    // 3. Admin approves Triage Gate with an architectural rule -> distills draft memory lesson & advances to Final Merge Gate
    const afterPlanApprove = await worker.request('harbor.resolveGate', {
      gateId: triageGate.gateId,
      decision: 'approve',
      overrideAgent: 'codex',
      comment: 'All refresh endpoints must enforce strict rotation timestamps and idempotency keys.'
    })
    assert.equal(afterPlanApprove.lessons.length, 1)
    assert.equal(afterPlanApprove.prGroups.length, 1)
    assert.deepEqual(afterPlanApprove.prGroups[0].mergeOrder, ['cloud-backend', 'client-app'])

    // 4. Execute Topological One-Click Atomic Group Merge
    const mergeRes = await worker.request('harbor.mergePrGroup', {
      groupId: afterPlanApprove.prGroups[0].groupId,
      strategy: 'squash',
      releaseLevel: 'minor',
      triggerActions: [],
      closePublicIssue: true
    })
    assert.equal(mergeRes.ok, true)
    assert.deepEqual(mergeRes.mergedRepos, ['cloud-backend', 'client-app'])
    assert.equal(mergeRes.state.funnel.completedCount, 1)

    // 5. Verify Editor Metadata, Custom Role Slot Mapping & Per-Platform IM Secrets Lifecycle
    const editorMeta = await worker.request('harbor.getEditorMetadata')
    assert.ok(Array.isArray(editorMeta.agents))
    assert.ok(editorMeta.roleSlots.some((s) => s.slot === 'coder'))
    assert.equal(editorMeta.subRepos.length, 2)

    const updatedMappingState = await worker.request('harbor.updateRoleMapping', {
      coderAgent: 'codex',
      coderModel: 'gpt-6-luna',
      coderEffort: 'xhigh',
      customSlots: {
        security_auditor: { agent: 'antigravity', model: '', effort: 'high' }
      }
    })
    assert.equal(updatedMappingState.roleMapping.coderModel, 'gpt-6-luna')
    assert.equal(updatedMappingState.roleMapping.coderEffort, 'xhigh')
    assert.equal(updatedMappingState.roleMapping.customSlots?.security_auditor?.agent, 'antigravity')

    const afterFeishuSave = await worker.request('harbor.saveConnectorConfig', {
      imPlatform: 'feishu',
      imChannelEnabled: true,
      feishuAppId: 'cli_a1b2c3d4',
      feishuAppSecret: 'sec_99887766',
      feishuChatId: 'oc_testchat'
    })
    const feishuStatus = afterFeishuSave.imBridges.find((s) => s.platform === 'feishu')
    assert.equal(feishuStatus?.configured, true)
    assert.equal(feishuStatus?.enabled, true)

    const afterFeishuClear = await worker.request('harbor.saveConnectorConfig', {
      clearImPlatform: 'feishu'
    })
    const feishuCleared = afterFeishuClear.imBridges.find((s) => s.platform === 'feishu')
    assert.equal(feishuCleared?.configured, false)
    assert.equal(feishuCleared?.enabled, false)

    const afterAutoPilot = await worker.request('harbor.setAutoPilot', { enabled: false })
    assert.equal(afterAutoPilot.autoPilotEnabled, false)
    assert.equal(afterAutoPilot.issueSource?.repoOrProject, 'frank6com/acme-public-issues')

    const afterFastPreset = await worker.request('harbor.applyPipelinePreset', {
      presetId: 'fast_single_gate'
    })
    assert.equal(afterFastPreset.activePresetId, 'fast_single_gate')
    const afterDualPreset = await worker.request('harbor.applyPipelinePreset', {
      presetId: 'dual_gate'
    })
    assert.equal(afterDualPreset.activePresetId, 'dual_gate')

    // 6. Verify Security Guardrails fail-closed against file writes in triage & direct merges in coding!
    const guards = new HarborGuardrails()
    guards.registerWorkspace('ws_triage', 'readonly_triage')
    guards.registerWorkspace('ws_coding', 'managed_coding')

    assert.ok(
      guards.inspectToolCall({
        workspaceId: 'ws_triage',
        tool: 'Write',
        input: { path: 'secret.ts' }
      })?.deny
    )
    assert.ok(
      guards.inspectToolCall({
        workspaceId: 'ws_coding',
        tool: 'Bash',
        input: { command: 'gh pr merge 42 --squash' }
      })?.deny
    )
    assert.ok(
      guards.inspectToolCall({
        workspaceId: 'ws_coding',
        tool: 'Bash',
        input: { command: 'git push origin main' }
      })?.deny
    )
    assert.equal(detectQuotaOrRateLimit('Error 429 Too Many Requests: usage limit reached'), true)

    const hookContinue = await worker.hooks.fire('agent.tool.before', {
      agent: 'codex',
      workspaceId: 'ws_untracked',
      tool: 'Bash',
      input: { command: 'echo safe' }
    })
    assert.equal(hookContinue.kind, 'continue')

    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    rmSync(tmpWorkspace, { recursive: true, force: true })
  }
})
