// Intelligent Multi-Repo Project Auto-Discovery Engine.
// Inspects an opened root workspace directory to detect:
// 1. Existing `.harbor/workspace.yaml` configuration (if already initialized)
// 2. Root Git remote identity (GitHub / GitLab / Gitea owner, slug, branch, VERSION/tag)
// 3. Existing multi-repo manifests (`workspace.manifest.yaml`, `.gitmodules`)
// 4. Nested sub-repository Git checkouts up to 3 directory levels deep
// 5. Existing engineering assets (`sops/*.md`, `.agents/skills/*`, `AGENTS.md`, `CLAUDE.md`)

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CodeHostKind, SubRepoConfig } from '../shared/types'
import { parseYamlOrJson } from '../shared/yaml-lite'
import { execCommand } from './shell'

export interface ParsedGitRemote {
  provider: CodeHostKind
  host: string
  baseUrl?: string
  owner: string
  repoName: string
  slug: string
  cloneUrl: string
}

export interface DiscoveredSubRepoCandidate {
  id: string
  name: string
  relativePath: string
  roleDescription?: string
  provider: CodeHostKind
  remoteSlug: string
  cloneUrl: string
  baseUrl?: string
  defaultBranch: string
  cloned: boolean
  source: 'manifest' | 'gitmodules' | 'filesystem'
  dependsOn: string[]
}

export interface DiscoveredWorkspaceAssets {
  manifestFile: string | null
  versionFile: string | null
  detectedVersion: string | null
  sopFiles: string[]
  skillNames: string[]
  agentDocFiles: string[]
}

export interface ProjectDiscoveryReport {
  rootPath: string
  isHomeDir: boolean
  suggestedProjectName: string
  rootGitInitialized: boolean
  rootBranch: string
  rootRemote: ParsedGitRemote | null
  suggestedIssueProvider: 'github' | 'gitlab' | 'gitea'
  suggestedIssueRepo: string
  subRepoCandidates: DiscoveredSubRepoCandidate[]
  assets: DiscoveredWorkspaceAssets
}

const SKIP_SCAN_DIRS = new Set([
  '.git',
  '.harbor',
  '.orca',
  '.agents',
  '.claude',
  '.gemini',
  '.local',
  '.vscode',
  '.idea',
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  'vendor',
  'tools',
  'baselines',
  'credentials',
  '__pycache__'
])

export function parseGitRemoteUrl(rawUrl: string): ParsedGitRemote | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  let host = 'github.com'
  let slug = ''
  let protocol = 'https'

  // HTTPS / HTTP URL
  const httpsMatch = trimmed.match(/^(https?):\/\/([^/]+)\/(.+?)(?:\.git)?\/?$/)
  if (httpsMatch) {
    protocol = httpsMatch[1]
    host = httpsMatch[2]
    slug = httpsMatch[3]
  } else {
    // SCP-like SSH: git@github.com:owner/repo.git
    const sshMatch = trimmed.match(/^(?:[^@]+@)?([^:]+):(.+?)(?:\.git)?\/?$/)
    if (sshMatch && !trimmed.startsWith('ssh://')) {
      host = sshMatch[1]
      slug = sshMatch[2]
    } else {
      const sshUrlMatch = trimmed.match(/^ssh:\/\/(?:[^@]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/)
      if (sshUrlMatch) {
        host = sshUrlMatch[1]
        slug = sshUrlMatch[2]
      }
    }
  }

  if (!slug || !slug.includes('/')) return null
  const parts = slug.split('/').filter(Boolean)
  if (parts.length < 2) return null

  const repoName = parts[parts.length - 1]
  const owner = parts.slice(0, -1).join('/')
  const lowerHost = host.toLowerCase()
  const provider: CodeHostKind = lowerHost.includes('gitlab')
    ? 'gitlab'
    : lowerHost.includes('gitea') || lowerHost.includes('forgejo')
      ? 'gitea'
      : 'github'

  const isStandardCloud =
    lowerHost === 'github.com' || lowerHost === 'gitlab.com' || lowerHost === 'gitea.com'

  return {
    provider,
    host,
    ...(isStandardCloud ? {} : { baseUrl: `${protocol}://${host}` }),
    owner,
    repoName,
    slug: `${owner}/${repoName}`,
    cloneUrl: trimmed.startsWith('http') || trimmed.startsWith('git@') ? trimmed : `https://${host}/${owner}/${repoName}.git`
  }
}

