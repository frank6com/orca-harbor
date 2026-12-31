import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { parseYamlOrJson } from '../src/shared/yaml-lite'
import * as workerModule from '../src/worker'
import {
  compressUnifiedDiffForReview,
  detectPolyglotTestCommand,
  extractJsonObject
} from '../src/worker/cli-runner'
import {
  buildFeishuAckFrame,
  buildFeishuPongFrame,
  decodeFeishuFrame,
  decodeFeishuPayloadText,
  encodeFeishuFrame,
  getFeishuHeader
} from '../src/worker/feishu-frame'
import { HarborGuardrails } from '../src/worker/guardrails'
import { computeLessonContentId, HarborKnowledgeEngine } from '../src/worker/knowledge'
import {
  computeOverlappingConflictsFromFileMap,
  provisionWorktreeEnvFiles
} from '../src/worker/worktree-manager'

test('v0.7.0: per-workspace bucketed runtime storage isolates runs across multiple orchestration repos', async () => {
  const dirA = mkdtempSync(path.join(os.tmpdir(), 'harbor-ws-a-'))
  const dirB = mkdtempSync(path.join(os.tmpdir(), 'harbor-ws-b-'))
  const host = mockHost({
    settings: { pollIntervalSec: 0, language: 'zh-CN' },
    results: {
      'workspace.readContext': null,
      'workspace.list': {
        workspaces: [
          { id: 'wsA', kind: 'folder', name: 'ProjectA', path: dirA, branch: 'main', hostId: 'local' },
          { id: 'wsB', kind: 'folder', name: 'ProjectB', path: dirB, branch: 'main', hostId: 'local' }
        ],
        truncated: false
      },
      'project.list': {
        projects: [
          { id: 'p1', name: 'ProjectA', kind: 'folder', hostId: 'local', path: dirA },
          { id: 'p2', name: 'ProjectB', kind: 'folder', hostId: 'local', path: dirB }
        ],
        truncated: false
      }
    }
  })

  const worker = await mountWorker(workerModule, { host })
  try {
    await worker.request('harbor.selectWorkspace', { rootPath: dirA })
    await worker.request('harbor.scaffoldHarbor', {
      projectName: 'ProjectA',
      issueProvider: 'github',
      issueRepo: 'org/repo-a',
      isPublicIssueRepo: false,
      subReposCsv: 'svc-a=org/svc-a'
    })
    const stateA = await worker.request('harbor.createManualRun', {
      title: 'Project A exclusive task',
      body: 'Update svc-a endpoint across backend'
    })
    assert.equal(stateA.runs.length, 1)
    assert.equal(stateA.runs[0].issueTitle, 'Project A exclusive task')

    // Switch to Project B: must start with 0 runs and 0 pending gates!
    const stateB = await worker.request('harbor.selectWorkspace', { rootPath: dirB })
    assert.equal(stateB.runs.length, 0)
    assert.equal(stateB.pendingGates.length, 0)

    // Switch back to Project A: Project A's run & gate are intact!
    const backToA = await worker.request('harbor.selectWorkspace', { rootPath: dirA })
    assert.equal(backToA.runs.length, 1)
    assert.equal(backToA.runs[0].issueTitle, 'Project A exclusive task')
  } finally {
    await worker.deactivate()
    rmSync(dirA, { recursive: true, force: true })
    rmSync(dirB, { recursive: true, force: true })
  }
})

test('v0.7.0: token-aware diff compressor strips lockfiles and polyglot detector identifies native runners', () => {
  const sampleDiff = [
    'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml',
    '--- a/pnpm-lock.yaml',
    '+++ b/pnpm-lock.yaml',
    '+lockfileVersion: 9.0',
    'diff --git a/src/auth.ts b/src/auth.ts',
    '--- a/src/auth.ts',
    '+++ b/src/auth.ts',
    '@@ -1,2 +1,3 @@',
    '+export const verifyJwt = () => true;'
  ].join('\n')

  const pruned = compressUnifiedDiffForReview(sampleDiff)
  assert.deepEqual(pruned.includedFiles, ['src/auth.ts'])
  assert.deepEqual(pruned.skippedFiles, ['pnpm-lock.yaml'])
  assert.ok(pruned.compressed.includes('verifyJwt'))
  assert.ok(!pruned.compressed.includes('lockfileVersion'))

  const parsedJson = extractJsonObject<{ verdict: string }>(
    'Analysis complete:\n```json\n{"verdict":"proceed"}\n```'
  )
  assert.equal(parsedJson?.verdict, 'proceed')

  const tmpRust = mkdtempSync(path.join(os.tmpdir(), 'harbor-poly-'))
  try {
    writeFileSync(path.join(tmpRust, 'Cargo.toml'), '[package]\nname = "demo"\n', 'utf8')
    const cmd = detectPolyglotTestCommand(tmpRust)
    assert.equal(cmd?.label, 'cargo test')
  } finally {
    rmSync(tmpRust, { recursive: true, force: true })
  }
})

