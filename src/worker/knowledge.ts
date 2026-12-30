// Lightweight Bilingual BM25 RAG (Historical Issues/PRs + Cross-Repo API Contracts)
// and Git-Tracked Self-Evolving Engineering Memory (.harbor/memory/lessons.jsonl & Auto-ADR).

import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type {
  CrossReviewReport,
  EngineeringLesson,
  HarborWorkspaceManifest,
  RepoContractSnapshot,
  SimilarIssueHit,
  WorkflowRun
} from '../shared/types'
import { getHarborPaths } from './workspace'

export interface ResolvedIssueRecord {
  issueKey: string
  title: string
  bodySnippet: string
  resolutionSummary: string
  prUrl?: string
  subRepos: string[]
  resolvedAt: number
}

/**
 * Bilingual tokenizer supporting English technical identifiers (camelCase/snake_case)
 * AND Chinese CJK character + bigram segmentation (no external NLP binary required).
 */
export function tokenizeBilingual(text: string): string[] {
  const lower = text.toLowerCase()
  const tokens: string[] = []

  // Latin words & identifiers
  const latinMatches = lower.match(/[a-z0-9_./-]+/g) ?? []
  for (const word of latinMatches) {
    if (word.length >= 2) tokens.push(word)
    for (const part of word.split(/[/_.-]+/)) {
      if (part.length >= 2 && part !== word) tokens.push(part)
    }
  }

  // CJK contiguous runs -> unigrams + bigrams
  const cjkRuns = lower.match(/[\u4e00-\u9fff]+/g) ?? []
  for (const run of cjkRuns) {
    if (run.length === 1) {
      tokens.push(run)
    } else {
      for (let i = 0; i < run.length - 1; i++) {
        tokens.push(run.slice(i, i + 2))
      }
    }
  }

  return tokens
}

export function rankByBm25<T>(
  query: string,
  docs: readonly T[],
  extractText: (doc: T) => string,
  topK = 5
): Array<{ item: T; score: number }> {
  const qTokens = tokenizeBilingual(query)
  if (qTokens.length === 0 || docs.length === 0) return []

  const k1 = 1.5
  const b = 0.75
  const docTokensList = docs.map((d) => tokenizeBilingual(extractText(d)))
  const avgDl =
    docTokensList.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, docs.length)

  const df = new Map<string, number>()
  for (const toks of docTokensList) {
    for (const unique of new Set(toks)) {
      df.set(unique, (df.get(unique) ?? 0) + 1)
    }
  }

  const N = docs.length
  const scored: Array<{ item: T; score: number }> = []

  for (let idx = 0; idx < docs.length; idx++) {
    const toks = docTokensList[idx]
    if (toks.length === 0) continue
    const tf = new Map<string, number>()
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)

    let score = 0
    for (const qt of qTokens) {
      const freq = tf.get(qt) ?? 0
      if (freq === 0) continue
      const docFreq = df.get(qt) ?? 0
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5))
      const denom = freq + k1 * (1 - b + b * (toks.length / avgDl))
      score += idf * ((freq * (k1 + 1)) / denom)
    }
    if (score > 0) {
      scored.push({ item: docs[idx], score: Number(score.toFixed(3)) })
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK)
}

/**
 * Deterministic content-hash lesson ID (inspired by steveyegge/beads)
 * preventing collision across branches while enabling automatic duplicate merging.
 */