export function isOsHomeDirectory(targetPath: string | null | undefined): boolean {
  if (!targetPath) return false
  const normTarget = path.resolve(targetPath)
  const normHome = path.resolve(os.homedir())
  return normTarget === normHome
}

export async function inspectProjectForOnboarding(rootPath: string): Promise<ProjectDiscoveryReport> {
  const resolvedRoot = path.resolve(rootPath)
  const isHomeDir = isOsHomeDirectory(resolvedRoot)
  const rootGitInitialized = existsSync(path.join(resolvedRoot, '.git'))

  let rootBranch = 'main'
  let rootRemote: ParsedGitRemote | null = null

  if (rootGitInitialized) {
    const [remoteRes, branchRes] = await Promise.all([
      execCommand('git', ['remote', 'get-url', 'origin'], { cwd: resolvedRoot, timeoutMs: 4_000 }),
      execCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: resolvedRoot, timeoutMs: 4_000 })
    ])
    if (remoteRes.code === 0 && remoteRes.stdout.trim()) {
      rootRemote = parseGitRemoteUrl(remoteRes.stdout.trim())
    }
    if (branchRes.code === 0 && branchRes.stdout.trim()) {
      rootBranch = branchRes.stdout.trim()
    }
  }

  // 1. Discover Engineering Assets (`sops/`, `.agents/skills/`, `AGENTS.md`, `VERSION`, `workspace.manifest.yaml`)
  const assets = scanEngineeringAssets(resolvedRoot)

  // 2. Determine Best Project Name
  let suggestedProjectName = rootRemote?.repoName || path.basename(resolvedRoot)
  const candidateMap = new Map<string, DiscoveredSubRepoCandidate>()

  // 3. Parse existing `workspace.manifest.yaml` if present (e.g. MoonSystem style!)
  if (!isHomeDir && assets.manifestFile) {
    const manifestFull = path.join(resolvedRoot, assets.manifestFile)
    try {
      const parsed = parseYamlOrJson<Record<string, unknown>>(readFileSync(manifestFull, 'utf8'))
      if (typeof parsed.workspace_name === 'string' && parsed.workspace_name.trim()) {
        suggestedProjectName = parsed.workspace_name.trim()
      } else if (typeof parsed.name === 'string' && parsed.name.trim()) {
        suggestedProjectName = parsed.name.trim()
      }
      if (!rootRemote && typeof parsed.remote === 'string') {
        rootRemote = parseGitRemoteUrl(parsed.remote)
      }

      if (Array.isArray(parsed.repositories)) {
        for (const rawRepo of parsed.repositories) {
          if (!rawRepo || typeof rawRepo !== 'object') continue
          const rec = rawRepo as Record<string, unknown>
          const relPath = String(rec.path ?? '').trim().replace(/^\/+|\/+$/g, '')
          if (!relPath) continue
          const id = String(rec.id ?? path.basename(relPath)).trim()
          const originStr = String(rec.origin ?? rec.remote ?? rec.url ?? '').trim()
          const parsedOrigin = parseGitRemoteUrl(originStr)
          const subAbs = path.join(resolvedRoot, relPath)
          const cloned = existsSync(path.join(subAbs, '.git'))

          candidateMap.set(relPath, {
            id,
            name: id,
            relativePath: relPath,
            roleDescription: typeof rec.role === 'string' ? rec.role : undefined,
            provider: parsedOrigin?.provider ?? rootRemote?.provider ?? 'github',
            remoteSlug: parsedOrigin?.slug ?? `${rootRemote?.owner ?? 'owner'}/${id}`,
            cloneUrl:
              originStr ||
              parsedOrigin?.cloneUrl ||
              `https://github.com/${rootRemote?.owner ?? 'owner'}/${id}.git`,
            baseUrl: parsedOrigin?.baseUrl,
            defaultBranch: typeof rec.default_branch === 'string' ? rec.default_branch : 'main',
            cloned,
            source: 'manifest',
            dependsOn: []
          })
        }
      }
    } catch {
      // Fall through to gitmodules / filesystem discovery
    }
  }

  // 4. Parse `.gitmodules` if present
  const gitmodulesPath = path.join(resolvedRoot, '.gitmodules')
  if (!isHomeDir && existsSync(gitmodulesPath)) {
    try {
      const content = readFileSync(gitmodulesPath, 'utf8')
      const blocks = content.split(/\[submodule\s+"[^"]+"\]/g).slice(1)
      for (const block of blocks) {
        const pathMatch = block.match(/^\s*path\s*=\s*(.+)$/m)
        const urlMatch = block.match(/^\s*url\s*=\s*(.+)$/m)
        const relPath = pathMatch?.[1]?.trim().replace(/^\/+|\/+$/g, '')
        const rawUrl = urlMatch?.[1]?.trim() ?? ''
        if (!relPath || candidateMap.has(relPath)) continue
        const parsedUrl = parseGitRemoteUrl(rawUrl)
        const name = path.basename(relPath)
        candidateMap.set(relPath, {
          id: name,
          name,
          relativePath: relPath,
          provider: parsedUrl?.provider ?? 'github',
          remoteSlug: parsedUrl?.slug ?? name,
          cloneUrl: rawUrl || parsedUrl?.cloneUrl || '',
          baseUrl: parsedUrl?.baseUrl,
          defaultBranch: 'main',
          cloned: existsSync(path.join(resolvedRoot, relPath, '.git')),
          source: 'gitmodules',
          dependsOn: []
        })
      }
    } catch {
      // ignore
    }
  }

  // 5. Recursive Filesystem Scan (up to 3 levels deep) for nested Git repositories
  if (!isHomeDir) {
    const discoveredDirs = findNestedGitDirectories(resolvedRoot, 3)
    for (const absSubDir of discoveredDirs) {
      const relPath = path.relative(resolvedRoot, absSubDir).split(path.sep).join('/')
      if (!relPath || candidateMap.has(relPath)) continue
      const [subRemoteRes, subBranchRes] = await Promise.all([
        execCommand('git', ['remote', 'get-url', 'origin'], { cwd: absSubDir, timeoutMs: 3_000 }),
        execCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: absSubDir, timeoutMs: 3_000 })
      ])
      const parsedSubRemote =
        subRemoteRes.code === 0 ? parseGitRemoteUrl(subRemoteRes.stdout.trim()) : null
      const baseName = path.basename(relPath)
      const branch =
        subBranchRes.code === 0 && subBranchRes.stdout.trim() && subBranchRes.stdout.trim() !== 'HEAD'
          ? subBranchRes.stdout.trim()
          : 'main'

      candidateMap.set(relPath, {
        id: baseName,
        name: baseName,
        relativePath: relPath,
        provider: parsedSubRemote?.provider ?? rootRemote?.provider ?? 'github',
        remoteSlug:
          parsedSubRemote?.slug ?? `${rootRemote?.owner ?? 'local'}/${baseName}`,
        cloneUrl:
          parsedSubRemote?.cloneUrl ??
          (subRemoteRes.code === 0 && subRemoteRes.stdout.trim()
            ? subRemoteRes.stdout.trim()
            : `https://github.com/${rootRemote?.owner ?? 'local'}/${baseName}.git`),
        baseUrl: parsedSubRemote?.baseUrl,
        defaultBranch: branch,
        cloned: true,
        source: 'filesystem',
        dependsOn: []
      })
    }
  }

  // 6. Infer clean default dependency hints (upstream server/core/OS before downstream client/app/UI)
  const subRepoCandidates = [...candidateMap.values()]
  const upstreamIds = subRepoCandidates
    .filter((c) => /(?:serv|server|backend|api|core|sdk|proto)/i.test(c.id))
    .map((c) => c.id)

  if (upstreamIds.length > 0) {
    for (const candidate of subRepoCandidates) {
      if (
        !upstreamIds.includes(candidate.id) &&
        /(?:app|client|mobile|web|frontend|screen|studio)/i.test(candidate.id)
      ) {
        candidate.dependsOn = [...upstreamIds]
      }
    }
  }

  const suggestedIssueProvider = rootRemote?.provider ?? 'github'
  const suggestedIssueRepo =
    rootRemote?.slug ?? `${os.userInfo().username || 'owner'}/${suggestedProjectName}`

  return {
    rootPath: resolvedRoot,
    isHomeDir,
    suggestedProjectName,
    rootGitInitialized,
    rootBranch,
    rootRemote,
    suggestedIssueProvider,
    suggestedIssueRepo,
    subRepoCandidates,
    assets
  }
}

