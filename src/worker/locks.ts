// Serverless Git Atomic Distributed Task Lock using custom refs (refs/harbor/locks/<issue-key>).
// Uses Git plumbing (hash-object -> mktree -> commit-tree -> atomic non-force git push / update-ref)
// so teammates sharing the root orchestration repo never double-claim the same issue, with ZERO cloud server
// and ZERO leakage onto public issue collection repositories.

import { existsSync } from 'node:fs'
import path from 'node:path'
import type { GitTaskLock } from '../shared/types'
import { execCommand, getMachineIdentity } from './shell'

const LOCK_REF_PREFIX = 'refs/harbor/locks/'

export function sanitizeLockKey(issueKey: string): string {
  return issueKey.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '_')
}

export function lockRefForIssue(issueKey: string): string {
  return `${LOCK_REF_PREFIX}${sanitizeLockKey(issueKey)}`
}

async function hasOriginRemote(repoPath: string): Promise<boolean> {
  if (!existsSync(path.join(repoPath, '.git'))) return false
  const res = await execCommand('git', ['remote', 'get-url', 'origin'], {
    cwd: repoPath,
    timeoutMs: 4_000
  })
  return res.code === 0 && Boolean(res.stdout.trim())
}

/** Creates a detached commit containing lock.json purely in Git's object DB (never touches working tree). */
async function createLockCommitObject(repoPath: string, payload: GitTaskLock): Promise<string | null> {
  const jsonText = JSON.stringify(payload, null, 2)
  const blobRes = await execCommand('git', ['hash-object', '-w', '--stdin'], {
    cwd: repoPath,
    stdin: jsonText,
    timeoutMs: 5_000
  })
  if (blobRes.code !== 0 || !blobRes.stdout.trim()) return null
  const blobSha = blobRes.stdout.trim()

  const treeInput = `100644 blob ${blobSha}\tlock.json\n`
  const treeRes = await execCommand('git', ['mktree'], {
    cwd: repoPath,
    stdin: treeInput,
    timeoutMs: 5_000
  })
  if (treeRes.code !== 0 || !treeRes.stdout.trim()) return null
  const treeSha = treeRes.stdout.trim()

  const commitRes = await execCommand(
    'git',
    ['commit-tree', treeSha, '-m', `harbor-lock:${payload.issueKey}:${payload.holder}`],
    { cwd: repoPath, timeoutMs: 5_000 }
  )
  if (commitRes.code !== 0 || !commitRes.stdout.trim()) return null
  return commitRes.stdout.trim()
}

async function readLockFromCommit(repoPath: string, commitSha: string): Promise<GitTaskLock | null> {
  const showRes = await execCommand('git', ['show', `${commitSha}:lock.json`], {
    cwd: repoPath,
    timeoutMs: 5_000
  })
  if (showRes.code !== 0 || !showRes.stdout.trim()) return null
  try {
    const parsed = JSON.parse(showRes.stdout) as GitTaskLock
    return {
      ...parsed,
      expired: Date.now() > parsed.leaseUntil
    }
  } catch {
    return null
  }
}

export class GitRefLockManager {
  private readonly inMemoryFallback = new Map<string, GitTaskLock>()

  async syncRemoteLocks(repoPath: string): Promise<void> {
    if (!(await hasOriginRemote(repoPath))) return
    await execCommand(
      'git',
      ['fetch', '--prune', 'origin', `+${LOCK_REF_PREFIX}*:${LOCK_REF_PREFIX}*`],
      { cwd: repoPath, timeoutMs: 12_000 }
    )
  }

  async listLocks(repoPath: string | null): Promise<GitTaskLock[]> {
    if (!repoPath || !existsSync(path.join(repoPath, '.git'))) {
      return [...this.inMemoryFallback.values()].map((l) => ({
        ...l,
        expired: Date.now() > l.leaseUntil
      }))
    }

    const res = await execCommand(
      'git',
      ['for-each-ref', '--format=%(refname) %(objectname)', LOCK_REF_PREFIX],
      { cwd: repoPath, timeoutMs: 5_000 }
    )
    if (res.code !== 0 || !res.stdout.trim()) return []

    const locks: GitTaskLock[] = []
    for (const line of res.stdout.trim().split('\n')) {
      const [refName, sha] = line.trim().split(/\s+/)
      if (!refName || !sha) continue
      const lock = await readLockFromCommit(repoPath, sha)
      if (lock) locks.push({ ...lock, refName })
    }
    return locks.sort((a, b) => b.claimedAt - a.claimedAt)
  }

