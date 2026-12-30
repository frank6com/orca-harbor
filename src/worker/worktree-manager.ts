// Isolated Sub-Repo Worktree Lifecycle Manager, Cross-Run Conflict Guard & Inline Diff Collector
// Inspired by gitpcl/openorchestrator (Conflict Guard & .env provisioning) and BloopAI/vibe-kanban.

import { copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type {
  CrossRunFileConflict,
  HarborWorkspaceManifest,
  SubRepoDiffSummary,
  WorkflowRun
} from '../shared/types'
import { compressUnifiedDiffForReview } from './cli-runner'
import { execCommand } from './shell'

const DEFAULT_ENV_FILES_TO_SYNC = [
  '.env',
  '.env.local',
  '.env.development.local',
  '.env.test.local',
  '.npmrc'
]

/**
 * Copies git-ignored local environment files (.env, .env.local, etc.) from the primary
 * sub-repository checkout into a newly created isolated worktree so builds & tests succeed immediately.
 */
export function provisionWorktreeEnvFiles(
  baseSubRepoDir: string,
  isolatedWorktreeDir: string,
  extraFiles: readonly string[] = []
): string[] {
  if (path.resolve(baseSubRepoDir) === path.resolve(isolatedWorktreeDir)) return []
  const copied: string[] = []
  const candidates = new Set([...DEFAULT_ENV_FILES_TO_SYNC, ...extraFiles])

  for (const relFile of candidates) {
    const src = path.join(baseSubRepoDir, relFile)
    const dst = path.join(isolatedWorktreeDir, relFile)
    if (existsSync(src) && !existsSync(dst)) {
      try {
        copyFileSync(src, dst)
        copied.push(relFile)
      } catch {
        // ignore copy permission errors
      }
    }
  }
  return copied
}

/**
 * Collects compact per-subrepo file list, shortstat, and token-pruned unified diff preview
 * so maintainers can inspect cross-repo code changes directly inside the Harbor sidebar card.
 */
export async function collectRunDiffPreviews(
  rootPath: string | null,
  run: WorkflowRun,
  manifest: HarborWorkspaceManifest
): Promise<SubRepoDiffSummary[]> {
  if (!rootPath) return []
  const previews: SubRepoDiffSummary[] = []

  for (const subId of run.targetSubRepos) {
    const sub = manifest.subRepos.find((s) => s.id === subId)
    const wt = run.worktrees[subId]
    if (!sub || !wt?.worktreePath || !existsSync(wt.worktreePath)) continue
    if (path.resolve(wt.worktreePath) === path.resolve(rootPath, sub.relativePath)) {
      // Only diff if on the issue branch
      const br = await execCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: wt.worktreePath,
        timeoutMs: 4_000
      })
      if (br.code === 0 && br.stdout.trim() === (sub.defaultBranch || 'main')) continue
    }

    const base = sub.defaultBranch || 'main'
    const [statRes, namesRes, patchRes] = await Promise.all([
      execCommand('git', ['diff', '--shortstat', base], { cwd: wt.worktreePath, timeoutMs: 6_000 }),
      execCommand('git', ['diff', '--name-only', base], { cwd: wt.worktreePath, timeoutMs: 6_000 }),
      execCommand('git', ['diff', base], { cwd: wt.worktreePath, timeoutMs: 10_000 })
    ])

    const changedFiles =
      namesRes.code === 0
        ? namesRes.stdout
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
        : []
    if (changedFiles.length === 0) continue

    const compressed = compressUnifiedDiffForReview(patchRes.stdout || '', 3_600, 1_600)
    previews.push({
      subRepoId: sub.id,
      subRepoName: sub.name,
      statLine: statRes.stdout.trim() || `${changedFiles.length} file(s) changed`,
      changedFiles: changedFiles.slice(0, 25),
      patchPreview: compressed.compressed
    })
  }

  return previews
}

/**
 * Conflict Guard (inspired by gitpcl/openorchestrator):
 * Detects overlapping modified files across two or more concurrent active WorkflowRuns
 * BEFORE pull requests collide on main.
 */
export function computeOverlappingConflictsFromFileMap(
  perSubRepoFileOwners: Map<
    string,
    { subRepoName: string; fileToIssues: Map<string, Set<string>> }
  >
): CrossRunFileConflict[] {
  const conflicts: CrossRunFileConflict[] = []

  for (const [subRepoId, entry] of perSubRepoFileOwners.entries()) {
    const collidingFiles: string[] = []
    const involvedIssues = new Set<string>()
    for (const [filePath, owners] of entry.fileToIssues.entries()) {
      if (owners.size > 1) {
        collidingFiles.push(filePath)
        for (const iss of owners) involvedIssues.add(iss)
      }
    }
    if (collidingFiles.length > 0) {
      conflicts.push({
        subRepoId,
        subRepoName: entry.subRepoName,
        files: collidingFiles.sort(),
        issueKeys: [...involvedIssues].sort()
      })
    }
  }

  return conflicts
}

