// Modular Sub-Views for Cross-Worktree Conflict Guard Banners & In-Panel Multi-Repo Diff Previews
// Inspired by gitpcl/openorchestrator (Conflict Guard) & BloopAI/vibe-kanban (Inline Diff Review).

import type { CrossRunFileConflict, EngineeringLesson, SubRepoDiffSummary } from '../shared/types'
import { ICONS } from './icons'

function esc(str: string | number | null | undefined): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function renderConflictGuardBannerHtml(
  conflicts: readonly CrossRunFileConflict[] | undefined,
  zh: boolean
): string {
  if (!conflicts || conflicts.length === 0) return ''
  return `
    <div class="hb-track-box" style="border-color:var(--hb-amber-border);background:var(--hb-amber-soft);gap:5px;">
      <div style="font-size:11.5px;font-weight:700;color:var(--hb-amber);display:flex;align-items:center;gap:5px;">
        ${ICONS.shield}
        ${
          zh
            ? `跨单并行文件冲突预警 (Conflict Guard · ${conflicts.length} 个子仓存在重叠改动)`
            : `Parallel Worktree Conflict Guard (${conflicts.length} sub-repo overlap)`
        }
      </div>
      ${conflicts
        .map(
          (c) => `
        <div style="font-size:11px;line-height:1.4;">
          <strong>${esc(c.subRepoName)}</strong> (${esc(c.issueKeys.join(' ↔ '))})：
          <span class="mono" style="color:var(--hb-fg-secondary);">${esc(
            c.files.slice(0, 4).join(', ')
          )}${c.files.length > 4 ? ` +${c.files.length - 4}` : ''}</span>
        </div>
      `
        )
        .join('')}
      <div class="hb-section-sub" style="font-size:10.5px;">
        ${
          zh
            ? '建议：优先终审合入其中一个任务，另一个任务合入前将自动进行 rebase / 分支落后检测。'
            : 'Tip: Merge one run first; the sibling PR will refresh mergeability before atomic merge.'
        }
      </div>
    </div>
  `
}

export function renderInlineDiffPreviewsHtml(
  previews: readonly SubRepoDiffSummary[] | undefined,
  zh: boolean
): string {
  if (!previews || previews.length === 0) return ''
  const totalFiles = previews.reduce((sum, p) => sum + p.changedFiles.length, 0)

  return `
    <details class="hb-disclosure">
      <summary>
        <span>${ICONS.gitPullRequest} ${
          zh
            ? `面板内预览跨子仓代码变更 Diff (${previews.length} 仓 · ${totalFiles} 文件)`
            : `Inline Multi-Repo Diff Preview (${previews.length} repos · ${totalFiles} files)`
        }</span>
      </summary>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${previews
          .map(
            (p) => `
          <div class="hb-track-box" style="gap:4px;">
            <div class="hb-row-between">
              <strong style="font-size:11.5px;">${esc(p.subRepoName)}</strong>
              <span class="hb-pill mono">${esc(p.statLine)}</span>
            </div>
            <div class="hb-ws-path">${esc(p.changedFiles.slice(0, 6).join(', '))}${
              p.changedFiles.length > 6 ? ` (+${p.changedFiles.length - 6})` : ''
            }</div>
            ${
              p.patchPreview
                ? `<pre class="mono" style="margin:4px 0 0;padding:7px 8px;border-radius:6px;background:var(--hb-input-bg);border:1px solid var(--hb-border);font-size:10px;line-height:1.42;max-height:190px;overflow:auto;white-space:pre-wrap;word-break:break-all;">${esc(
                    p.patchPreview
                  )}</pre>`
                : ''
            }
          </div>
        `
          )
          .join('')}
      </div>
    </details>
  `
}

export function formatLessonHitBadgeHtml(lesson: EngineeringLesson, zh: boolean): string {
  const hits = lesson.hitCount ?? 1
  if (hits <= 1) return ''
  return `<span class="hb-pill blue mono" title="${
    zh ? '同类防坑规则累计命中合并次数' : 'Deduplicated occurrence count'
  }">×${hits}</span>`
}
