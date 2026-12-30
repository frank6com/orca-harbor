// Pluggable Open-Source Adapters for Issue Sources (GitHub, GitLab, Gitea, Jira, ZenTao/禅道)
// and Code Hosting / PR / Release Pipelines (GitHub, GitLab, Gitea), plus Dual-Track Public Leak Guard.

import type {
  CiCheckStatus,
  CodeHostKind,
  ExternalIssue,
  IssueSourceConfig,
  LinkedPrItem,
  ReleaseLevel,
  SubRepoConfig
} from '../shared/types'
import { execCommand } from './shell'

/**
 * Dual-Track Leak Sanitizer:
 * Strips private repository names, local filesystem paths, tokens, and internal PR references
 * before posting any reply to a public issue collection repository.
 */
export function sanitizePublicReply(
  draft: string,
  privateSubRepos: SubRepoConfig[],
  rootWorkspacePath?: string | null
): string {
  let out = draft
  // Strip local absolute paths
  if (rootWorkspacePath) {
    out = out.split(rootWorkspacePath).join('<workspace>')
  }
  out = out.replace(/\/(?:Users|Volumes|home|var|private|opt)\/[^\s)`'"]+/g, '<internal-path>')
  out = out.replace(/[A-Za-z]:\\[^\s)`'"]+/g, '<internal-path>')
  // Strip private sub-repo slugs and clone URLs
  for (const sub of privateSubRepos) {
    if (sub.remoteSlug) {
      out = out.split(sub.remoteSlug).join('<internal-module>')
    }
    if (sub.cloneUrl) {
      out = out.split(sub.cloneUrl).join('<internal-repo>')
    }
  }
  // Strip accidental bearer/API tokens
  out = out.replace(/\b(?:ghp|gho|github_pat|glpat|xoxb|xoxp)_[A-Za-z0-9_]+\b/g, '<redacted-token>')
  return out.trim()
}

export function computeNextSemverTag(latestTag: string, level: ReleaseLevel): string | null {
  if (level === 'none') return null
  const match = latestTag.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/)
  const major = match ? Number.parseInt(match[1], 10) : 0
  const minor = match ? Number.parseInt(match[2], 10) : 1
  const patch = match ? Number.parseInt(match[3], 10) : 0
  if (level === 'major') return `v${major + 1}.0.0`
  if (level === 'minor') return `v${major}.${minor + 1}.0`
  return `v${major}.${minor}.${patch + 1}`
}

export interface DetailedIssueFetchResult {
  ok: boolean
  issues: ExternalIssue[]
  authRequired: boolean
  httpStatus?: number
  errorMessage?: string
}

export interface IssueTrackerAdapter {
  fetchOpenIssues(source: IssueSourceConfig, token?: string | null): Promise<ExternalIssue[]>
  fetchOpenIssuesDetailed(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<DetailedIssueFetchResult>
  createIssue(
    source: IssueSourceConfig,
    title: string,
    body: string,
    token?: string | null
  ): Promise<{ ok: boolean; issue?: ExternalIssue; error?: string }>
  postIssueComment(
    source: IssueSourceConfig,
    issueNumber: number | string,
    body: string,
    token?: string | null
  ): Promise<boolean>
  addIssueLabels(
    source: IssueSourceConfig,
    issueNumber: number | string,
    labels: string[],
    token?: string | null
  ): Promise<boolean>
  closeIssue(
    source: IssueSourceConfig,
    issueNumber: number | string,
    comment?: string,
    token?: string | null
  ): Promise<boolean>
}

export class UnifiedIssueTrackerAdapter implements IssueTrackerAdapter {
  async fetchOpenIssues(source: IssueSourceConfig, token?: string | null): Promise<ExternalIssue[]> {
    const res = await this.fetchOpenIssuesDetailed(source, token)
    return res.issues
  }

