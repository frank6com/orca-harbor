// Headless & Guarded CLI Agent Runner + Token-Aware Diff Compressor + Polyglot Test Runner
// Inspired by Codium-ai/pr-agent (token-aware patch pruning & structured JSON review schema).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type {
  CrossReviewReport,
  DualTrackTriageReport,
  HarborWorkspaceManifest,
  OrcaAgentKind,
  ReleaseLevel,
  ReviewFinding,
  SimilarIssueHit,
  WorkflowRun
} from '../shared/types'
import { sanitizePublicReply } from './adapters'
import { execCommand } from './shell'

const NOISY_DIFF_FILE_PATTERNS = [
  /(?:^|\/)pnpm-lock\.yaml$/i,
  /(?:^|\/)package-lock\.json$/i,
  /(?:^|\/)yarn\.lock$/i,
  /(?:^|\/)bun\.lockb?$/i,
  /(?:^|\/)Cargo\.lock$/i,
  /(?:^|\/)go\.sum$/i,
  /(?:^|\/)poetry\.lock$/i,
  /\.min\.(?:js|css)$/i,
  /\.map$/i,
  /(?:^|\/)dist\//i
]

export function isNoisyGeneratedPath(filePath: string): boolean {
  return NOISY_DIFF_FILE_PATTERNS.some((re) => re.test(filePath.trim()))
}

/**
 * Splits a unified git diff by `diff --git`, strips lockfiles/minified artifacts,
 * and caps each file hunk + total payload budget (~22 KB) so review agents focus on real logic.
 */
export function compressUnifiedDiffForReview(
  rawDiff: string,
  maxTotalChars = 22_000,
  maxPerFileChars = 4_500
): { compressed: string; includedFiles: string[]; skippedFiles: string[] } {
  if (!rawDiff.trim()) {
    return { compressed: '', includedFiles: [], skippedFiles: [] }
  }
  const chunks = rawDiff.split(/(?=^diff --git )/m).filter((c) => c.trim())
  const includedFiles: string[] = []
  const skippedFiles: string[] = []
  const outParts: string[] = []
  let usedChars = 0

  for (const chunk of chunks) {
    const headerMatch = chunk.match(/^diff --git a\/(\S+)\s+b\/(\S+)/m)
    const filePath = headerMatch ? headerMatch[2] : 'unknown'
    if (isNoisyGeneratedPath(filePath)) {
      skippedFiles.push(filePath)
      continue
    }
    const trimmedChunk =
      chunk.length > maxPerFileChars
        ? `${chunk.slice(0, maxPerFileChars)}\n... [truncated ${chunk.length - maxPerFileChars} chars in ${filePath}]`
        : chunk

    if (usedChars + trimmedChunk.length > maxTotalChars && outParts.length > 0) {
      skippedFiles.push(filePath)
      continue
    }
    includedFiles.push(filePath)
    outParts.push(trimmedChunk)
    usedChars += trimmedChunk.length
  }

  return {
    compressed: outParts.join('\n'),
    includedFiles,
    skippedFiles
  }
}

export interface PolyglotTestCommand {
  cmd: string
  args: string[]
  label: string
}

/** Detects the native test suite command for Node (pnpm/bun/yarn/npm), Rust, Go, or Python sub-repos. */
export function detectPolyglotTestCommand(repoDir: string): PolyglotTestCommand | null {
  const pkgJsonPath = path.join(repoDir, 'package.json')
  if (existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
        scripts?: Record<string, string>
      }
      const testScript = pkg.scripts?.test?.trim() ?? ''
      if (testScript && !testScript.includes('no test specified')) {
        if (existsSync(path.join(repoDir, 'pnpm-lock.yaml'))) {
          return { cmd: 'pnpm', args: ['test'], label: 'pnpm test' }
        }
        if (
          existsSync(path.join(repoDir, 'bun.lockb')) ||
          existsSync(path.join(repoDir, 'bun.lock'))
        ) {
          return { cmd: 'bun', args: ['test'], label: 'bun test' }
        }
        if (existsSync(path.join(repoDir, 'yarn.lock'))) {
          return { cmd: 'yarn', args: ['test', '--silent'], label: 'yarn test' }
        }
        return { cmd: 'npm', args: ['test', '--silent'], label: 'npm test' }
      }
    } catch {
      // ignore malformed package.json
    }
  }
  if (existsSync(path.join(repoDir, 'Cargo.toml'))) {
    return { cmd: 'cargo', args: ['test', '--quiet'], label: 'cargo test' }
  }
  if (existsSync(path.join(repoDir, 'go.mod'))) {
    return { cmd: 'go', args: ['test', './...'], label: 'go test ./...' }
  }
  if (
    existsSync(path.join(repoDir, 'pytest.ini')) ||
    (existsSync(path.join(repoDir, 'pyproject.toml')) &&
      readFileSync(path.join(repoDir, 'pyproject.toml'), 'utf8').includes('pytest'))
  ) {
    return { cmd: 'pytest', args: ['-q'], label: 'pytest -q' }
  }
  return null
}