export async function detectCrossRunFileConflicts(
  rootPath: string | null,
  runs: readonly WorkflowRun[],
  manifest: HarborWorkspaceManifest | null
): Promise<CrossRunFileConflict[]> {
  if (!rootPath || !manifest) return []
  const activeRuns = runs.filter(
    (r) =>
      r.stage !== 'completed' &&
      r.stage !== 'closed_invalid' &&
      Object.keys(r.worktrees).length > 0
  )
  if (activeRuns.length < 2) return []

  const perSubRepo = new Map<
    string,
    { subRepoName: string; fileToIssues: Map<string, Set<string>> }
  >()

  for (const run of activeRuns) {
    for (const [subId, wt] of Object.entries(run.worktrees)) {
      if (wt.cleanedUpAt || !wt.worktreePath || !existsSync(wt.worktreePath)) continue
      const sub = manifest.subRepos.find((s) => s.id === subId)
      if (!sub) continue
      const namesRes = await execCommand(
        'git',
        ['diff', '--name-only', sub.defaultBranch || 'main'],
        { cwd: wt.worktreePath, timeoutMs: 5_000 }
      )
      if (namesRes.code !== 0 || !namesRes.stdout.trim()) continue
      const files = namesRes.stdout
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      if (files.length === 0) continue

      let bucket = perSubRepo.get(subId)
      if (!bucket) {
        bucket = { subRepoName: sub.name, fileToIssues: new Map() }
        perSubRepo.set(subId, bucket)
      }
      for (const f of files) {
        let owners = bucket.fileToIssues.get(f)
        if (!owners) {
          owners = new Set()
          bucket.fileToIssues.set(f, owners)
        }
        owners.add(`#${run.issueNumber}`)
      }
    }
  }

  return computeOverlappingConflictsFromFileMap(perSubRepo)
}

/**
 * Safely removes isolated `.harbor/worktrees/issue-<N>/<subRepo>` worktrees for completed/closed runs
 * once past `retentionHours` (0 = immediate cleanup on merge/close). Never deletes the main sub-repo dir!
 */
export async function cleanupRunWorktrees(
  rootPath: string | null,
  run: WorkflowRun,
  manifest: HarborWorkspaceManifest | null,
  forceEvenIfDirty = false
): Promise<number> {
  if (!rootPath || !manifest) return 0
  const worktreesBase = path.resolve(rootPath, '.harbor', 'worktrees')
  let removedCount = 0

  for (const [subId, wt] of Object.entries(run.worktrees)) {
    if (wt.cleanedUpAt || !wt.worktreePath) continue
    const resolvedWt = path.resolve(wt.worktreePath)
    // Safety invariant: ONLY clean directories strictly inside `<root>/.harbor/worktrees/`!
    if (!resolvedWt.startsWith(`${worktreesBase}${path.sep}`)) continue
    if (!existsSync(resolvedWt)) {
      wt.cleanedUpAt = Date.now()
      continue
    }

    if (!forceEvenIfDirty) {
      const dirtyRes = await execCommand('git', ['status', '--porcelain'], {
        cwd: resolvedWt,
        timeoutMs: 4_000
      })
      if (dirtyRes.code === 0 && dirtyRes.stdout.trim()) {
        // Keep worktrees that still have uncommitted untracked work unless forced
        continue
      }
    }

    const sub = manifest.subRepos.find((s) => s.id === subId)
    const primarySubDir = sub ? path.resolve(rootPath, sub.relativePath) : null
    if (primarySubDir && existsSync(path.join(primarySubDir, '.git'))) {
      await execCommand('git', ['worktree', 'remove', '--force', resolvedWt], {
        cwd: primarySubDir,
        timeoutMs: 12_000
      })
      await execCommand('git', ['worktree', 'prune'], {
        cwd: primarySubDir,
        timeoutMs: 5_000
      })
    }
    if (existsSync(resolvedWt)) {
      try {
        rmSync(resolvedWt, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
    wt.cleanedUpAt = Date.now()
    removedCount++

    // Remove empty parent `.harbor/worktrees/issue-<N>` container if empty
    const issueContainer = path.dirname(resolvedWt)
    if (
      issueContainer.startsWith(`${worktreesBase}${path.sep}`) &&
      existsSync(issueContainer)
    ) {
      try {
        const remaining = readdirSync(issueContainer).filter(
          (f) => f !== 'HARBOR_TASK_BRIEF.md'
        )
        if (remaining.length === 0) {
          rmSync(issueContainer, { recursive: true, force: true })
        }
      } catch {
        // ignore
      }
    }
  }

  return removedCount
}

export async function sweepExpiredWorktrees(
  rootPath: string | null,
  runs: WorkflowRun[],
  manifest: HarborWorkspaceManifest | null,
  retentionHours: number
): Promise<number> {
  if (!rootPath || !manifest) return 0
  const now = Date.now()
  const ttlMs = Math.max(0, retentionHours) * 3_600_000
  let totalRemoved = 0

  for (const run of runs) {
    if (run.stage !== 'completed' && run.stage !== 'closed_invalid') continue
    const finishedAt = run.completedAt ?? run.updatedAt
    if (now - finishedAt >= ttlMs) {
      totalRemoved += await cleanupRunWorktrees(
        rootPath,
        run,
        manifest,
        run.stage === 'closed_invalid'
      )
    }
  }
  return totalRemoved
}