  async fetchOpenIssuesDetailed(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<DetailedIssueFetchResult> {
    try {
      switch (source.provider) {
        case 'github':
          return await this.fetchGithubIssuesDetailed(source, token)
        case 'gitlab':
          return { ok: true, issues: await this.fetchGitlabIssues(source, token), authRequired: false }
        case 'gitea':
          return { ok: true, issues: await this.fetchGiteaIssues(source, token), authRequired: false }
        case 'jira':
          return { ok: true, issues: await this.fetchJiraIssues(source, token), authRequired: false }
        case 'zentao':
          return { ok: true, issues: await this.fetchZentaoIssues(source, token), authRequired: false }
      }
    } catch (err) {
      return {
        ok: false,
        issues: [],
        authRequired: false,
        errorMessage: String(err)
      }
    }
  }

  async createIssue(
    source: IssueSourceConfig,
    title: string,
    body: string,
    token?: string | null
  ): Promise<{ ok: boolean; issue?: ExternalIssue; error?: string }> {
    if (source.provider !== 'github') {
      return { ok: false, error: `Remote issue creation for ${source.provider} requires web tracker` }
    }
    if (!token && !source.baseUrl) {
      const ghRes = await execCommand(
        'gh',
        ['issue', 'create', '--repo', source.repoOrProject, '--title', title, '--body', body],
        { timeoutMs: 15_000 }
      )
      if (ghRes.code === 0 && ghRes.stdout.trim()) {
        const url = ghRes.stdout.trim().split('\n').pop() ?? ''
        const numMatch = url.match(/\/issues\/(\d+)/)
        const num = numMatch ? Number(numMatch[1]) : Date.now() % 10000
        return {
          ok: true,
          issue: {
            key: `github:${source.repoOrProject}#${num}`,
            number: num,
            title,
            body,
            author: 'maintainer',
            labels: [],
            assignees: [],
            state: 'open',
            url,
            provider: 'github',
            repoOrProject: source.repoOrProject,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
        }
      }
    }
    if (!token) {
      return { ok: false, error: '需要配置 GitHub Token 才能直接在远端仓库创建 Issue' }
    }
    const apiBase = source.baseUrl
      ? `${source.baseUrl.replace(/\/+$/, '')}/api/v3`
      : 'https://api.github.com'
    const resp = await fetch(`${apiBase}/repos/${source.repoOrProject}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'Orca-Harbor-Plugin'
      },
      body: JSON.stringify({ title, body })
    })
    if (!resp.ok) {
      return { ok: false, error: `GitHub API HTTP ${resp.status}` }
    }
    const it = (await resp.json()) as Record<string, unknown>
    return {
      ok: true,
      issue: {
        key: `github:${source.repoOrProject}#${String(it.number)}`,
        number: Number(it.number),
        title: String(it.title ?? title),
        body: String(it.body ?? body),
        author: String((it.user as { login?: string } | undefined)?.login ?? 'maintainer'),
        labels: [],
        assignees: [],
        state: 'open',
        url: String(it.html_url ?? ''),
        provider: 'github',
        repoOrProject: source.repoOrProject,
        createdAt: String(it.created_at ?? new Date().toISOString()),
        updatedAt: String(it.updated_at ?? new Date().toISOString())
      }
    }
  }

  private async fetchGithubIssuesDetailed(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<DetailedIssueFetchResult> {
    // Prefer local authenticated `gh` CLI first (zero manual token setup needed if user signed into gh)
    if (!token && !source.baseUrl) {
      const ghRes = await execCommand(
        'gh',
        [
          'issue',
          'list',
          '--repo',
          source.repoOrProject,
          '--state',
          'open',
          '--limit',
          '25',
          '--json',
          'number,title,body,author,labels,assignees,url,createdAt,updatedAt'
        ],
        { timeoutMs: 15_000 }
      )
      if (ghRes.code === 0 && ghRes.stdout.trim()) {
        try {
          const items = JSON.parse(ghRes.stdout) as Array<{
            number: number
            title: string
            body: string
            author?: { login?: string }
            labels?: Array<{ name: string }>
            assignees?: Array<{ login: string }>
            url: string
            createdAt: string
            updatedAt: string
          }>
          return {
            ok: true,
            authRequired: false,
            issues: this.filterIssues(
              source,
              items.map((it) => ({
                key: `github:${source.repoOrProject}#${it.number}`,
                number: it.number,
                title: it.title,
                body: it.body ?? '',
                author: it.author?.login ?? 'unknown',
                labels: (it.labels ?? []).map((l) => l.name),
                assignees: (it.assignees ?? []).map((a) => a.login),
                state: 'open' as const,
                url: it.url,
                provider: 'github' as const,
                repoOrProject: source.repoOrProject,
                createdAt: it.createdAt,
                updatedAt: it.updatedAt
              }))
            )
          }
        } catch {
          // Fall through to REST API
        }
      }
    }

    const apiBase = source.baseUrl
      ? `${source.baseUrl.replace(/\/+$/, '')}/api/v3`
      : 'https://api.github.com'
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Orca-Harbor-Plugin'
    }
    if (token) headers.Authorization = `Bearer ${token}`
    const resp = await fetch(`${apiBase}/repos/${source.repoOrProject}/issues?state=open&per_page=25`, {
      headers
    })
    if (!resp.ok) {
      const authLikely = resp.status === 401 || resp.status === 403 || (resp.status === 404 && !token)
      return {
        ok: false,
        issues: [],
        authRequired: authLikely,
        httpStatus: resp.status,
        errorMessage: authLikely
          ? `仓库 ${source.repoOrProject} 需要 GitHub 访问令牌（私有仓或未登录 gh CLI）`
          : `GitHub API 返回 HTTP ${resp.status}（请核对仓库路径 ${source.repoOrProject} 与令牌权限）`
      }
    }
    const raw = (await resp.json()) as Array<Record<string, unknown>>
    const issues: ExternalIssue[] = raw
      .filter((it) => !it.pull_request)
      .map((it) => ({
        key: `github:${source.repoOrProject}#${String(it.number)}`,
        number: Number(it.number),
        title: String(it.title ?? ''),
        body: String(it.body ?? ''),
        author: String((it.user as { login?: string } | undefined)?.login ?? 'unknown'),
        labels: Array.isArray(it.labels)
          ? it.labels.map((l) => String((l as { name?: string }).name ?? l))
          : [],
        assignees: Array.isArray(it.assignees)
          ? it.assignees.map((a) => String((a as { login?: string }).login ?? ''))
          : [],
        state: 'open',
        url: String(it.html_url ?? ''),
        provider: 'github',
        repoOrProject: source.repoOrProject,
        createdAt: String(it.created_at ?? ''),
        updatedAt: String(it.updated_at ?? '')
      }))
    return {
      ok: true,
      authRequired: false,
      issues: this.filterIssues(source, issues)
    }
  }

  private async fetchGitlabIssues(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<ExternalIssue[]> {
    const base = (source.baseUrl || 'https://gitlab.com').replace(/\/+$/, '')
    const encoded = encodeURIComponent(source.repoOrProject)
    const headers: Record<string, string> = {}
    if (token) headers['PRIVATE-TOKEN'] = token
    const resp = await fetch(`${base}/api/v4/projects/${encoded}/issues?state=opened&per_page=25`, {
      headers
    })
    if (!resp.ok) return []
    const raw = (await resp.json()) as Array<Record<string, unknown>>
    return this.filterIssues(
      source,
      raw.map((it) => ({
        key: `gitlab:${source.repoOrProject}#${String(it.iid)}`,
        number: Number(it.iid),
        title: String(it.title ?? ''),
        body: String(it.description ?? ''),
        author: String((it.author as { username?: string } | undefined)?.username ?? 'unknown'),
        labels: Array.isArray(it.labels) ? it.labels.map(String) : [],
        assignees: Array.isArray(it.assignees)
          ? it.assignees.map((a) => String((a as { username?: string }).username ?? ''))
          : [],
        state: 'open',
        url: String(it.web_url ?? ''),
        provider: 'gitlab',
        repoOrProject: source.repoOrProject,
        createdAt: String(it.created_at ?? ''),
        updatedAt: String(it.updated_at ?? '')
      }))
    )
  }

  private async fetchGiteaIssues(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<ExternalIssue[]> {
    const base = (source.baseUrl || 'https://gitea.com').replace(/\/+$/, '')
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) headers.Authorization = `token ${token}`
    const resp = await fetch(
      `${base}/api/v1/repos/${source.repoOrProject}/issues?state=open&type=issues&limit=25`,
      { headers }
    )
    if (!resp.ok) return []
    const raw = (await resp.json()) as Array<Record<string, unknown>>
    return this.filterIssues(
      source,
      raw.map((it) => ({
        key: `gitea:${source.repoOrProject}#${String(it.number)}`,
        number: Number(it.number),
        title: String(it.title ?? ''),
        body: String(it.body ?? ''),
        author: String((it.user as { login?: string } | undefined)?.login ?? 'unknown'),
        labels: Array.isArray(it.labels)
          ? it.labels.map((l) => String((l as { name?: string }).name ?? ''))
          : [],
        assignees: Array.isArray(it.assignees)
          ? it.assignees.map((a) => String((a as { login?: string }).login ?? ''))
          : [],
        state: 'open',
        url: String(it.html_url ?? ''),
        provider: 'gitea',
        repoOrProject: source.repoOrProject,
        createdAt: String(it.created_at ?? ''),
        updatedAt: String(it.updated_at ?? '')
      }))
    )
  }

  private async fetchJiraIssues(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<ExternalIssue[]> {
    if (!source.baseUrl) return []
    const base = source.baseUrl.replace(/\/+$/, '')
    const jql = encodeURIComponent(
      `project = "${source.repoOrProject}" AND statusCategory != Done ORDER BY created DESC`
    )
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) {
      headers.Authorization = token.includes(':')
        ? `Basic ${Buffer.from(token).toString('base64')}`
        : `Bearer ${token}`
    }
    const resp = await fetch(`${base}/rest/api/3/search?jql=${jql}&maxResults=25`, { headers })
    if (!resp.ok) return []
    const data = (await resp.json()) as { issues?: Array<Record<string, unknown>> }
    return (data.issues ?? []).map((it) => {
      const fields = (it.fields ?? {}) as Record<string, unknown>
      const issueKey = String(it.key ?? '')
      return {
        key: `jira:${issueKey}`,
        number: issueKey,
        title: String(fields.summary ?? ''),
        body: typeof fields.description === 'string' ? fields.description : JSON.stringify(fields.description ?? ''),
        author: String((fields.reporter as { displayName?: string } | undefined)?.displayName ?? 'unknown'),
        labels: Array.isArray(fields.labels) ? fields.labels.map(String) : [],
        assignees: fields.assignee
          ? [String((fields.assignee as { displayName?: string }).displayName ?? '')]
          : [],
        state: 'open',
        url: `${base}/browse/${issueKey}`,
        provider: 'jira',
        repoOrProject: source.repoOrProject,
        createdAt: String(fields.created ?? ''),
        updatedAt: String(fields.updated ?? '')
      }
    })
  }

  private async fetchZentaoIssues(
    source: IssueSourceConfig,
    token?: string | null
  ): Promise<ExternalIssue[]> {
    if (!source.baseUrl) return []
    const base = source.baseUrl.replace(/\/+$/, '')
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) headers.Token = token
    const resp = await fetch(`${base}/api.php/v1/products/${source.repoOrProject}/bugs?limit=25`, {
      headers
    })
    if (!resp.ok) return []
    const data = (await resp.json()) as { bugs?: Array<Record<string, unknown>> }
    return (data.bugs ?? [])
      .filter((b) => b.status === 'active')
      .map((b) => ({
        key: `zentao:${source.repoOrProject}#${String(b.id)}`,
        number: Number(b.id),
        title: String(b.title ?? ''),
        body: String(b.steps ?? ''),
        author: String(b.openedBy ?? 'unknown'),
        labels: b.severity ? [`S${String(b.severity)}`] : [],
        assignees: b.assignedTo ? [String(b.assignedTo)] : [],
        state: 'open',
        url: `${base}/bug-view-${String(b.id)}.html`,
        provider: 'zentao',
        repoOrProject: source.repoOrProject,
        createdAt: String(b.openedDate ?? ''),
        updatedAt: String(b.lastEditedDate ?? b.openedDate ?? '')
      }))
  }

  private filterIssues(source: IssueSourceConfig, issues: ExternalIssue[]): ExternalIssue[] {
    const reqLabels = source.filterLabels?.filter(Boolean) ?? []
    const excLabels = new Set((source.excludeLabels ?? []).map((l) => l.toLowerCase()))
    return issues.filter((issue) => {
      const lower = new Set(issue.labels.map((l) => l.toLowerCase()))
      for (const ex of excLabels) {
        if (lower.has(ex)) return false
      }
      if (reqLabels.length > 0) {
        return reqLabels.every((req) => lower.has(req.toLowerCase()))
      }
      return true
    })
  }

  async postIssueComment(
    source: IssueSourceConfig,
    issueNumber: number | string,
    body: string,
    token?: string | null
  ): Promise<boolean> {
    if (source.provider === 'github' && !token && !source.baseUrl) {
      const res = await execCommand(
        'gh',
        ['issue', 'comment', String(issueNumber), '--repo', source.repoOrProject, '--body', body],
        { timeoutMs: 15_000 }
      )
      if (res.code === 0) return true
    }
    if (source.provider === 'github') {
      const apiBase = source.baseUrl
        ? `${source.baseUrl.replace(/\/+$/, '')}/api/v3`
        : 'https://api.github.com'
      const resp = await fetch(
        `${apiBase}/repos/${source.repoOrProject}/issues/${String(issueNumber)}/comments`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ body })
        }
      )
      return resp.ok
    }
    if (source.provider === 'gitlab') {
      const base = (source.baseUrl || 'https://gitlab.com').replace(/\/+$/, '')
      const resp = await fetch(
        `${base}/api/v4/projects/${encodeURIComponent(source.repoOrProject)}/issues/${String(issueNumber)}/notes`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'PRIVATE-TOKEN': token } : {})
          },
          body: JSON.stringify({ body })
        }
      )
      return resp.ok
    }
    if (source.provider === 'gitea') {
      const base = (source.baseUrl || 'https://gitea.com').replace(/\/+$/, '')
      const resp = await fetch(
        `${base}/api/v1/repos/${source.repoOrProject}/issues/${String(issueNumber)}/comments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `token ${token}` } : {})
          },
          body: JSON.stringify({ body })
        }
      )
      return resp.ok
    }
    return false
  }

  async addIssueLabels(
    source: IssueSourceConfig,
    issueNumber: number | string,
    labels: string[],
    token?: string | null
  ): Promise<boolean> {
    if (labels.length === 0) return true
    if (source.provider === 'github' && !token && !source.baseUrl) {
      const res = await execCommand(
        'gh',
        [
          'issue',
          'edit',
          String(issueNumber),
          '--repo',
          source.repoOrProject,
          '--add-label',
          labels.join(',')
        ],
        { timeoutMs: 15_000 }
      )
      if (res.code === 0) return true
    }
    if (source.provider === 'github' && token) {
      const apiBase = source.baseUrl
        ? `${source.baseUrl.replace(/\/+$/, '')}/api/v3`
        : 'https://api.github.com'
      const resp = await fetch(
        `${apiBase}/repos/${source.repoOrProject}/issues/${String(issueNumber)}/labels`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ labels })
        }
      )
      return resp.ok
    }
    if (source.provider === 'gitlab' && token) {
      const base = (source.baseUrl || 'https://gitlab.com').replace(/\/+$/, '')
      const resp = await fetch(
        `${base}/api/v4/projects/${encodeURIComponent(source.repoOrProject)}/issues/${String(issueNumber)}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'PRIVATE-TOKEN': token
          },
          body: JSON.stringify({ add_labels: labels.join(',') })
        }
      )
      return resp.ok
    }
    return false
  }

  async closeIssue(
    source: IssueSourceConfig,
    issueNumber: number | string,
    comment?: string,
    token?: string | null
  ): Promise<boolean> {
    if (comment) {
      await this.postIssueComment(source, issueNumber, comment, token)
    }
    if (source.provider === 'github' && !token && !source.baseUrl) {
      const res = await execCommand(
        'gh',
        ['issue', 'close', String(issueNumber), '--repo', source.repoOrProject],
        { timeoutMs: 15_000 }
      )
      if (res.code === 0) return true
    }
    if (source.provider === 'github') {
      const apiBase = source.baseUrl
        ? `${source.baseUrl.replace(/\/+$/, '')}/api/v3`
        : 'https://api.github.com'
      const resp = await fetch(
        `${apiBase}/repos/${source.repoOrProject}/issues/${String(issueNumber)}`,
        {
          method: 'PATCH',
          headers: {
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ state: 'closed' })
        }
      )
      return resp.ok
    }
    if (source.provider === 'gitlab') {
      const base = (source.baseUrl || 'https://gitlab.com').replace(/\/+$/, '')
      const resp = await fetch(
        `${base}/api/v4/projects/${encodeURIComponent(source.repoOrProject)}/issues/${String(issueNumber)}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'PRIVATE-TOKEN': token } : {})
          },
          body: JSON.stringify({ state_event: 'close' })
        }
      )
      return resp.ok
    }
    if (source.provider === 'gitea') {
      const base = (source.baseUrl || 'https://gitea.com').replace(/\/+$/, '')
      const resp = await fetch(
        `${base}/api/v1/repos/${source.repoOrProject}/issues/${String(issueNumber)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `token ${token}` } : {})
          },
          body: JSON.stringify({ state: 'closed' })
        }
      )
      return resp.ok
    }
    return false
  }
}