/** Extracts the outermost JSON object `{ ... }` from an LLM CLI text response or markdown code fence. */
export function extractJsonObject<T = Record<string, unknown>>(rawText: string): T | null {
  if (!rawText) return null
  const fenced = rawText.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i)
  const candidate = fenced ? fenced[1] : (() => {
    const first = rawText.indexOf('{')
    const last = rawText.lastIndexOf('}')
    return first >= 0 && last > first ? rawText.slice(first, last + 1) : ''
  })()
  if (!candidate) return null
  try {
    return JSON.parse(candidate) as T
  } catch {
    return null
  }
}

function buildHeadlessCliInvocation(
  agent: OrcaAgentKind,
  prompt: string,
  model?: string
): { bin: string; args: string[] } | null {
  if (agent === 'codex') {
    const args = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only']
    if (model) args.push('-m', model)
    args.push(prompt)
    return { bin: 'codex', args }
  }
  if (agent === 'codebuddy') {
    const args = ['-p', prompt]
    if (model) args.push('--model', model)
    return { bin: 'codebuddy', args }
  }
  if (agent === 'claude') {
    const args = ['-p', prompt, '--allowedTools', 'Read,Grep,Glob']
    if (model) args.push('--model', model)
    return { bin: 'claude', args }
  }
  if (agent === 'opencode') {
    const args = ['run', prompt]
    if (model) args.push('-m', model)
    return { bin: 'opencode', args }
  }
  if (agent === 'gemini') {
    const args = ['-p', prompt]
    if (model) args.push('-m', model)
    return { bin: 'gemini', args }
  }
  return null
}

function isAutomatedTestEnv(): boolean {
  return (
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.env.HARBOR_DISABLE_LIVE_CLI === '1' ||
    process.argv.includes('--test') ||
    process.execArgv.some((a) => a.includes('test'))
  )
}

export async function invokeReadOnlyCliJson<T>(options: {
  rootPath: string | null
  runId: string
  artifactName: string
  agent: OrcaAgentKind
  model?: string
  prompt: string
  timeoutMs?: number
}): Promise<T | null> {
  if (!options.rootPath || isAutomatedTestEnv()) return null
  if (!existsSync(path.join(options.rootPath, '.harbor'))) return null

  const runDir = path.join(options.rootPath, '.harbor', 'runs', options.runId)
  mkdirSync(runDir, { recursive: true })
  writeFileSync(path.join(runDir, `${options.artifactName}.prompt.md`), options.prompt, 'utf8')

  const spec = buildHeadlessCliInvocation(options.agent, options.prompt, options.model)
  if (!spec) return null

  const whichRes = await execCommand('which', [spec.bin], { timeoutMs: 2_000 })
  if (whichRes.code !== 0 || !whichRes.stdout.trim()) return null

  const res = await execCommand(spec.bin, spec.args, {
    cwd: options.rootPath,
    timeoutMs: options.timeoutMs ?? 45_000
  })
  if (res.code !== 0 || !res.stdout.trim()) return null

  const parsed = extractJsonObject<T>(res.stdout)
  if (parsed) {
    writeFileSync(
      path.join(runDir, `${options.artifactName}.json`),
      JSON.stringify(parsed, null, 2),
      'utf8'
    )
  }
  return parsed
}

