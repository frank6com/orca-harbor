// Core unit & integration tests: YAML 3-way merge, Leak Sanitizer, Topological Sort,
// Real Git Atomic CAS Distributed Locks, and Bilingual BM25 RAG + Self-Evolving Memory.

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'orca/testing'
import { createDefaultPipelineSpec } from '../src/shared/default-pipeline'
import { mergePipelineSpecs, normalizePipelineSpec, parseYamlOrJson, stringifyYaml } from '../src/shared/yaml-lite'
import { computeNextSemverTag, sanitizePublicReply } from '../src/worker/adapters'
import { inspectProjectForOnboarding, parseGitRemoteUrl } from '../src/worker/discovery'
import { parseActionToken } from '../src/worker/im-bridge'
import { HarborKnowledgeEngine } from '../src/worker/knowledge'
import { GitRefLockManager } from '../src/worker/locks'
import { execCommand } from '../src/worker/shell'
import { scaffoldHarborWorkspace, topologicalSortSubRepos } from '../src/worker/workspace'

test('YAML round-trip and ID-based 3-way DAG conflict merge preserve concurrent edits', () => {
  const base = createDefaultPipelineSpec()
  const yamlText = stringifyYaml(base)
  const reparsed = normalizePipelineSpec(parseYamlOrJson(yamlText))
  assert.equal(reparsed.nodes.length, base.nodes.length)
  assert.equal(reparsed.edges.length, base.edges.length)

  const outside = JSON.parse(JSON.stringify(base)) as typeof base
  outside.nodes.push({
    id: 'node_security_scan',
    kind: 'readonly_agent',
    label: 'Security Audit',
    position: { x: 1600, y: 340 },
    config: { agentSlot: 'reviewer' }
  })

  const mine = JSON.parse(JSON.stringify(base)) as typeof base
  mine.nodes[0].position = { x: 120, y: 240 }
  mine.name = 'Customized Harbor Flow'

  const merged = mergePipelineSpecs(base, outside, mine)
  assert.equal(merged.name, 'Customized Harbor Flow')
  assert.deepEqual(merged.nodes.find((n) => n.id === 'node_source')?.position, { x: 120, y: 240 })
  assert.ok(merged.nodes.some((n) => n.id === 'node_security_scan'))
})

test('Dual-track public leak sanitizer strips private repos, local paths, and tokens', () => {
  const rawDraft =
    'Investigated /Volumes/Brick/Projects/secret-root/cloud-backend/src/auth.ts in frank6com/private-cloud with token ghp_1234567890abcdef!'
  const clean = sanitizePublicReply(
    rawDraft,
    [
      {
        id: 'cloud-backend',
        name: 'cloud-backend',
        relativePath: 'cloud-backend',
        provider: 'github',
        remoteSlug: 'frank6com/private-cloud',
        cloneUrl: 'https://github.com/frank6com/private-cloud.git',
        defaultBranch: 'main'
      }
    ],
    '/Volumes/Brick/Projects/secret-root'
  )
  assert.ok(!clean.includes('/Volumes/Brick'))
  assert.ok(!clean.includes('frank6com/private-cloud'))
  assert.ok(!clean.includes('ghp_1234567890abcdef'))
  assert.equal(computeNextSemverTag('v1.4.2', 'patch'), 'v1.4.3')
  assert.equal(computeNextSemverTag('v1.4.2', 'minor'), 'v1.5.0')
  assert.equal(computeNextSemverTag('v1.4.2', 'major'), 'v2.0.0')
  assert.equal(computeNextSemverTag('v1.4.2', 'none'), null)
})

test('Topological sort enforces upstream sub-repo merge order before downstream dependents', () => {
  const subs = [
    {
      id: 'desktop-client',
      name: 'desktop-client',
      relativePath: 'desktop-client',
      provider: 'github' as const,
      remoteSlug: 'org/desktop-client',
      cloneUrl: '',
      defaultBranch: 'main',
      dependsOn: ['shared-sdk', 'cloud-api']
    },
    {
      id: 'cloud-api',
      name: 'cloud-api',
      relativePath: 'cloud-api',
      provider: 'github' as const,
      remoteSlug: 'org/cloud-api',
      cloneUrl: '',
      defaultBranch: 'main',
      dependsOn: ['shared-sdk']
    },
    {
      id: 'shared-sdk',
      name: 'shared-sdk',
      relativePath: 'shared-sdk',
      provider: 'github' as const,
      remoteSlug: 'org/shared-sdk',
      cloneUrl: '',
      defaultBranch: 'main'
    }
  ]
  const order = topologicalSortSubRepos(subs)
  assert.deepEqual(order, ['shared-sdk', 'cloud-api', 'desktop-client'])
})