function scanEngineeringAssets(rootPath: string): DiscoveredWorkspaceAssets {
  const manifestCandidates = [
    'workspace.manifest.yaml',
    'workspace.manifest.json',
    'workspace.yaml',
    'repos.yaml'
  ]
  let manifestFile: string | null = null
  for (const mf of manifestCandidates) {
    if (existsSync(path.join(rootPath, mf))) {
      manifestFile = mf
      break
    }
  }

  let versionFile: string | null = null
  let detectedVersion: string | null = null
  if (existsSync(path.join(rootPath, 'VERSION'))) {
    versionFile = 'VERSION'
    try {
      detectedVersion = readFileSync(path.join(rootPath, 'VERSION'), 'utf8').trim().slice(0, 32)
    } catch {
      // ignore
    }
  } else if (existsSync(path.join(rootPath, 'package.json'))) {
    try {
      const pkg = JSON.parse(readFileSync(path.join(rootPath, 'package.json'), 'utf8')) as {
        version?: string
      }
      if (pkg.version) {
        versionFile = 'package.json'
        detectedVersion = pkg.version
      }
    } catch {
      // ignore
    }
  }

  const sopFiles: string[] = []
  for (const sopDirRel of ['sops', 'docs/sops']) {
    const sopDir = path.join(rootPath, sopDirRel)
    if (existsSync(sopDir)) {
      try {
        for (const entry of readdirSync(sopDir).sort()) {
          if (entry.endsWith('.md')) {
            sopFiles.push(`${sopDirRel}/${entry}`)
          }
        }
      } catch {
        // ignore
      }
    }
  }

  const skillNames: string[] = []
  for (const skillBase of ['.agents/skills', '.claude/skills', 'skills']) {
    const fullBase = path.join(rootPath, skillBase)
    if (!existsSync(fullBase)) continue
    try {
      for (const entry of readdirSync(fullBase).sort()) {
        if (existsSync(path.join(fullBase, entry, 'SKILL.md'))) {
          skillNames.push(entry)
        }
      }
    } catch {
      // ignore
    }
  }

  const agentDocFiles: string[] = []
  for (const docName of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'README.md']) {
    if (existsSync(path.join(rootPath, docName))) {
      agentDocFiles.push(docName)
    }
  }

  return {
    manifestFile,
    versionFile,
    detectedVersion,
    sopFiles,
    skillNames,
    agentDocFiles
  }
}

function findNestedGitDirectories(rootPath: string, maxDepth: number): string[] {
  const results: string[] = []

  function walk(currentDir: string, depth: number): void {
    if (depth > maxDepth) return
    let entries: string[] = []
    try {
      entries = readdirSync(currentDir)
    } catch {
      return
    }

    for (const name of entries) {
      if (name.startsWith('.') || SKIP_SCAN_DIRS.has(name)) continue
      const fullPath = path.join(currentDir, name)
      let isDir = false
      try {
        isDir = statSync(fullPath).isDirectory()
      } catch {
        continue
      }
      if (!isDir) continue

      if (existsSync(path.join(fullPath, '.git'))) {
        results.push(fullPath)
        // Do not descend inside an already-discovered sub-repo's internal source tree
        continue
      }
      walk(fullPath, depth + 1)
    }
  }

  walk(rootPath, 1)
  return results.sort()
}

export function candidatesToSubRepoConfigs(
  candidates: readonly DiscoveredSubRepoCandidate[],
  selectedIds?: readonly string[]
): SubRepoConfig[] {
  const filter = selectedIds ? new Set(selectedIds) : null
  return candidates
    .filter((c) => (!filter ? true : filter.has(c.id)))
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
}