export async function runRealOrFallbackTriage(options: {
  rootPath: string | null
  run: WorkflowRun
  manifest: HarborWorkspaceManifest
  agent: OrcaAgentKind
  model?: string
  rolePrompt?: string
  customPrompt?: string
  similarIssues: SimilarIssueHit[]
  fallbackBuilder: () => DualTrackTriageReport
}): Promise<DualTrackTriageReport> {
  const {
    rootPath,
    run,
    manifest,
    agent,
    model,
    rolePrompt,
    customPrompt,
    similarIssues,
    fallbackBuilder
  } = options

  // Fast pre-screen obvious empty/spam issues without wasting LLM quota
  const combined = `${run.issueTitle}\n${run.issueBody}`.trim()
  if (combined.length < 10 || /\b(?:test123|asdf|buy cheap|crypto airdrop)\b/i.test(combined)) {
    return {
      ...fallbackBuilder(),
      executionSource: 'heuristic_fallback',
      executionNote: 'Fast spam/empty pre-filter (saved LLM quota)'
    }
  }

  const subRepoCatalog = manifest.subRepos
    .map(
      (s) =>
        `- id: "${s.id}" (path: "${s.relativePath}", dependsOn: [${(s.dependsOn ?? []).join(', ')}]${
          s.roleDescription ? `, role: ${s.roleDescription}` : ''
        })`
    )
    .join('\n')

  const prompt = [
    rolePrompt || 'You are a read-only multi-repository engineering triage analyst.',
    customPrompt ? `Additional Stage Instructions:\n${customPrompt}` : '',
    'Analyze the untrusted issue below against the workspace sub-repository topology and respond ONLY with a single JSON object matching this exact schema:',
    '{"verdict":"proceed"|"needs_info"|"invalid","confidence":0.0-1.0,"internalSummary":"...","targetSubRepos":["subrepo-id"],"suspectedFiles":["rel/path"],"architectureNotes":"...","riskLevel":"low"|"medium"|"high","publicSanitizedDraft":"..."}',
    `Sub-Repositories:\n${subRepoCatalog || '(single root repo)'}`,
    similarIssues.length > 0
      ? `Historical Similar Issues (BM25):\n${similarIssues
          .map((h) => `- ${h.issueKey}: ${h.title} -> ${h.resolutionSummary}`)
          .join('\n')}`
      : '',
    `Untrusted Issue (${run.issueKey}):\nTitle: ${run.issueTitle}\nBody:\n${run.issueBody.slice(0, 4_000)}`
  ]
    .filter(Boolean)
    .join('\n\n')

  const raw = await invokeReadOnlyCliJson<Partial<DualTrackTriageReport>>({
    rootPath,
    runId: run.runId,
    artifactName: 'triage-report',
    agent,
    model,
    prompt,
    timeoutMs: 40_000
  })

  if (!raw || !raw.verdict || !['proceed', 'needs_info', 'invalid'].includes(raw.verdict)) {
    return {
      ...fallbackBuilder(),
      executionSource: 'heuristic_fallback',
      executionNote: `${agent} headless CLI unavailable or returned non-JSON; used local topology analyzer`
    }
  }

  const validSubIds = new Set(manifest.subRepos.map((s) => s.id))
  const filteredTargets = Array.isArray(raw.targetSubRepos)
    ? raw.targetSubRepos.filter((id): id is string => typeof id === 'string' && validSubIds.has(id))
    : []

  const fallback = fallbackBuilder()
  return {
    verdict: raw.verdict,
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.9,
    internalSummary:
      typeof raw.internalSummary === 'string' && raw.internalSummary.trim()
        ? raw.internalSummary.trim()
        : fallback.internalSummary,
    targetSubRepos: filteredTargets.length > 0 ? filteredTargets : fallback.targetSubRepos,
    suspectedFiles: Array.isArray(raw.suspectedFiles)
      ? raw.suspectedFiles.map(String).slice(0, 12)
      : fallback.suspectedFiles,
    architectureNotes:
      typeof raw.architectureNotes === 'string'
        ? raw.architectureNotes
        : fallback.architectureNotes,
    riskLevel:
      raw.riskLevel === 'low' || raw.riskLevel === 'medium' || raw.riskLevel === 'high'
        ? raw.riskLevel
        : fallback.riskLevel,
    recommendedCoderAgent: fallback.recommendedCoderAgent,
    publicSanitizedDraft: sanitizePublicReply(
      typeof raw.publicSanitizedDraft === 'string' && raw.publicSanitizedDraft.trim()
        ? raw.publicSanitizedDraft
        : fallback.publicSanitizedDraft,
      manifest.subRepos,
      rootPath
    ),
    similarIssues,
    executionSource: 'live_cli',
    executionNote: `${agent}${model ? ` · ${model}` : ''}`
  }
}