  /**
   * Atomically claims an issue lock. Returns `{ acquired: true, lock }` if won,
   * or `{ acquired: false, existing }` if another developer machine already holds an active lease.
   */
  async tryAcquireLock(
    repoPath: string | null,
    issueKey: string,
    stage: string,
    leaseMinutes = 120,
    holderName?: string
  ): Promise<{ acquired: boolean; lock?: GitTaskLock; existingHolder?: string }> {
    const now = Date.now()
    const machineId = getMachineIdentity()
    const holder = holderName || machineId
    const refName = lockRefForIssue(issueKey)
    const lockPayload: GitTaskLock = {
      issueKey,
      refName,
      holder,
      machineId,
      stage,
      claimedAt: now,
      heartbeatAt: now,
      leaseUntil: now + leaseMinutes * 60_000,
      expired: false
    }

    if (!repoPath || !existsSync(path.join(repoPath, '.git'))) {
      const cur = this.inMemoryFallback.get(issueKey)
      if (cur && cur.leaseUntil > now && cur.machineId !== machineId) {
        return { acquired: false, existingHolder: cur.holder }
      }
      this.inMemoryFallback.set(issueKey, lockPayload)
      return { acquired: true, lock: lockPayload }
    }

    await this.syncRemoteLocks(repoPath)

    // Check existing local/synced lock ref
    const revRes = await execCommand('git', ['rev-parse', '--verify', refName], {
      cwd: repoPath,
      timeoutMs: 4_000
    })
    const existingSha = revRes.code === 0 ? revRes.stdout.trim() : ''
    if (existingSha) {
      const existingLock = await readLockFromCommit(repoPath, existingSha)
      if (existingLock && existingLock.leaseUntil > now && existingLock.machineId !== machineId) {
        return { acquired: false, existingHolder: existingLock.holder }
      }
    }

    const commitSha = await createLockCommitObject(repoPath, lockPayload)
    if (!commitSha) return { acquired: false }

    if (await hasOriginRemote(repoPath)) {
      // Non-force push when creating new lock, or --force-with-lease when taking over expired/own lock!
      const pushArgs = existingSha
        ? ['push', `--force-with-lease=${refName}:${existingSha}`, 'origin', `${commitSha}:${refName}`]
        : ['push', 'origin', `${commitSha}:${refName}`]
      const pushRes = await execCommand('git', pushArgs, { cwd: repoPath, timeoutMs: 12_000 })
      if (pushRes.code !== 0) {
        return { acquired: false, existingHolder: 'remote-contender' }
      }
    }

    // Mirror atomically in local refs
    const updateArgs = existingSha
      ? ['update-ref', refName, commitSha, existingSha]
      : ['update-ref', refName, commitSha, '0000000000000000000000000000000000000000']
    const localRes = await execCommand('git', updateArgs, { cwd: repoPath, timeoutMs: 4_000 })
    if (localRes.code !== 0) {
      return { acquired: false }
    }

    return { acquired: true, lock: lockPayload }
  }

  /**
   * Heartbeat lease renewal for an active run already owned by this machine.
   * Uses `--force-with-lease` so a peer takeover on an expired lock is never clobbered.
   */
  async renewLock(
    repoPath: string | null,
    issueKey: string,
    stage: string,
    leaseMinutes = 120
  ): Promise<boolean> {
    const now = Date.now()
    const machineId = getMachineIdentity()
    const refName = lockRefForIssue(issueKey)

    if (!repoPath || !existsSync(path.join(repoPath, '.git'))) {
      const cur = this.inMemoryFallback.get(issueKey)
      if (!cur || cur.machineId !== machineId) return false
      cur.heartbeatAt = now
      cur.stage = stage
      cur.leaseUntil = now + leaseMinutes * 60_000
      return true
    }

    const revRes = await execCommand('git', ['rev-parse', '--verify', refName], {
      cwd: repoPath,
      timeoutMs: 4_000
    })
    const existingSha = revRes.code === 0 ? revRes.stdout.trim() : ''
    if (!existingSha) return false

    const existingLock = await readLockFromCommit(repoPath, existingSha)
    if (!existingLock || existingLock.machineId !== machineId) return false

    const renewedPayload: GitTaskLock = {
      ...existingLock,
      stage,
      heartbeatAt: now,
      leaseUntil: now + leaseMinutes * 60_000,
      expired: false
    }
    const commitSha = await createLockCommitObject(repoPath, renewedPayload)
    if (!commitSha) return false

    if (await hasOriginRemote(repoPath)) {
      const pushRes = await execCommand(
        'git',
        ['push', `--force-with-lease=${refName}:${existingSha}`, 'origin', `${commitSha}:${refName}`],
        { cwd: repoPath, timeoutMs: 12_000 }
      )
      if (pushRes.code !== 0) return false
    }

    const localRes = await execCommand(
      'git',
      ['update-ref', refName, commitSha, existingSha],
      { cwd: repoPath, timeoutMs: 4_000 }
    )
    return localRes.code === 0
  }

  async releaseLock(repoPath: string | null, issueKey: string): Promise<boolean> {
    const refName = lockRefForIssue(issueKey)
    if (!repoPath || !existsSync(path.join(repoPath, '.git'))) {
      return this.inMemoryFallback.delete(issueKey)
    }
    if (await hasOriginRemote(repoPath)) {
      await execCommand('git', ['push', 'origin', `:${refName}`], {
        cwd: repoPath,
        timeoutMs: 10_000
      })
    }
    const delRes = await execCommand('git', ['update-ref', '-d', refName], {
      cwd: repoPath,
      timeoutMs: 4_000
    })
    return delRes.code === 0
  }

  async reclaimExpiredLocks(repoPath: string | null): Promise<number> {
    const locks = await this.listLocks(repoPath)
    let reclaimed = 0
    const now = Date.now()
    for (const lock of locks) {
      if (lock.leaseUntil < now) {
        const ok = await this.releaseLock(repoPath, lock.issueKey)
        if (ok) reclaimed++
      }
    }
    return reclaimed
  }
}