export class UnifiedCodeHostAdapter {
  /** Auto-stages and commits any uncommitted agent changes inside an isolated worktree before pushing. */
  async ensureWorktreeCommitted(worktreeDir: string, commitMessage: string): Promise<void> {
    const statusRes = await execCommand('git', ['status', '--porcelain'], {
      cwd: worktreeDir,
      timeoutMs: 5_000
    })
    if (statusRes.code === 0 && statusRes.stdout.trim()) {
      await execCommand('git', ['add', '-A'], { cwd: worktreeDir, timeoutMs: 8_000 })
      await execCommand('git', ['commit', '-m', commitMessage], {
        cwd: worktreeDir,
        timeoutMs: 10_000
      })
    }
  }

  async createOrFindPullRequest(
    sub: SubRepoConfig,
    worktreeDir: string,
    branch: string,
    title: string,
    body: string,
    token?: string | null
  ): Promise<LinkedPrItem | null> {
    const baseBranch = sub.defaultBranch || 'main'
    await this.ensureWorktreeCommitted(worktreeDir, title)

    // Push branch first
    const pushRes = await execCommand('git', ['push', '-u', 'origin', branch], {
      cwd: worktreeDir,
      timeoutMs: 30_000
    })

    // 1. GitHub via local `gh` CLI when no explicit PAT override is set
    if (sub.provider === 'github' && !token && !sub.baseUrl) {
      await execCommand(
        'gh',
        [
          'pr',
          'create',
          '--repo',
          sub.remoteSlug,
          '--head',
          branch,
          '--base',
          baseBranch,
          '--title',
          title,
          '--body',
          body
        ],
        { cwd: worktreeDir, timeoutMs: 20_000 }
      )
      const viewRes = await execCommand(
        'gh',
        [
          'pr',
          'view',
          branch,
          '--repo',
          sub.remoteSlug,
          '--json',
          'number,title,url,state,mergeable,statusCheckRollup'
        ],
        { cwd: worktreeDir, timeoutMs: 15_000 }
      )
      if (viewRes.code === 0 && viewRes.stdout.trim()) {
        const pr = JSON.parse(viewRes.stdout) as {
          number: number
          title: string
          url: string
          state: string
          mergeable: string
          statusCheckRollup?: Array<{ conclusion?: string; status?: string }>
        }
        return {
          subRepoId: sub.id,
          subRepoName: sub.name,
          provider: sub.provider,
          remoteSlug: sub.remoteSlug,
          prNumber: pr.number,
          title: pr.title || title,
          branch,
          baseBranch,
          url: pr.url,
          worktreePath: worktreeDir,
          ciStatus: summarizeGithubChecks(pr.statusCheckRollup),
          mergeable: pr.mergeable !== 'CONFLICTING',
          state: pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : 'open'
        }
      }
    }

    // 2. GitHub via REST API (PAT or GitHub Enterprise baseUrl)
    if (sub.provider === 'github' && token && pushRes.code === 0) {
      const apiBase = sub.baseUrl
        ? `${sub.baseUrl.replace(/\/+$/, '')}/api/v3`
        : 'https://api.github.com'
      const owner = sub.remoteSlug.split('/')[0] ?? ''
      const headers = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'Orca-Harbor-Plugin'
      }
      let prObj: Record<string, unknown> | null = null
      const createResp = await fetch(`${apiBase}/repos/${sub.remoteSlug}/pulls`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title, head: branch, base: baseBranch, body })
      })
      if (createResp.ok) {
        prObj = (await createResp.json()) as Record<string, unknown>
      } else {
        const listResp = await fetch(
          `${apiBase}/repos/${sub.remoteSlug}/pulls?state=open&head=${encodeURIComponent(
            `${owner}:${branch}`
          )}`,
          { headers }
        )
        if (listResp.ok) {
          const arr = (await listResp.json()) as Array<Record<string, unknown>>
          prObj = arr[0] ?? null
        }
      }
      if (prObj && typeof prObj.number === 'number') {
        return {
          subRepoId: sub.id,
          subRepoName: sub.name,
          provider: 'github',
          remoteSlug: sub.remoteSlug,
          prNumber: prObj.number,
          title: String(prObj.title ?? title),
          branch,
          baseBranch,
          url: String(prObj.html_url ?? ''),
          worktreePath: worktreeDir,
          ciStatus: 'unknown',
          mergeable: prObj.mergeable !== false,
          state: prObj.merged_at ? 'merged' : prObj.state === 'closed' ? 'closed' : 'open'
        }
      }
    }

    // 3. GitLab via REST API or `glab` CLI
    if (sub.provider === 'gitlab' && pushRes.code === 0) {
      if (token) {
        const base = (sub.baseUrl || 'https://gitlab.com').replace(/\/+$/, '')
        const encoded = encodeURIComponent(sub.remoteSlug)
        const headers = { 'Content-Type': 'application/json', 'PRIVATE-TOKEN': token }
        let mr: Record<string, unknown> | null = null
        const createResp = await fetch(`${base}/api/v4/projects/${encoded}/merge_requests`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            source_branch: branch,
            target_branch: baseBranch,
            title,
            description: body
          })
        })
        if (createResp.ok) {
          mr = (await createResp.json()) as Record<string, unknown>
        } else {
          const listResp = await fetch(
            `${base}/api/v4/projects/${encoded}/merge_requests?state=opened&source_branch=${encodeURIComponent(
              branch
            )}`,
            { headers }
          )
          if (listResp.ok) {
            const arr = (await listResp.json()) as Array<Record<string, unknown>>
            mr = arr[0] ?? null
          }
        }
        if (mr && typeof mr.iid === 'number') {
          return {
            subRepoId: sub.id,
            subRepoName: sub.name,
            provider: 'gitlab',
            remoteSlug: sub.remoteSlug,
            prNumber: mr.iid,
            title: String(mr.title ?? title),
            branch,
            baseBranch,
            url: String(mr.web_url ?? ''),
            worktreePath: worktreeDir,
            ciStatus: 'unknown',
            mergeable: mr.has_conflicts !== true,
            state: mr.state === 'merged' ? 'merged' : mr.state === 'closed' ? 'closed' : 'open'
          }
        }
      } else {
        const glabRes = await execCommand(
          'glab',
          [
            'mr',
            'create',
            '--repo',
            sub.remoteSlug,
            '--source-branch',
            branch,
            '--target-branch',
            baseBranch,
            '--title',
            title,
            '--description',
            body,
            '--yes'
          ],
          { cwd: worktreeDir, timeoutMs: 20_000 }
        )
        if (glabRes.code === 0) {
          const url = glabRes.stdout.trim().split('\n').pop() ?? ''
          const iidMatch = url.match(/merge_requests\/(\d+)/)
          return {
            subRepoId: sub.id,
            subRepoName: sub.name,
            provider: 'gitlab',
            remoteSlug: sub.remoteSlug,
            prNumber: iidMatch ? Number(iidMatch[1]) : 1,
            title,
            branch,
            baseBranch,
            url,
            worktreePath: worktreeDir,
            ciStatus: 'unknown',
            mergeable: true,
            state: 'open'
          }
        }
      }
    }

    // 4. Gitea via REST API
    if (sub.provider === 'gitea' && token && pushRes.code === 0) {
      const base = (sub.baseUrl || 'https://gitea.com').replace(/\/+$/, '')
      const headers = {
        Accept: 'application/json',
        Authorization: `token ${token}`,
        'Content-Type': 'application/json'
      }
      const createResp = await fetch(`${base}/api/v1/repos/${sub.remoteSlug}/pulls`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title, head: branch, base: baseBranch, body })
      })
      if (createResp.ok) {
        const pr = (await createResp.json()) as Record<string, unknown>
        if (typeof pr.number === 'number') {
          return {
            subRepoId: sub.id,
            subRepoName: sub.name,
            provider: 'gitea',
            remoteSlug: sub.remoteSlug,
            prNumber: pr.number,
            title: String(pr.title ?? title),
            branch,
            baseBranch,
            url: String(pr.html_url ?? ''),
            worktreePath: worktreeDir,
            ciStatus: 'unknown',
            mergeable: pr.mergeable !== false,
            state: pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : 'open'
          }
        }
      }
    }

    return null
  }

  async refreshPrStatus(item: LinkedPrItem, sub: SubRepoConfig): Promise<LinkedPrItem> {
    if (sub.provider === 'github' && !sub.baseUrl) {
      const res = await execCommand(
        'gh',
        [
          'pr',
          'view',
          String(item.prNumber),
          '--repo',
          sub.remoteSlug,
          '--json',
          'state,mergeable,statusCheckRollup'
        ],
        { timeoutMs: 12_000 }
      )
      if (res.code === 0 && res.stdout.trim()) {
        try {
          const data = JSON.parse(res.stdout) as {
            state: string
            mergeable: string
            statusCheckRollup?: Array<{ conclusion?: string; status?: string }>
          }
          return {
            ...item,
            ciStatus: summarizeGithubChecks(data.statusCheckRollup),
            mergeable: data.mergeable !== 'CONFLICTING',
            state:
              data.state === 'MERGED' ? 'merged' : data.state === 'CLOSED' ? 'closed' : 'open'
          }
        } catch {
          return item
        }
      }
    }
    return item
  }

  async mergePullRequest(
    item: LinkedPrItem,
    strategy: 'squash' | 'merge' | 'rebase',
    token?: string | null
  ): Promise<{ ok: boolean; error?: string }> {
    if (item.provider === 'github' && !token) {
      const flag =
        strategy === 'rebase' ? '--rebase' : strategy === 'merge' ? '--merge' : '--squash'
      const res = await execCommand(
        'gh',
        ['pr', 'merge', String(item.prNumber), '--repo', item.remoteSlug, flag, '--delete-branch'],
        { timeoutMs: 25_000 }
      )
      if (res.code === 0) return { ok: true }
      return { ok: false, error: res.stderr.trim() || 'gh pr merge failed' }
    }
    if (item.provider === 'github' && token) {
      const resp = await fetch(
        `https://api.github.com/repos/${item.remoteSlug}/pulls/${item.prNumber}/merge`,
        {
          method: 'PUT',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ merge_method: strategy })
        }
      )
      if (resp.ok) return { ok: true }
      return { ok: false, error: `HTTP ${resp.status}` }
    }
    if (item.provider === 'gitlab') {
      if (token) {
        const resp = await fetch(
          `https://gitlab.com/api/v4/projects/${encodeURIComponent(
            item.remoteSlug
          )}/merge_requests/${item.prNumber}/merge`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'PRIVATE-TOKEN': token
            },
            body: JSON.stringify({ squash: strategy === 'squash' })
          }
        )
        return resp.ok ? { ok: true } : { ok: false, error: `HTTP ${resp.status}` }
      }
      const res = await execCommand(
        'glab',
        ['mr', 'merge', String(item.prNumber), '--repo', item.remoteSlug, '--yes'],
        { timeoutMs: 25_000 }
      )
      return res.code === 0 ? { ok: true } : { ok: false, error: res.stderr.trim() }
    }
    if (item.provider === 'gitea' && token) {
      const resp = await fetch(
        `https://gitea.com/api/v1/repos/${item.remoteSlug}/pulls/${item.prNumber}/merge`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `token ${token}`
          },
          body: JSON.stringify({ Do: strategy })
        }
      )
      return resp.ok ? { ok: true } : { ok: false, error: `HTTP ${resp.status}` }
    }
    return { ok: false, error: `Unsupported automatic merge for ${item.provider}` }
  }

  async publishReleaseTagAndTriggerActions(
    sub: SubRepoConfig,
    localRepoPath: string,
    releaseLevel: ReleaseLevel,
    workflowsToTrigger: string[],
    releaseNotes: string
  ): Promise<{ tagCreated?: string; triggeredWorkflows: string[] }> {
    const triggeredWorkflows: string[] = []
    let tagCreated: string | undefined

    if (releaseLevel !== 'none') {
      await execCommand('git', ['fetch', '--tags', 'origin'], {
        cwd: localRepoPath,
        timeoutMs: 15_000
      })
      const tagRes = await execCommand('git', ['describe', '--tags', '--abbrev=0'], {
        cwd: localRepoPath,
        timeoutMs: 5_000
      })
      const currentTag = tagRes.code === 0 && tagRes.stdout.trim() ? tagRes.stdout.trim() : 'v0.0.0'
      const nextTag = computeNextSemverTag(currentTag, releaseLevel)
      if (nextTag) {
        const mkTag = await execCommand('git', ['tag', '-a', nextTag, '-m', releaseNotes], {
          cwd: localRepoPath,
          timeoutMs: 5_000
        })
        if (mkTag.code === 0) {
          const pushTag = await execCommand('git', ['push', 'origin', nextTag], {
            cwd: localRepoPath,
            timeoutMs: 20_000
          })
          if (pushTag.code === 0) {
            tagCreated = nextTag
            if (sub.provider === 'github') {
              await execCommand(
                'gh',
                [
                  'release',
                  'create',
                  nextTag,
                  '--repo',
                  sub.remoteSlug,
                  '--title',
                  nextTag,
                  '--notes',
                  releaseNotes
                ],
                { cwd: localRepoPath, timeoutMs: 20_000 }
              )
            }
          }
        }
      }
    }

    for (const wf of workflowsToTrigger) {
      if (!wf.trim()) continue
      if (sub.provider === 'github') {
        const wfRes = await execCommand(
          'gh',
          ['workflow', 'run', wf.trim(), '--repo', sub.remoteSlug],
          { cwd: localRepoPath, timeoutMs: 15_000 }
        )
        if (wfRes.code === 0) triggeredWorkflows.push(wf.trim())
      }
    }

    return { tagCreated, triggeredWorkflows }
  }
}

function summarizeGithubChecks(
  rollup?: Array<{ conclusion?: string; status?: string }>
): CiCheckStatus {
  if (!Array.isArray(rollup) || rollup.length === 0) return 'success'
  let hasPending = false
  for (const check of rollup) {
    const conc = (check.conclusion ?? '').toUpperCase()
    const status = (check.status ?? '').toUpperCase()
    if (conc === 'FAILURE' || conc === 'TIMED_OUT' || conc === 'CANCELLED') return 'failure'
    if (status && status !== 'COMPLETED') hasPending = true
  }
  return hasPending ? 'pending' : 'success'
}