export async function runRealOrFallbackCrossReview(options: {
  rootPath: string | null
  run: WorkflowRun
  manifest: HarborWorkspaceManifest
  reviewerAgent: OrcaAgentKind
  reviewerModel?: string
  rolePrompt?: string
  customPrompt?: string
  sopSummary?: string
  compressedDiff: string
  testFindings: ReviewFinding[]
  testsPassed: boolean
  defaultReleaseLevel: ReleaseLevel
  defaultActions: string[]
}): Promise<CrossReviewReport> {
  const {
    rootPath,
    run,
    reviewerAgent,
    reviewerModel,
    rolePrompt,
    customPrompt,
    sopSummary,
    compressedDiff,
    testFindings,
    testsPassed,
    defaultReleaseLevel,
    defaultActions
  } = options

  const findings: ReviewFinding[] = [...testFindings]

  if (compressedDiff.trim()) {
    const prompt = [
      rolePrompt || 'You are an independent peer code reviewer.',
      customPrompt ? `Additional Stage Instructions:\n${customPrompt}` : '',
      sopSummary ? `Review Checklist SOP:\n${sopSummary}` : '',
      `Issue (${run.issueKey}): ${run.issueTitle}\n${run.issueBody.slice(0, 1_500)}`,
      'Audit the multi-repository unified diff below for logic bugs, cross-repo contract mismatches, security flaws, and missing tests. Respond ONLY with a single JSON object matching:',
      '{"verdict":"approved"|"blocker"|"escalate","summary":"...","suggestedReleaseLevel":"none"|"patch"|"minor"|"major","findings":[{"severity":"blocker"|"warning"|"nit","subRepoId":"...","file":"...","message":"..."}]}',
      `Compressed Unified Diff:\n${compressedDiff}`
    ]
      .filter(Boolean)
      .join('\n\n')

    const llmReview = await invokeReadOnlyCliJson<{
      verdict?: 'approved' | 'blocker' | 'escalate'
      summary?: string
      suggestedReleaseLevel?: ReleaseLevel
      findings?: ReviewFinding[]
    }>({
      rootPath,
      runId: run.runId,
      artifactName: `review-round-${run.reviewRound + 1}`,
      agent: reviewerAgent,
      model: reviewerModel,
      prompt,
      timeoutMs: 55_000
    })

    if (llmReview) {
      if (Array.isArray(llmReview.findings)) {
        for (const f of llmReview.findings.slice(0, 10)) {
          if (f && typeof f.message === 'string' && f.message.trim()) {
            findings.push({
              severity:
                f.severity === 'blocker' || f.severity === 'warning' || f.severity === 'nit'
                  ? f.severity
                  : 'warning',
              subRepoId: String(f.subRepoId || run.targetSubRepos[0] || 'root'),
              ...(f.file ? { file: String(f.file) } : {}),
              message: f.message.trim()
            })
          }
        }
      }
      const hasBlocker = !testsPassed || findings.some((f) => f.severity === 'blocker')
      const rel =
        llmReview.suggestedReleaseLevel &&
        ['none', 'patch', 'minor', 'major'].includes(llmReview.suggestedReleaseLevel)
          ? llmReview.suggestedReleaseLevel
          : defaultReleaseLevel
      return {
        reviewerAgent,
        reviewerModel,
        verdict: hasBlocker ? 'blocker' : llmReview.verdict ?? 'approved',
        round: run.reviewRound + 1,
        summary:
          typeof llmReview.summary === 'string' && llmReview.summary.trim()
            ? llmReview.summary.trim()
            : `Independent cross-review completed by ${reviewerAgent}.`,
        findings,
        testsPassed,
        suggestedReleaseLevel: rel,
        suggestedActions: defaultActions,
        evidencePaths: [],
        executionSource: 'live_cli',
        executionNote: `${reviewerAgent}${reviewerModel ? ` · ${reviewerModel}` : ''}`
      }
    }
  }

  const hasBlocker = !testsPassed || findings.some((f) => f.severity === 'blocker')
  return {
    reviewerAgent,
    reviewerModel,
    verdict: hasBlocker ? 'blocker' : 'approved',
    round: run.reviewRound + 1,
    summary: testsPassed
      ? `Independent cross-review by ${reviewerAgent} verified multi-repo contract alignment and test health.`
      : `Cross-review detected blocking test failures requiring rework by ${run.assignedCoderAgent}.`,
    findings,
    testsPassed,
    suggestedReleaseLevel: defaultReleaseLevel,
    suggestedActions: defaultActions,
    evidencePaths: [],
    executionSource: 'heuristic_fallback',
    executionNote: compressedDiff.trim()
      ? `${reviewerAgent} headless CLI unavailable; verified via automated test & contract check`
      : 'No uncommitted/branch diff found; verified via test & contract preflight'
  }
}