test('v0.8.0: Conflict Guard detects overlapping cross-run file edits and beads memory deduplicates hits', () => {
  const fileOwners = new Map([
    [
      'shared-protocol',
      {
        subRepoName: 'shared-protocol',
        fileToIssues: new Map([
          ['proto/ws_frame.proto', new Set(['#142', '#145'])],
          ['proto/only_one.proto', new Set(['#142'])]
        ])
      }
    ]
  ])
  const conflicts = computeOverlappingConflictsFromFileMap(fileOwners)
  assert.equal(conflicts.length, 1)
  assert.deepEqual(conflicts[0].files, ['proto/ws_frame.proto'])
  assert.deepEqual(conflicts[0].issueKeys, ['#142', '#145'])

  const baseDir = mkdtempSync(path.join(os.tmpdir(), 'harbor-env-base-'))
  const wtDir = mkdtempSync(path.join(os.tmpdir(), 'harbor-env-wt-'))
  const memRoot = mkdtempSync(path.join(os.tmpdir(), 'harbor-beads-mem-'))
  try {
    writeFileSync(path.join(baseDir, '.env.local'), 'API_PORT=9000\n', 'utf8')
    const copied = provisionWorktreeEnvFiles(baseDir, wtDir)
    assert.deepEqual(copied, ['.env.local'])
    assert.equal(readFileSync(path.join(wtDir, '.env.local'), 'utf8'), 'API_PORT=9000\n')

    const engine = new HarborKnowledgeEngine()
    const id1 = computeLessonContentId(
      ['cloud-gateway'],
      'Mutating existing Protobuf field tags',
      'Always allocate a new tag number and mark old tags reserved'
    )
    engine.appendLesson(memRoot, {
      id: id1,
      createdAt: 1000,
      subRepos: ['cloud-gateway'],
      pathPatterns: [],
      antiPattern: 'Mutating existing Protobuf field tags',
      correctRule: 'Always allocate a new tag number and mark old tags reserved',
      sourceIssueKey: '#101',
      approved: true
    })
    // Re-appending a near-identical lesson increments hitCount instead of creating a 2nd entry!
    const afterDup = engine.appendLesson(memRoot, {
      id: 'lesson_random_2',
      createdAt: 2000,
      subRepos: ['cloud-gateway'],
      pathPatterns: [],
      antiPattern: 'Mutating existing Protobuf field tags',
      correctRule: '[cross_review] Always allocate a new tag number and mark old tags reserved',
      sourceIssueKey: '#102',
      approved: true
    })
    assert.equal(afterDup.length, 1)
    assert.equal(afterDup[0].hitCount, 2)
  } finally {
    rmSync(baseDir, { recursive: true, force: true })
    rmSync(wtDir, { recursive: true, force: true })
    rmSync(memRoot, { recursive: true, force: true })
  }
})

test('v0.9.0: Feishu binary pbbp2.Frame codec round-trips card action frames and builds <3s ACK & Pong frames', () => {
  const payloadBytes = new TextEncoder().encode(
    JSON.stringify({ action: { value: { action: 'harbor:approve:gate_142:codex' } } })
  )
  const rawBytes = encodeFeishuFrame({
    seqId: 9876543210123n,
    logId: 123456789n,
    service: 42,
    method: 1,
    headers: [
      { key: 'type', value: 'card' },
      { key: 'message_id', value: 'om_abc123' }
    ],
    payloadType: 'application/json',
    payload: payloadBytes
  })

  const decoded = decodeFeishuFrame(rawBytes)
  assert.ok(decoded)
  assert.equal(decoded.seqId, 9876543210123n)
  assert.equal(decoded.method, 1)
  assert.equal(getFeishuHeader(decoded, 'type'), 'card')
  assert.ok(decodeFeishuPayloadText(decoded).includes('harbor:approve:gate_142:codex'))

  const ackBytes = buildFeishuAckFrame(decoded, '已派发 Codex')
  const ackDecoded = decodeFeishuFrame(ackBytes)
  assert.ok(ackDecoded)
  assert.equal(ackDecoded.seqId, 9876543210123n)
  assert.ok(decodeFeishuPayloadText(ackDecoded).includes('"code":200'))

  const pingBytes = encodeFeishuFrame({
    seqId: 77n,
    logId: 1n,
    service: 42,
    method: 0,
    headers: [{ key: 'type', value: 'ping' }]
  })
  const pongDecoded = decodeFeishuFrame(buildFeishuPongFrame(decodeFeishuFrame(pingBytes)!))
  assert.equal(getFeishuHeader(pongDecoded!, 'type'), 'pong')
})

