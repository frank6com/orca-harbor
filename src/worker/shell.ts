// Safe child_process execution (execFile, zero shell interpolation) and Orca CLI locator.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface ExecResult {
  code: number
  stdout: string
  stderr: string
}

export interface ExecOptions {
  cwd?: string
  env?: Record<string, string | undefined>
  timeoutMs?: number
  stdin?: string
}

function buildChildEnv(extra?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const basePath = process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin'
  const home = os.homedir()
  const extraDirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.local/bin'),
    path.join(home, '.opencode/bin'),
    path.join(home, '.codebuddy/bin'),
    path.join(home, '.bun/bin'),
    path.join(home, '.cargo/bin')
  ]
  const parts = basePath.split(path.delimiter)
  for (const d of extraDirs) {
    if (!parts.includes(d)) parts.push(d)
  }
  return {
    ...process.env,
    PATH: parts.join(path.delimiter),
    ...(extra ?? {})
  }
}

export function execCommand(
  command: string,
  args: readonly string[],
  options: ExecOptions = {}
): Promise<ExecResult> {
  const timeoutMs = options.timeoutMs ?? 25_000
  return new Promise((resolve) => {
    const child = execFile(
      command,
      [...args],
      {
        cwd: options.cwd,
        env: buildChildEnv(options.env),
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ code: 0, stdout: String(stdout), stderr: String(stderr) })
          return
        }
        const exitCode =
          typeof (error as NodeJS.ErrnoException & { code?: number | string }).code === 'number'
            ? ((error as unknown as { code: number }).code ?? 1)
            : typeof child.exitCode === 'number'
              ? child.exitCode
              : 1
        resolve({
          code: exitCode === 0 ? 1 : exitCode,
          stdout: String(stdout ?? ''),
          stderr: String(stderr || error.message || '')
        })
      }
    )

    if (options.stdin !== undefined && child.stdin) {
      child.stdin.write(options.stdin)
      child.stdin.end()
    }
  })
}

export function resolveOrcaCli(): string {
  if (process.env.ORCA_CLI_COMMAND && existsSync(process.env.ORCA_CLI_COMMAND)) {
    return process.env.ORCA_CLI_COMMAND
  }
  const candidates = [
    '/Applications/Orca.app/Contents/Resources/bin/orca',
    path.join(os.homedir(), 'Applications/Orca.app/Contents/Resources/bin/orca'),
    '/usr/local/bin/orca',
    '/opt/homebrew/bin/orca'
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return 'orca'
}

export function getMachineIdentity(): string {
  const host = os.hostname().replace(/[^a-zA-Z0-9._-]/g, '') || 'local-host'
  const user = os.userInfo().username.replace(/[^a-zA-Z0-9._-]/g, '') || 'dev'
  return `${user}@${host}`
}