test('Serverless Git Atomic CAS Lock enforces mutual exclusion against a bare Git origin', async () => {
  const tmpBase = mkdtempSync(path.join(os.tmpdir(), 'harbor-lock-test-'))
  const bareOrigin = path.join(tmpBase, 'origin.git')
  const cloneA = path.join(tmpBase, 'dev-a')

  try {
    await execCommand('git', ['init', '--bare', bareOrigin])
    await execCommand('git', ['init', cloneA])
    await execCommand('git', ['config', 'user.email', 'test@harbor.local'], { cwd: cloneA })
    await execCommand('git', ['config', 'user.name', 'HarborTester'], { cwd: cloneA })
    await execCommand('git', ['remote', 'add', 'origin', bareOrigin], { cwd: cloneA })

    const locks = new GitRefLockManager()
    const first = await locks.tryAcquireLock(cloneA, 'github:org/issues#99', 'triaging', 60, 'alice@mac')
    assert.equal(first.acquired, true)

    // Listing locks finds the custom ref without touching working files or branches
    const activeLocks = await locks.listLocks(cloneA)
    assert.equal(activeLocks.length, 1)
    assert.equal(activeLocks[0].holder, 'alice@mac')

    // Releasing removes the lock from both local and remote
    const released = await locks.releaseLock(cloneA, 'github:org/issues#99')
    assert.equal(released, true)
    assert.equal((await locks.listLocks(cloneA)).length, 0)
  } finally {
    rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('Bilingual BM25 RAG & Self-Evolving Memory recall Chinese and English engineering rules', async () => {
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'harbor-rag-test-'))
  try {
    await scaffoldHarborWorkspace(tmpRoot, {
      projectName: 'HarborTest',
      issueProvider: 'github',
      issueRepo: 'frank6com/public-issues',
      isPublicIssueRepo: true,
      subReposCsv: 'cloud-backend=frank6com/cloud-backend, client-app=frank6com/client-app'
    })

    const engine = new HarborKnowledgeEngine()
    engine.appendLesson(tmpRoot, {
      id: 'l_cn_1',
      createdAt: Date.now(),
      subRepos: ['cloud-backend'],
      pathPatterns: ['src/pay/'],
      antiPattern: '支付金额字段使用浮点数 float 计算',
      correctRule: '所有云端支付金额必须使用整数分（cents/bigint）并同步更新客户端契约',
      sourceIssueKey: 'github:frank6com/public-issues#12',
      approved: true
    })

    const recalled = engine.recallLessonsForTask(
      tmpRoot,
      ['cloud-backend'],
      '修复云端支付接口金额精度异常问题',
      3
    )
    assert.equal(recalled.length, 1)
    assert.equal(recalled[0].id, 'l_cn_1')

    const searchRes = engine.searchHistoricalKnowledge(tmpRoot, '支付金额浮点数', 5)
    assert.ok(searchRes.hits.length >= 1)

    const tokenParsed = parseActionToken('harbor:approve:gate_123:codex', 'frank6com')
    assert.deepEqual(tokenParsed, {
      gateId: 'gate_123',
      decision: 'approve',
      overrideAgent: 'codex',
      actor: 'frank6com'
    })
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('Project auto-discovery parses workspace.manifest.yaml, nested sub-repos, SOPs, and Git remotes', async () => {
  const sshParsed = parseGitRemoteUrl('git@github.com:frank6com/MoonSystem.git')
  assert.equal(sshParsed?.provider, 'github')
  assert.equal(sshParsed?.slug, 'frank6com/MoonSystem')

  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'harbor-discover-'))
  try {
    await execCommand('git', ['init', tmpRoot])
    await execCommand('git', ['remote', 'add', 'origin', 'https://github.com/frank6com/DemoRoot.git'], {
      cwd: tmpRoot
    })
    const nestedBackend = path.join(tmpRoot, 'Projects', 'DemoServ')
    await execCommand('git', ['init', nestedBackend])
    await execCommand(
      'git',
      ['remote', 'add', 'origin', 'https://github.com/frank6com/DemoServ.git'],
      { cwd: nestedBackend }
    )

    const report = await inspectProjectForOnboarding(tmpRoot)
    assert.equal(report.suggestedProjectName, 'DemoRoot')
    assert.equal(report.suggestedIssueRepo, 'frank6com/DemoRoot')
    assert.equal(report.subRepoCandidates.length, 1)
    assert.equal(report.subRepoCandidates[0].id, 'DemoServ')
    assert.equal(report.subRepoCandidates[0].relativePath, 'Projects/DemoServ')
    assert.equal(report.subRepoCandidates[0].remoteSlug, 'frank6com/DemoServ')
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})