test('v0.9.0: yaml-lite parses multi-line | and >- block scalars and guardrails enforce worktree path sandboxes', () => {
  const yamlWithBlocks = `
version: 1
name: Multi-Line Prompt Flow
description: >-
  First folded line
  second folded line

  Second paragraph
prompt: |-
  1. Keep backward compatibility
  2. Run cargo test
`
  const parsed = parseYamlOrJson<{ description: string; prompt: string }>(yamlWithBlocks)
  assert.equal(
    parsed.description,
    'First folded line second folded line\n\nSecond paragraph'
  )
  assert.equal(parsed.prompt, '1. Keep backward compatibility\n2. Run cargo test')

  const guard = new HarborGuardrails()
  guard.registerTerminal('term_code_1', 'managed_coding', [
    '/workspace/repo/.harbor/worktrees/issue-142/cloud-gateway'
  ])

  // Writing inside isolated worktree -> ALLOWED
  assert.equal(
    guard.inspectToolCall({
      workspaceId: null,
      terminalId: 'term_code_1',
      tool: 'write_file',
      input: { Path: '/workspace/repo/.harbor/worktrees/issue-142/cloud-gateway/src/index.ts' }
    }),
    undefined
  )

  // Writing outside isolated worktree (into root main checkout!) -> DENIED
  const outsideWrite = guard.inspectToolCall({
    workspaceId: null,
    terminalId: 'term_code_1',
    tool: 'edit_file',
    input: { Path: '/workspace/repo/services/cloud-gateway/src/index.ts' }
  })
  assert.ok(outsideWrite?.deny.includes('Worktree Sandbox'))

  // Subshell `bash -c "git push origin HEAD:main"` bypass attempt -> DENIED
  const subshellPush = guard.inspectToolCall({
    workspaceId: null,
    terminalId: 'term_code_1',
    tool: 'run_command',
    input: { command: 'bash -c "echo ok && git push origin HEAD:main"' }
  })
  assert.ok(subshellPush?.deny.includes('Human Final Gate'))
})

test('v0.11.0: runtime enginePrefs sync maxReviewRounds into pipeline YAML, sub-repo topology edits persist cleanly, and openWorkspaceFile blocks path traversal', async () => {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'harbor-v011-'))
  const host = mockHost({
    settings: { pollIntervalSec: 120, language: 'zh-CN' },
    results: {
      'workspace.readContext': null,
      'workspace.list': {
        workspaces: [
          { id: 'ws1', kind: 'folder', name: 'Suite', path: rootDir, branch: 'main', hostId: 'local' }
        ],
        truncated: false
      },
      'project.list': {
        projects: [{ id: 'p1', name: 'Suite', kind: 'folder', hostId: 'local', path: rootDir }],
        truncated: false
      },
      'editor.open': { opened: true }
    }
  })

  const worker = await mountWorker(workerModule, { host })
  try {
    await worker.request('harbor.selectWorkspace', { rootPath: rootDir })
    await worker.request('harbor.scaffoldHarbor', {
      projectName: 'AcmeSuite',
      issueProvider: 'github',
      issueRepo: 'acme-org/feedback',
      isPublicIssueRepo: true,
      subReposCsv: 'shared-proto=acme-org/shared-proto,cloud-gw=acme-org/cloud-gw'
    })

    // 1. Update enginePrefs -> syncs maxReviewRounds into pipeline.harbor.yaml
    const afterPrefs = await worker.request('harbor.updateEnginePrefs', {
      pollIntervalSec: 300,
      maxReviewRounds: 4,
      worktreeRetentionHours: 6
    })
    assert.equal(afterPrefs.enginePrefs?.pollIntervalSec, 300)
    assert.equal(afterPrefs.enginePrefs?.maxReviewRounds, 4)
    assert.equal(afterPrefs.enginePrefs?.worktreeRetentionHours, 6)
    const savedYaml = readFileSync(path.join(rootDir, '.harbor', 'pipeline.harbor.yaml'), 'utf8')
    assert.ok(savedYaml.includes('maxLoopCount: 4'))

    // 2. Update sub-repo dependsOn & releaseWorkflows (must strip self-cycle!)
    const afterSubCfg = await worker.request('harbor.updateSubRepoConfig', {
      subRepoId: 'cloud-gw',
      dependsOn: ['shared-proto', 'cloud-gw'],
      releaseWorkflows: ['deploy-prod.yml'],
      roleDescription: 'Core API Gateway'
    })
    const gwRow = afterSubCfg.repos.find((r) => r.id === 'cloud-gw')
    assert.deepEqual(gwRow?.dependsOn, ['shared-proto'])
    assert.deepEqual(gwRow?.releaseWorkflows, ['deploy-prod.yml'])
    assert.equal(gwRow?.roleDescription, 'Core API Gateway')

    // 3. openWorkspaceFile allows workspace-relative file and rejects ../ traversal
    const okOpen = await worker.request('harbor.openWorkspaceFile', {
      relativePath: '.harbor/roles/coder.md'
    })
    assert.equal(okOpen.opened, true)
    const blockedTraversal = await worker.request('harbor.openWorkspaceFile', {
      relativePath: '../../etc/passwd'
    })
    assert.equal(blockedTraversal.opened, false)
    assert.equal(blockedTraversal.path, null)

    // 4. Editor metadata includes live filePreviews
    const meta = await worker.request('harbor.getEditorMetadata')
    assert.ok(meta.filePreviews?.['.harbor/roles/coder.md']?.length)
  } finally {
    await worker.deactivate()
    rmSync(rootDir, { recursive: true, force: true })
  }
})