export function computeLessonContentId(
  subRepos: readonly string[],
  antiPattern: string,
  correctRule: string
): string {
  const normRepos = [...subRepos].map((s) => s.trim().toLowerCase()).sort().join(',')
  const normAnti = antiPattern.trim().toLowerCase().replace(/\s+/g, ' ')
  const normRule = correctRule
    .trim()
    .replace(/^\[(?:cross_review|human_gate)\]\s*/i, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
  const digest = createHash('sha1')
    .update(`${normRepos}||${normAnti}||${normRule}`)
    .digest('hex')
    .slice(0, 10)
  return `les_${digest}`
}

function jaccardSimilarity(aTokens: readonly string[], bTokens: readonly string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0
  const setA = new Set(aTokens)
  const setB = new Set(bTokens)
  let inter = 0
  for (const t of setA) {
    if (setB.has(t)) inter++
  }
  const union = setA.size + setB.size - inter
  return union > 0 ? inter / union : 0
}

export class HarborKnowledgeEngine {
  /** Reads chronological append-only JSONL and returns UI-sorted lessons (highest hits & newest first). */
  private loadRawLessonsChronological(rootPath: string | null): EngineeringLesson[] {
    if (!rootPath) return []
    const { lessonsFile } = getHarborPaths(rootPath)
    if (!existsSync(lessonsFile)) return []
    const lines = readFileSync(lessonsFile, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    const byId = new Map<string, EngineeringLesson>()
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as EngineeringLesson
        if (parsed && parsed.id) {
          byId.set(parsed.id, parsed)
        }
      } catch {
        // Ignore malformed lines
      }
    }
    return [...byId.values()]
  }

  loadLessons(rootPath: string | null): EngineeringLesson[] {
    return this.loadRawLessonsChronological(rootPath).sort((a, b) => {
      const hitDiff = (b.hitCount ?? 1) - (a.hitCount ?? 1)
      if (hitDiff !== 0) return hitDiff
      return b.createdAt - a.createdAt
    })
  }

  /** Persists in chronological creation order so new lessons append at EOF (Git merge friendly!). */
  saveLessons(rootPath: string, lessons: EngineeringLesson[]): void {
    const { memoryDir, lessonsFile } = getHarborPaths(rootPath)
    mkdirSync(memoryDir, { recursive: true })
    const chronological = [...lessons].sort((a, b) => a.createdAt - b.createdAt)
    const content = chronological.map((l) => JSON.stringify(l)).join('\n')
    writeFileSync(lessonsFile, content ? `${content}\n` : '', 'utf8')
  }

  /**
   * Append-only & similarity-deduped lesson insertion (beads pattern):
   * - If an existing lesson shares the same content hash OR >= 0.72 bilingual token Jaccard overlap
   *   on overlapping sub-repos, bumps `hitCount` and `lastHitAt` instead of creating noise.
   * - Brand-new lessons append cleanly at EOF via `appendFileSync` so concurrent branches don't collide on line 1.
   */
  appendLesson(rootPath: string, lesson: EngineeringLesson): EngineeringLesson[] {
    const { memoryDir, lessonsFile } = getHarborPaths(rootPath)
    mkdirSync(memoryDir, { recursive: true })

    const existing = this.loadRawLessonsChronological(rootPath)
    const contentHashId = computeLessonContentId(
      lesson.subRepos,
      lesson.antiPattern,
      lesson.correctRule
    )
    const preferredId =
      lesson.id && !lesson.id.startsWith('lesson_') ? lesson.id : contentHashId

    const incomingTokens = tokenizeBilingual(`${lesson.antiPattern} ${lesson.correctRule}`)
    const incomingRepoSet = new Set(lesson.subRepos)

    const duplicate = existing.find((item) => {
      if (item.id === preferredId || item.id === contentHashId) return true
      const itemHashId = computeLessonContentId(
        item.subRepos,
        item.antiPattern,
        item.correctRule
      )
      if (itemHashId === contentHashId) return true
      const repoOverlap =
        item.subRepos.includes('*') ||
        incomingRepoSet.has('*') ||
        item.subRepos.some((r) => incomingRepoSet.has(r))
      if (!repoOverlap) return false
      const itemTokens = tokenizeBilingual(`${item.antiPattern} ${item.correctRule}`)
      return jaccardSimilarity(incomingTokens, itemTokens) >= 0.72
    })

    if (duplicate) {
      duplicate.hitCount = (duplicate.hitCount ?? 1) + 1
      duplicate.lastHitAt = Date.now()
      if (lesson.approved) duplicate.approved = true
      this.saveLessons(rootPath, existing)
      return this.loadLessons(rootPath)
    }

    const normalizedLesson: EngineeringLesson = {
      ...lesson,
      id: preferredId,
      hitCount: lesson.hitCount ?? 1,
      lastHitAt: lesson.lastHitAt ?? lesson.createdAt
    }
    appendFileSync(lessonsFile, `${JSON.stringify(normalizedLesson)}\n`, 'utf8')
    return this.loadLessons(rootPath)
  }

  approveLesson(rootPath: string, lessonId: string): EngineeringLesson[] {
    const lessons = this.loadLessons(rootPath).map((l) =>
      l.id === lessonId ? { ...l, approved: true } : l
    )
    this.saveLessons(rootPath, lessons)
    return lessons
  }

  deleteLesson(rootPath: string, lessonId: string): EngineeringLesson[] {
    const lessons = this.loadLessons(rootPath).filter((l) => l.id !== lessonId)
    this.saveLessons(rootPath, lessons)
    return lessons
  }

  /**
   * Automatically distills an EngineeringLesson from a cross-review blocker or human gate correction.
   */
  distillLessonFromFeedback(
    rootPath: string,
    run: WorkflowRun,
    feedbackSource: 'cross_review' | 'human_gate',
    antiPattern: string,
    correctRule: string,
    autoApprove = false
  ): EngineeringLesson {
    const lesson: EngineeringLesson = {
      id: `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      subRepos: run.targetSubRepos.length > 0 ? run.targetSubRepos : ['*'],
      pathPatterns: run.triageReport?.suspectedFiles ?? [],
      antiPattern: antiPattern.trim(),
      correctRule: `[${feedbackSource}] ${correctRule.trim()}`,
      sourceIssueKey: run.issueKey,
      sourcePrUrl: run.prGroup?.items[0]?.url,
      approved: autoApprove
    }
    this.appendLesson(rootPath, lesson)
    return lesson
  }

  distillLessonsFromReviewReport(rootPath: string, run: WorkflowRun, report: CrossReviewReport): void {
    const blockers = report.findings.filter((f) => f.severity === 'blocker')
    for (const blocker of blockers.slice(0, 3)) {
      this.distillLessonFromFeedback(
        rootPath,
        run,
        'cross_review',
        `PR blocker in ${blocker.subRepoId}${blocker.file ? ` (${blocker.file})` : ''}: ${blocker.message}`,
        `Verify against ${blocker.message} before opening PR in ${blocker.subRepoId}.`,
        false
      )
    }
  }

  recallLessonsForTask(
    rootPath: string | null,
    targetSubRepos: string[],
    taskText: string,
    maxItems = 5
  ): EngineeringLesson[] {
    const approved = this.loadLessons(rootPath).filter((l) => l.approved)
    if (approved.length === 0) return []
    const targetSet = new Set(targetSubRepos)
    const scoped = approved.filter(
      (l) => l.subRepos.includes('*') || l.subRepos.some((r) => targetSet.has(r))
    )
    const pool = scoped.length > 0 ? scoped : approved
    const ranked = rankByBm25(
      taskText,
      pool,
      (l) => `${l.subRepos.join(' ')} ${l.antiPattern} ${l.correctRule}`,
      pool.length
    )
    if (ranked.length > 0) {
      return ranked
        .map((r) => ({
          item: r.item,
          weightedScore: r.score * (1 + 0.25 * Math.log1p(r.item.hitCount ?? 1))
        }))
        .sort((a, b) => b.weightedScore - a.weightedScore)
        .slice(0, maxItems)
        .map((r) => r.item)
    }
    return pool.slice(0, maxItems)
  }

  recordResolvedIssue(rootPath: string, record: ResolvedIssueRecord): void {
    const { memoryDir, resolvedIssuesFile } = getHarborPaths(rootPath)
    mkdirSync(memoryDir, { recursive: true })
    appendFileSync(resolvedIssuesFile, `${JSON.stringify(record)}\n`, 'utf8')
  }

  loadResolvedIssues(rootPath: string | null): ResolvedIssueRecord[] {
    if (!rootPath) return []
    const { resolvedIssuesFile } = getHarborPaths(rootPath)
    if (!existsSync(resolvedIssuesFile)) return []
    const out: ResolvedIssueRecord[] = []
    for (const line of readFileSync(resolvedIssuesFile, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        out.push(JSON.parse(line) as ResolvedIssueRecord)
      } catch {
        // skip
      }
    }
    return out
  }

  searchHistoricalKnowledge(
    rootPath: string | null,
    query: string,
    topK = 5
  ): { hits: SimilarIssueHit[]; matchedLessonsCount: number } {
    const resolved = this.loadResolvedIssues(rootPath)
    const lessons = this.loadLessons(rootPath)

    const issueRanked = rankByBm25(
      query,
      resolved,
      (r) => `${r.issueKey} ${r.title} ${r.bodySnippet} ${r.resolutionSummary}`,
      topK
    )

    const lessonRanked = rankByBm25(
      query,
      lessons,
      (l) => `${l.subRepos.join(' ')} ${l.antiPattern} ${l.correctRule}`,
      topK
    )

    const hits: SimilarIssueHit[] = [
      ...issueRanked.map((r) => ({
        issueKey: r.item.issueKey,
        title: r.item.title,
        resolutionSummary: r.item.resolutionSummary,
        prUrl: r.item.prUrl,
        score: r.score
      })),
      ...lessonRanked.map((l) => ({
        issueKey: `memory:${l.item.sourceIssueKey}`,
        title: `[Memory] ${l.item.antiPattern}`,
        resolutionSummary: l.item.correctRule,
        prUrl: l.item.sourcePrUrl,
        score: l.score
      }))
    ].slice(0, topK)

    return { hits, matchedLessonsCount: lessonRanked.length }
  }

  /**
   * Scans sub-repositories for cross-repo API contract signatures (OpenAPI, Protobuf, shared TS types)
   * so coding & review agents catch cross-repo breaking changes immediately.
   */
  scanRepoContracts(rootPath: string | null, manifest: HarborWorkspaceManifest | null): RepoContractSnapshot[] {
    if (!rootPath || !manifest) return []
    const snapshots: RepoContractSnapshot[] = []
    const candidateRelPaths = [
      'openapi.yaml',
      'openapi.json',
      'swagger.json',
      'schema.graphql',
      'src/shared/types.ts',
      'src/types.ts',
      'proto'
    ]

    for (const sub of manifest.subRepos) {
      const subDir = path.resolve(rootPath, sub.relativePath)
      if (!existsSync(subDir)) continue
      const foundFiles: string[] = []
      const signatures: string[] = []

      for (const rel of candidateRelPaths) {
        const target = path.join(subDir, rel)
        if (!existsSync(target)) continue
        try {
          if (rel === 'proto') {
            const protos = readdirSync(target).filter((f) => f.endsWith('.proto')).slice(0, 5)
            for (const pf of protos) {
              foundFiles.push(`proto/${pf}`)
              const text = readFileSync(path.join(target, pf), 'utf8')
              const services = text.match(/(?:service|message)\s+[A-Za-z0-9_]+/g) ?? []
              signatures.push(...services.slice(0, 12))
            }
          } else {
            foundFiles.push(rel)
            const text = readFileSync(target, 'utf8').slice(0, 16_000)
            const exports =
              text.match(
                /(?:export\s+(?:interface|type|enum|function)\s+[A-Za-z0-9_]+|^\s*\/[a-zA-Z0-9/_-]+\s*:)/gm
              ) ?? []
            signatures.push(...exports.map((s) => s.trim()).slice(0, 15))
          }
        } catch {
          // Ignore unreadable contract file
        }
      }

      snapshots.push({
        subRepoId: sub.id,
        files: foundFiles,
        summary:
          signatures.length > 0
            ? signatures.slice(0, 15).join(' | ')
            : 'No explicit OpenAPI/Proto/Shared-Types contract files detected yet.',
        updatedAt: Date.now()
      })
    }

    return snapshots
  }

  /** Writes an automated Architecture Decision Record (Auto-ADR) when a multi-repo PR group lands. */
  writeAutoAdr(rootPath: string, run: WorkflowRun): string {
    const { adrDir } = getHarborPaths(rootPath)
    mkdirSync(adrDir, { recursive: true })
    const dateStr = new Date().toISOString().slice(0, 10)
    const slug = String(run.issueNumber).replace(/[^a-zA-Z0-9_-]/g, '')
    const filename = `${dateStr}-issue-${slug}.md`
    const fullPath = path.join(adrDir, filename)

    const prLinks = (run.prGroup?.items ?? [])
      .map((item) => `- **${item.subRepoName}** (${item.remoteSlug}#${item.prNumber}): ${item.url}`)
      .join('\n')

    const content = `# ADR: ${run.issueTitle} (${run.issueKey})

- **Date**: ${dateStr}
- **Affected Sub-Repositories**: ${run.targetSubRepos.join(', ')}
- **Coding Agent**: ${run.assignedCoderAgent}${run.assignedCoderModel ? ` (${run.assignedCoderModel})` : ''}
- **Cross-Review Agent**: ${run.assignedReviewerAgent}${run.assignedReviewerModel ? ` (${run.assignedReviewerModel})` : ''}

## Context & Triage Analysis
${run.triageReport?.internalSummary ?? run.issueBody.slice(0, 600)}

## Admin Guidance & Constraints
${run.adminGuidance || 'Approved per standard multi-repo SOP.'}

## Coordinated Pull Requests
${prLinks || '- Local dry-run merge'}
`
    writeFileSync(fullPath, content, 'utf8')
    return fullPath
  }
}
