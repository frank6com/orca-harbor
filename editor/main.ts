// Full-Screen Interactive Visual DAG Pipeline Editor (`CustomEditorContribution` for `.harbor.yaml`).
// Upgrades:
// 1. Grab-to-Pan canvas navigation, Wheel Zoom, [- / % / + / Fit View] controls & Auto-Fit on open.
// 2. Intuitive Drag-to-Connect (live animated Bezier guide wire) + Click-to-Connect port wiring.
// 3. Single-source-of-truth Condition Router <-> Canvas Edge synchronization (zero split-brain).
// 4. Structured, domain-specific visual forms connected via `harbor.getEditorMetadata` to real
//    project SOPs (`sops/*.md`), Roles (`.harbor/roles/*.md`), Sub-Repos, Installed Agents & Models.
// 5. Auto-collapsing right inspector drawer, live DAG integrity validator, and 50-step Undo/Redo.

import '../src/protocol'
import {
  buildPipelineFromPreset,
  detectActivePresetId,
  formatEffortLabel,
  getMergedModelChoices,
  WORKFLOW_PRESETS
} from '../src/shared/model-catalog'
import type {
  HarborPipelineSpec,
  OrcaAgentKind,
  PipelineEdge,
  PipelineEditorMetadata,
  PipelineNode,
  PipelineNodeKind
} from '../src/shared/types'
import { stringifyYaml } from '../src/shared/yaml-lite'
import { start, type PipelineDocumentModel } from './sync'

const isZh = (orca.locale || 'en').toLowerCase().startsWith('zh')

interface NodeKindMeta {
  kind: PipelineNodeKind
  title: string
  badge: string
  descZh: string
  descEn: string
  color: string
  defaultConfig: Record<string, unknown>
}

const NODE_CATALOG: readonly NodeKindMeta[] = [
  {
    kind: 'issue_source',
    title: isZh ? 'Issue 采集源' : 'Issue Source',
    badge: isZh ? '采集源' : 'SOURCE',
    descZh: '定时抓取主仓或公开收集仓 Issues，并用 Git 分布式锁防撞车',
    descEn: 'Polls external issues and acquires serverless Git task locks',
    color: '#3b82f6',
    defaultConfig: { pollIntervalSec: 120, acquireGitLock: true, filterLabels: [], excludeLabels: ['invalid', 'wontfix', 'duplicate'] }
  },
  {
    kind: 'context_enricher',
    title: isZh ? '轻量 RAG 与记忆' : 'RAG & Memory',
    badge: isZh ? '记忆RAG' : 'RAG',
    descZh: '检索历史相似 Issue、跨仓接口协议与项目防坑工程记忆',
    descEn: 'Enriches tasks with historical BM25 RAG, API contracts & repo memory',
    color: '#8b5cf6',
    defaultConfig: { includeSimilarIssues: true, includeRepoContracts: true, includeLessonsMemory: true, maxLessons: 5 }
  },
  {
    kind: 'readonly_agent',
    title: isZh ? '只读防泄密初审' : 'Read-Only Triage',
    badge: isZh ? 'AI初审' : 'TRIAGE',
    descZh: '只读护栏下评估需求价值、定位涉及子仓并生成对外脱敏回复',
    descEn: 'Evaluates feasibility & target sub-repos inside read-only sandbox',
    color: '#06b6d4',
    defaultConfig: { roleFile: '.harbor/roles/triage.md', agentSlot: 'triage', dualTrackSanitize: true }
  },
  {
    kind: 'condition_router',
    title: isZh ? '条件分流 / 循环守卫' : 'Condition Router',
    badge: isZh ? '条件分流' : 'ROUTER',
    descZh: '按初审结论三路分流，或按复核结论控制自动打回重修轮次上限',
    descEn: 'Routes branches by triage/review verdict and guards max repair loops',
    color: '#f59e0b',
    defaultConfig: { field: 'triageVerdict', maxLoopCount: 2, routes: {} }
  },
  {
    kind: 'human_gate',
    title: isZh ? '人工审批卡点' : 'Human Gate',
    badge: isZh ? '人工卡点' : 'GATE',
    descZh: '暂停等待管理员在 Orca 侧边栏或手机飞书/钉钉/TG/企微拍板放行',
    descEn: 'Pauses for maintainer approval in Orca sidebar or mobile IM card',
    color: '#ec4899',
    defaultConfig: { gateType: 'triage_approval', notifyDesktop: true, notifyIm: true, allowAgentOverride: true }
  },
  {
    kind: 'coding_agent',
    title: isZh ? '跨子仓编码 Agent' : 'Coding Agent',
    badge: isZh ? '多仓编码' : 'CODER',
    descZh: '为各目标子仓切出独立 Worktree，挂载主仓 SOP 执行代码修改与自测',
    descEn: 'Dispatches CLI agent across isolated sub-repo worktrees with SOPs',
    color: '#10b981',
    defaultConfig: {
      roleFile: '.harbor/roles/coder.md',
      sopFiles: ['.harbor/sops/coding-standards.md'],
      agentSlot: 'coder',
      isolatedWorktrees: true,
      enableFailover: true
    }
  },
  {
    kind: 'linked_pr_group',
    title: isZh ? '关联 PR 事务组装' : 'Linked PR Group',
    badge: isZh ? '关联PR组' : 'PR GROUP',
    descZh: '按子仓 dependsOn 上下游依赖拓扑顺序打包成跨仓关联 PR 组',
    descEn: 'Packages multi-repo PRs in upstream-first topological dependency order',
    color: '#14b8a6',
    defaultConfig: { respectRepoTopology: true, draftInitially: false }
  },
  {
    kind: 'cross_review_agent',
    title: isZh ? '异构独立复核 Agent' : 'Cross-Review Agent',
    badge: isZh ? '异构复核' : 'REVIEW',
    descZh: '强制换另一个不同 Agent 独立审查 PR Diff 与测试，不通过打回重修',
    descEn: 'Audits PR diffs with a distinct reviewer agent and triggers rework',
    color: '#6366f1',
    defaultConfig: {
      roleFile: '.harbor/roles/reviewer.md',
      sopFiles: ['.harbor/sops/review-checklist.md'],
      agentSlot: 'reviewer',
      enforceDistinctAgent: true,
      suggestReleaseLevel: true
    }
  },
  {
    kind: 'release_and_close',
    title: isZh ? '发版打 Tag / 回帖关单' : 'Release & Close',
    badge: isZh ? '发版收尾' : 'RELEASE',
    descZh: '合入后按需打 SemVer Tag、触发 Actions、脱敏关单并提炼防坑记忆',
    descEn: 'Publishes SemVer tags, triggers workflows, closes issue & distills memory',
    color: '#f97316',
    defaultConfig: {
      mode: 'release_and_close',
      conditionalTagRelease: true,
      postSanitizedPublicClosure: true,
      extractEngineeringMemory: true
    }
  }
]

const DEFAULT_EN_TO_ZH_LABELS: Record<string, string> = {
  'Poll External Issues': '定时拉取外部 Issues',
  'RAG & Evolving Memory': '历史 RAG 与工程记忆注入',
  'Historical RAG & Memory': '历史 RAG 与工程记忆注入',
  'Read-Only AI Triage': '只读防泄密 AI 初审',
  'Triage Decision Router': '初审三路分流路由',
  'Reply & Await Feedback': '脱敏回帖等待补充反馈',
  'Close Invalid Proposal': '自动关闭无效提议',
  'Auto-Close Invalid Proposal': '自动关闭无效提议',
  'Admin Plan Approval': '管理员方案复审卡点',
  'Multi-Repo Coding Agent': '跨子仓隔离编码执行',
  'Assemble Linked PR Group': '组装跨仓关联 PR 组',
  'Create Linked PR Group': '组装跨仓关联 PR 组',
  'Cross-Agent PR Review': '异构 Agent 独立复核',
  'Review Loop Guard': '复核打回循环守卫',
  'Review Gate & Loop Guard': '复核打回循环守卫',
  'Final Review & Group Merge': '管理员终审与联动合入',
  'Admin Final Review & Merge': '管理员终审与联动合入',
  'Tag, Action & Distill Memory': '条件发版打 Tag 与记忆沉淀',
  'Tag, Action & Evolve Memory': '条件发版打 Tag 与记忆沉淀'
}

const NODE_WIDTH = 212
const NODE_HEIGHT = 92

function metaForKind(kind: PipelineNodeKind): NodeKindMeta {
  return NODE_CATALOG.find((m) => m.kind === kind) ?? NODE_CATALOG[0]
}

const EDGE_EN_TO_ZH_LABELS: Record<string, string> = {
  new_issue: '新Issue进入',
  enriched: '注入记忆',
  evaluated: '初审完成',
  proceed: '有效推进',
  needs_info: '追问补充',
  invalid: '无效关单',
  approved: '通过放行',
  coded: '编码完成',
  pr_opened: '组装PR组',
  reviewed: '复核完成',
  ready: '复核通过',
  ready_or_escalated: '通过或转审',
  blocker: '阻塞打回重修',
  blocker_retry: '阻塞打回重修',
  escalate: '超限转人工',
  merged: '联动合入后',
  next: '下一步'
}

function displayNodeLabel(node: PipelineNode): string {
  if (isZh && DEFAULT_EN_TO_ZH_LABELS[node.label]) {
    return DEFAULT_EN_TO_ZH_LABELS[node.label]
  }
  return node.label
}

function displayEdgeLabel(rawLabel?: string): string {
  if (!rawLabel) return ''
  if (isZh && EDGE_EN_TO_ZH_LABELS[rawLabel]) {
    return EDGE_EN_TO_ZH_LABELS[rawLabel]
  }
  return rawLabel
}

function cloneModel(m: PipelineDocumentModel): PipelineDocumentModel {
  return JSON.parse(JSON.stringify(m)) as PipelineDocumentModel
}

const styleEl = document.createElement('style')
styleEl.textContent = `
  :root {
    --hb-bg: var(--orca-background, #0d1017);
    --hb-surface: var(--orca-panel-background, #141923);
    --hb-card: rgba(24, 30, 42, 0.95);
    --hb-input: rgba(11, 14, 21, 0.72);
    --hb-fg: var(--orca-foreground, #f1f5f9);
    --hb-muted: var(--orca-muted-foreground, #8b98ad);
    --hb-border: var(--orca-border, rgba(148, 163, 184, 0.18));
    --hb-border-strong: rgba(148, 163, 184, 0.34);
    --hb-accent: #3b82f6;
    --hb-emerald: #10b981;
    --hb-amber: #f59e0b;
    --hb-danger: #ef4444;
    --hb-mono: "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, monospace;
  }
  html.light {
    --hb-surface: #f1f5f9;
    --hb-card: rgba(255, 255, 255, 0.97);
    --hb-input: #ffffff;
    --hb-border: rgba(15, 23, 42, 0.13);
    --hb-border-strong: rgba(15, 23, 42, 0.26);
  }
  * { box-sizing: border-box; }
  ::-webkit-scrollbar { width: 7px; height: 7px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--hb-border-strong); border-radius: 99px; }

  body {
    margin: 0;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Segoe UI", sans-serif;
    color: var(--hb-fg);
    background: var(--hb-bg);
    display: flex;
    flex-direction: column;
    user-select: none;
  }

  .hb-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 14px;
    border-bottom: 1px solid var(--hb-border);
    background: var(--hb-surface);
    flex-shrink: 0;
    flex-wrap: wrap;
  }
  .hb-title-group { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .hb-title-input {
    font-size: 13px;
    font-weight: 650;
    color: var(--hb-fg);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 4px 8px;
    width: 310px;
    max-width: 42vw;
  }
  .hb-title-input:hover { border-color: var(--hb-border); }
  .hb-title-input:focus {
    outline: none;
    border-color: var(--hb-accent);
    background: var(--hb-input);
  }

  .hb-health-pill {
    font-size: 11px;
    font-weight: 600;
    padding: 3px 9px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .hb-health-pill.ok {
    background: rgba(16, 185, 129, 0.13);
    border: 1px solid rgba(16, 185, 129, 0.34);
    color: var(--hb-emerald);
  }
  .hb-health-pill.warn {
    background: rgba(245, 158, 11, 0.14);
    border: 1px solid rgba(245, 158, 11, 0.36);
    color: var(--hb-amber);
  }

  .hb-toolbar-btns { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  .hb-zoom-group {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--hb-border);
    border-radius: 6px;
    overflow: hidden;
    background: var(--hb-card);
  }
  .hb-zoom-group button {
    border: none;
    background: transparent;
    color: var(--hb-fg);
    font-size: 11.5px;
    padding: 5px 8px;
    cursor: pointer;
    border-right: 1px solid var(--hb-border);
  }
  .hb-zoom-group button:last-child { border-right: none; }
  .hb-zoom-group button:hover { background: rgba(59, 130, 246, 0.14); }

  .hb-btn {
    font-size: 11.5px;
    font-weight: 550;
    padding: 5px 10px;
    border-radius: 6px;
    border: 1px solid var(--hb-border);
    background: var(--hb-card);
    color: var(--hb-fg);
    cursor: pointer;
    transition: border-color 130ms, background 130ms;
    white-space: nowrap;
  }
  .hb-btn:hover { border-color: var(--hb-accent); }
  .hb-btn.primary { background: var(--hb-accent); color: #fff; border-color: var(--hb-accent); }
  .hb-btn.danger { color: var(--hb-danger); border-color: rgba(239, 68, 68, 0.36); background: rgba(239, 68, 68, 0.09); }

  .hb-palette {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-bottom: 1px solid var(--hb-border);
    overflow-x: auto;
    flex-shrink: 0;
    background: var(--hb-bg);
  }
  .hb-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 550;
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid var(--hb-border);
    background: var(--hb-card);
    color: var(--hb-fg);
    cursor: pointer;
    white-space: nowrap;
    transition: border-color 130ms, transform 90ms;
  }
  .hb-chip:hover { border-color: var(--hb-accent); transform: translateY(-0.5px); }
  .hb-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }

  .hb-workspace {
    flex: 1;
    display: flex;
    position: relative;
    overflow: hidden;
  }
  .hb-viewport {
    flex: 1;
    position: relative;
    overflow: hidden;
    cursor: grab;
    background-image: radial-gradient(var(--hb-border) 1px, transparent 1px);
    background-size: 22px 22px;
  }
  .hb-viewport.panning { cursor: grabbing; }

  .hb-stage {
    position: absolute;
    left: 0;
    top: 0;
    width: 4000px;
    height: 2400px;
    transform-origin: 0 0;
  }

  svg.hb-edges {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    overflow: visible;
  }
  svg.hb-edges path.edge-hit {
    pointer-events: stroke;
    stroke: transparent;
    stroke-width: 16px;
    fill: none;
    cursor: pointer;
  }

  .hb-node {
    position: absolute;
    width: ${NODE_WIDTH}px;
    min-height: ${NODE_HEIGHT}px;
    border-radius: 11px;
    border: 1.5px solid var(--hb-border);
    background: var(--hb-card);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.22);
    padding: 10px 13px;
    cursor: grab;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
    transition: border-color 120ms, box-shadow 120ms;
  }
  .hb-node:hover { border-color: var(--hb-border-strong); }
  .hb-node.selected {
    border-color: var(--hb-accent);
    box-shadow: 0 0 0 2.5px rgba(59, 130, 246, 0.28), 0 10px 26px rgba(0, 0, 0, 0.28);
  }
  .hb-node.drop-target {
    border-color: var(--hb-emerald);
    box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.32);
  }

  .hb-node-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .hb-badge {
    font-size: 9px;
    font-weight: 750;
    letter-spacing: 0.05em;
    padding: 2px 6px;
    border-radius: 4px;
    color: #fff;
  }
  .hb-node-id { font-size: 10px; color: var(--hb-muted); font-family: var(--hb-mono); }
  .hb-node-label { font-size: 12.5px; font-weight: 650; line-height: 1.3; word-break: break-word; }
  .hb-node-tags { display: flex; flex-wrap: wrap; gap: 4px; }
  .hb-node-tag {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 4px;
    background: rgba(148, 163, 184, 0.12);
    color: var(--hb-muted);
    font-family: var(--hb-mono);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hb-port {
    position: absolute;
    top: 50%;
    width: 14px;
    height: 14px;
    margin-top: -7px;
    border-radius: 50%;
    background: var(--hb-card);
    border: 2.2px solid var(--hb-accent);
    cursor: crosshair;
    z-index: 4;
    transition: transform 120ms, background 120ms, border-color 120ms;
  }
  .hb-port:hover, .hb-port.wiring {
    background: var(--hb-accent);
    transform: scale(1.32);
  }
  .hb-port.in.accepting {
    border-color: var(--hb-emerald);
    background: var(--hb-emerald);
    transform: scale(1.35);
  }
  .hb-port.in { left: -7.5px; }
  .hb-port.out { right: -7.5px; }

  /* Right Property Inspector Drawer (Auto-collapses when nothing selected!) */
  .hb-drawer {
    width: 345px;
    border-left: 1px solid var(--hb-border);
    background: var(--hb-surface);
    padding: 14px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex-shrink: 0;
  }
  .hb-drawer.hidden { display: none; }
  .hb-drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--hb-border);
  }

  .hb-yaml-pane {
    width: 370px;
    border-left: 1px solid var(--hb-border);
    background: var(--hb-card);
    padding: 12px;
    overflow: auto;
    font: 11.5px/1.45 var(--hb-mono);
    white-space: pre;
    user-select: text;
    flex-shrink: 0;
  }

  .hb-field { display: flex; flex-direction: column; gap: 4px; }
  .hb-field label { font-size: 11px; font-weight: 600; color: var(--hb-muted); }
  .hb-field input[type="text"],
  .hb-field input[type="number"],
  .hb-field select,
  .hb-field textarea {
    width: 100%;
    font-size: 12px;
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input);
    color: var(--hb-fg);
    font-family: inherit;
  }
  .hb-field input:focus, .hb-field select:focus, .hb-field textarea:focus {
    outline: none;
    border-color: var(--hb-accent);
  }
  .hb-field textarea { font-family: var(--hb-mono); resize: vertical; min-height: 84px; }

  .hb-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input);
    font-size: 11.5px;
    cursor: pointer;
  }
  .hb-switch-row input[type="checkbox"] { accent-color: var(--hb-accent); cursor: pointer; }

  .hb-checklist {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 150px;
    overflow-y: auto;
    padding: 6px;
    border-radius: 6px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input);
  }
  .hb-check-item {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-family: var(--hb-mono);
    cursor: pointer;
    padding: 2px 3px;
  }
  .hb-check-item input { accent-color: var(--hb-accent); }

  .hb-route-card {
    padding: 8px;
    border-radius: 7px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  details.hb-raw-json {
    border-top: 1px solid var(--hb-border);
    padding-top: 8px;
    font-size: 11px;
    color: var(--hb-muted);
  }
  details.hb-raw-json summary { cursor: pointer; font-weight: 600; margin-bottom: 6px; }

  .hb-hint {
    position: absolute;
    left: 14px;
    bottom: 12px;
    font-size: 11px;
    color: var(--hb-muted);
    background: var(--hb-card);
    border: 1px solid var(--hb-border);
    padding: 5px 11px;
    border-radius: 7px;
    pointer-events: none;
    backdrop-filter: blur(8px);
  }

  /* Top Mode Switcher Pills */
  .hb-mode-switch {
    display: inline-flex;
    padding: 3px;
    border-radius: 8px;
    background: var(--hb-input);
    border: 1px solid var(--hb-border);
    gap: 3px;
  }
  .hb-mode-btn {
    border: none;
    background: transparent;
    color: var(--hb-muted);
    font-size: 12px;
    font-weight: 600;
    padding: 5px 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 120ms, color 120ms;
    white-space: nowrap;
  }
  .hb-mode-btn:hover { color: var(--hb-fg); }
  .hb-mode-btn.active {
    background: var(--hb-accent);
    color: #fff;
  }

  /* Guided 6-Stage Workflow Configurator */
  .hb-guided-pane {
    flex: 1;
    overflow-y: auto;
    padding: 20px 26px 48px;
    background: var(--hb-bg);
  }
  .hb-guided-inner {
    max-width: 980px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .hb-presets-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }
  @media (max-width: 780px) {
    .hb-presets-grid { grid-template-columns: 1fr; }
  }
  .hb-preset-tile {
    border: 1.5px solid var(--hb-border);
    background: var(--hb-card);
    border-radius: 10px;
    padding: 12px 13px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: border-color 140ms, background 140ms;
  }
  .hb-preset-tile:hover { border-color: var(--hb-border-strong); }
  .hb-preset-tile.active {
    border-color: var(--hb-accent);
    background: rgba(59, 130, 246, 0.11);
  }
  .hb-preset-tile-flow {
    font-family: var(--hb-mono);
    font-size: 10.5px;
    color: #60a5fa;
    line-height: 1.45;
  }

  .hb-stage-card {
    border: 1px solid var(--hb-border);
    background: var(--hb-card);
    border-radius: 12px;
    padding: 15px 18px;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .hb-stage-card.disabled {
    opacity: 0.62;
    border-style: dashed;
  }
  .hb-stage-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .hb-stage-title-wrap {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .hb-stage-num {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 750;
    color: #fff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .hb-stage-desc {
    font-size: 12px;
    color: var(--hb-muted);
    line-height: 1.5;
    margin: 0;
  }
  .hb-stage-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  @media (max-width: 720px) {
    .hb-stage-grid { grid-template-columns: 1fr; }
  }
  .hb-stage-arrow {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--hb-muted);
    font-size: 12px;
    margin: -6px 0;
    opacity: 0.7;
  }
  .hb-insert-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    margin: -4px 0;
  }
  .hb-insert-line {
    height: 1px;
    width: 64px;
    background: var(--hb-border);
  }
  .hb-insert-btn {
    border: 1px dashed var(--hb-border-strong);
    background: rgba(59, 130, 246, 0.06);
    color: #60a5fa;
    font-size: 11.5px;
    font-weight: 600;
    padding: 4px 13px;
    border-radius: 999px;
    cursor: pointer;
    transition: background 130ms, border-color 130ms, transform 90ms;
  }
  .hb-insert-btn:hover {
    background: rgba(59, 130, 246, 0.16);
    border-color: var(--hb-accent);
    transform: translateY(-0.5px);
  }
  .hb-insert-picker {
    border: 1.5px solid var(--hb-accent);
    background: var(--hb-surface);
    border-radius: 11px;
    padding: 13px 15px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .hb-insert-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }
  @media (max-width: 720px) {
    .hb-insert-grid { grid-template-columns: 1fr; }
  }
  .hb-insert-choice {
    border: 1px solid var(--hb-border);
    background: var(--hb-card);
    border-radius: 8px;
    padding: 9px 11px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    transition: border-color 120ms, background 120ms;
  }
  .hb-insert-choice:hover {
    border-color: var(--hb-accent);
    background: rgba(59, 130, 246, 0.1);
  }
  .hb-step-title-inp {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--hb-fg);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 5px;
    padding: 2px 6px;
    min-width: 190px;
  }
  .hb-step-title-inp:hover { border-color: var(--hb-border); background: var(--hb-input); }
  .hb-step-title-inp:focus { outline: none; border-color: var(--hb-accent); background: var(--hb-input); }
  .hb-inline-form {
    border-top: 1px solid var(--hb-border);
    padding-top: 11px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  @media (max-width: 720px) {
    .hb-inline-form { grid-template-columns: 1fr; }
  }
  .hb-guide-item {
    padding: 8px 9px;
    border-radius: 8px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
`
document.head.append(styleEl)

const doc = await start()
let currentModel: PipelineDocumentModel = cloneModel(doc.value)
const undoStack: PipelineDocumentModel[] = []
const redoStack: PipelineDocumentModel[] = []

let editorMeta: PipelineEditorMetadata = {
  projectName: 'Harbor',
  initialized: true,
  subRepos: [],
  roleFiles: ['.harbor/roles/triage.md', '.harbor/roles/coder.md', '.harbor/roles/reviewer.md'],
  sopFiles: ['.harbor/sops/coding-standards.md', '.harbor/sops/review-checklist.md'],
  agents: [
    { id: 'codex', name: 'Codex', installed: true, models: [] },
    { id: 'antigravity', name: 'Antigravity', installed: true, models: [] },
    { id: 'zcode', name: 'ZCode', installed: true, models: [] }
  ],
  roleSlots: [
    { slot: 'triage', label: 'triage', agent: 'antigravity', model: '', effort: 'medium' },
    { slot: 'coder', label: 'coder', agent: 'codex', model: '', effort: 'high' },
    { slot: 'reviewer', label: 'reviewer', agent: 'antigravity', model: '', effort: 'high' }
  ]
}

// Fetch live workspace SOPs, SubRepos, Installed Agents & Probed Models from Harbor Worker!
void orca.plugin
  .request('harbor.getEditorMetadata')
  .then((meta) => {
    editorMeta = meta
    renderAll()
  })
  .catch(() => undefined)

let selectedNodeId: string | null = null
let selectedEdgeId: string | null = null
let clickWiringFromNodeId: string | null = null
let dragWireState: { fromNodeId: string; curX: number; curY: number; hoverNodeId: string | null } | null = null

let panX = 24
let panY = 20
let zoom = 0.85
let showYamlPreview = false
let editorViewMode: 'guided' | 'canvas' = 'guided'
const expandedStepIds = new Set<string>()
let openInsertMenuAfterId: string | null = null

function applyStageTransform(): void {
  stage.style.transform = `translate(${Math.round(panX)}px, ${Math.round(panY)}px) scale(${zoom})`
}

function fitToViewport(): void {
  const nodes = currentModel.spec.nodes
  if (nodes.length === 0) {
    panX = 30
    panY = 30
    zoom = 1
    applyStageTransform()
    renderTopbarAndPalette()
    return
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.position.x)
    minY = Math.min(minY, n.position.y)
    maxX = Math.max(maxX, n.position.x + NODE_WIDTH)
    maxY = Math.max(maxY, n.position.y + NODE_HEIGHT)
  }
  const graphW = Math.max(400, maxX - minX + 100)
  const graphH = Math.max(260, maxY - minY + 120)
  const availW = Math.max(480, viewport.clientWidth - 40)
  const availH = Math.max(320, viewport.clientHeight - 60)
  zoom = Math.max(0.45, Math.min(1, Number(Math.min(availW / graphW, availH / graphH).toFixed(2))))
  panX = Math.round(24 - minX * zoom + Math.max(0, (availW - (maxX - minX) * zoom) / 2))
  panY = Math.round(24 - minY * zoom + Math.max(0, (availH - (maxY - minY) * zoom) / 2))
  applyStageTransform()
  renderTopbarAndPalette()
}

/** Keeps `condition_router` `config.routes` and `spec.edges` 100% consistent (single source of truth). */
function syncRouterRoutesWithEdges(spec: HarborPipelineSpec): void {
  for (const node of spec.nodes) {
    if (node.kind !== 'condition_router') continue
    const prevRoutes =
      node.config.routes && typeof node.config.routes === 'object'
        ? (node.config.routes as Record<string, string>)
        : {}
    const routesObj: Record<string, string> = {}
    for (const edge of spec.edges) {
      if (edge.from !== node.id || !edge.label) continue
      routesObj[edge.label] = edge.to
      if (edge.label === 'blocker_retry') routesObj.blocker = edge.to
      if (edge.label === 'ready' || edge.label === 'ready_or_escalated') {
        if (!routesObj.approved) routesObj.approved = edge.to
        if (!routesObj.escalate) routesObj.escalate = edge.to
      }
    }
    if (node.config.field === 'reviewVerdict' && routesObj.approved && !routesObj.escalate) {
      routesObj.escalate = prevRoutes.escalate || routesObj.approved
    }
    node.config.routes = routesObj
  }
}

function commitSpecChange(mutator: (spec: HarborPipelineSpec) => void): void {
  if (doc.readOnly) return
  undoStack.push(cloneModel(currentModel))
  if (undoStack.length > 50) undoStack.shift()
  redoStack.length = 0
  const next = cloneModel(currentModel)
  mutator(next.spec)
  syncRouterRoutesWithEdges(next.spec)
  currentModel = next
  doc.change(currentModel)
  renderAll()
}

function undo(): void {
  const prev = undoStack.pop()
  if (!prev || doc.readOnly) return
  redoStack.push(cloneModel(currentModel))
  currentModel = prev
  doc.change(currentModel)
  renderAll()
}

function redo(): void {
  const next = redoStack.pop()
  if (!next || doc.readOnly) return
  undoStack.push(cloneModel(currentModel))
  currentModel = next
  doc.change(currentModel)
  renderAll()
}

function validatePipeline(spec: HarborPipelineSpec): { ok: boolean; message: string } {
  if (spec.nodes.length === 0) {
    return { ok: false, message: isZh ? '画布为空，请从上方添加节点' : 'Pipeline has 0 nodes' }
  }
  const connectedIds = new Set<string>()
  for (const e of spec.edges) {
    connectedIds.add(e.from)
    connectedIds.add(e.to)
  }
  const orphans = spec.nodes.filter((n) => spec.nodes.length > 1 && !connectedIds.has(n.id))
  if (orphans.length > 0) {
    return {
      ok: false,
      message: isZh
        ? `${orphans.length} 个未连线节点 (${orphans[0].label})`
        : `${orphans.length} disconnected node(s)`
    }
  }
  for (const router of spec.nodes.filter((n) => n.kind === 'condition_router')) {
    const outCount = spec.edges.filter((e) => e.from === router.id).length
    if (outCount === 0) {
      return {
        ok: false,
        message: isZh ? `路由节点「${displayNodeLabel(router)}」缺少下游分支` : `Router "${router.label}" has no branches`
      }
    }
  }
  return {
    ok: true,
    message: isZh
      ? `✓ ${spec.nodes.length} 节点 · ${spec.edges.length} 连线校验通过`
      : `✓ ${spec.nodes.length} nodes · ${spec.edges.length} edges valid`
  }
}

// Root DOM structure
const topbar = document.createElement('div')
topbar.className = 'hb-topbar'

const palette = document.createElement('div')
palette.className = 'hb-palette'

const workspace = document.createElement('div')
workspace.className = 'hb-workspace'

const viewport = document.createElement('div')
viewport.className = 'hb-viewport'

const stage = document.createElement('div')
stage.className = 'hb-stage'

const svgNS = 'http://www.w3.org/2000/svg'
const svgEdges = document.createElementNS(svgNS, 'svg')
svgEdges.setAttribute('class', 'hb-edges')

const nodesLayer = document.createElement('div')
stage.append(svgEdges, nodesLayer)
viewport.append(stage)

const guidedPane = document.createElement('div')
guidedPane.className = 'hb-guided-pane'

const hintBar = document.createElement('div')
hintBar.className = 'hb-hint'

const drawer = document.createElement('div')
drawer.className = 'hb-drawer'

const yamlPane = document.createElement('pre')
yamlPane.className = 'hb-yaml-pane'

workspace.append(guidedPane, viewport, hintBar, drawer, yamlPane)
document.body.append(topbar, palette, workspace)

function clientToStageCoords(clientX: number, clientY: number): { x: number; y: number } {
  const rect = viewport.getBoundingClientRect()
  return {
    x: (clientX - rect.left - panX) / zoom,
    y: (clientY - rect.top - panY) / zoom
  }
}

function connectNodes(fromId: string, toId: string): void {
  if (!fromId || !toId || fromId === toId) return
  const fromNode = currentModel.spec.nodes.find((n) => n.id === fromId)
  let defaultLabel = 'next'
  if (fromNode?.kind === 'condition_router') {
    const existingLabels = new Set(
      currentModel.spec.edges.filter((e) => e.from === fromId).map((e) => e.label)
    )
    const candidates =
      fromNode.config.field === 'reviewVerdict'
        ? ['approved', 'blocker', 'escalate']
        : ['proceed', 'needs_info', 'invalid']
    defaultLabel = candidates.find((c) => !existingLabels.has(c)) ?? 'proceed'
  } else if (fromNode?.kind === 'human_gate') {
    defaultLabel = 'approved'
  }

  let createdEdgeId: string | null = null
  commitSpecChange((spec) => {
    const dup = spec.edges.find((e) => e.from === fromId && e.to === toId)
    if (dup) {
      createdEdgeId = dup.id
      return
    }
    createdEdgeId = `e_${Date.now().toString(36).slice(-4)}`
    spec.edges.push({ id: createdEdgeId, from: fromId, to: toId, label: defaultLabel })
  })
  if (createdEdgeId) {
    selectedEdgeId = createdEdgeId
    selectedNodeId = null
    renderAll()
  }
}

function autoLayoutTopological(): void {
  commitSpecChange((spec) => {
    const inDegree = new Map<string, number>()
    for (const n of spec.nodes) inDegree.set(n.id, 0)
    for (const e of spec.edges) {
      if (e.label?.includes('retry') || e.label === 'blocker') continue
      inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1)
    }
    const layers = new Map<string, number>()
    const queue = spec.nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id)
    for (const id of queue) layers.set(id, 0)

    const visited = new Set<string>()
    while (queue.length > 0) {
      const cur = queue.shift()!
      if (visited.has(cur)) continue
      visited.add(cur)
      const curLayer = layers.get(cur) ?? 0
      for (const edge of spec.edges.filter((e) => e.from === cur)) {
        if (edge.label?.includes('retry') || edge.label === 'blocker') continue
        if (!visited.has(edge.to)) {
          layers.set(edge.to, Math.max(layers.get(edge.to) ?? 0, curLayer + 1))
          queue.push(edge.to)
        }
      }
    }

    // Wrap long topological chains (> 6 layers) into a tidy 2-tier swimlane layout
    // so 13+ nodes fit comfortably at ~80-90% zoom instead of a tiny 45% single strip!
    const byLayer = new Map<number, PipelineNode[]>()
    let maxLayer = 0
    for (const node of spec.nodes) {
      const l = layers.get(node.id) ?? 0
      if (l > maxLayer) maxLayer = l
      const list = byLayer.get(l) ?? []
      list.push(node)
      byLayer.set(l, list)
    }

    const totalLayers = maxLayer + 1
    const splitCol = totalLayers > 6 ? Math.min(5, Math.ceil(totalLayers / 2)) : totalLayers
    let tier1MaxBottom = 50 + NODE_HEIGHT

    for (const [layerIdx, list] of byLayer.entries()) {
      if (layerIdx >= splitCol) continue
      list.forEach((node, rowIdx) => {
        const y = 50 + rowIdx * 116
        node.position = { x: 50 + layerIdx * 276, y }
        tier1MaxBottom = Math.max(tier1MaxBottom, y + NODE_HEIGHT)
      })
    }

    const tier2StartY = tier1MaxBottom + 96
    for (const [layerIdx, list] of byLayer.entries()) {
      if (layerIdx < splitCol) continue
      const col = layerIdx - splitCol
      list.forEach((node, rowIdx) => {
        node.position = {
          x: 50 + col * 276,
          y: tier2StartY + rowIdx * 116
        }
      })
    }
  })
  fitToViewport()
}

function addNodeOfKind(kind: PipelineNodeKind): void {
  const meta = metaForKind(kind)
  const id = `node_${kind.split('_')[0]}_${Date.now().toString(36).slice(-4)}`
  const center = clientToStageCoords(
    viewport.getBoundingClientRect().left + viewport.clientWidth / 2 - NODE_WIDTH / 2,
    viewport.getBoundingClientRect().top + viewport.clientHeight / 2 - NODE_HEIGHT / 2
  )
  commitSpecChange((spec) => {
    spec.nodes.push({
      id,
      kind,
      label: meta.title,
      position: {
        x: Math.max(20, Math.round(center.x / 10) * 10),
        y: Math.max(20, Math.round(center.y / 10) * 10)
      },
      config: JSON.parse(JSON.stringify(meta.defaultConfig)) as Record<string, unknown>
    })
  })
  selectedNodeId = id
  selectedEdgeId = null
  renderAll()
}

function renderTopbarAndPalette(): void {
  topbar.replaceChildren()
  const titleGroup = document.createElement('div')
  titleGroup.className = 'hb-title-group'

  const anchorLabel = document.createElement('strong')
  anchorLabel.style.cssText = 'font-size:13px;display:inline-flex;align-items:center;gap:6px;color:#3b82f6;white-space:nowrap;'
  anchorLabel.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="3"/><line x1="12" y1="22" x2="12" y2="8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/></svg><span style="color:var(--hb-fg);">Harbor Flow</span>'

  const titleInput = document.createElement('input')
  titleInput.className = 'hb-title-input'
  titleInput.value = currentModel.spec.name
  titleInput.disabled = doc.readOnly
  titleInput.addEventListener('change', () => {
    commitSpecChange((spec) => {
      spec.name = titleInput.value.trim() || 'Harbor Pipeline'
    })
  })

  const modeSwitch = document.createElement('div')
  modeSwitch.className = 'hb-mode-switch'
  const mkModeBtn = (mode: 'guided' | 'canvas', svgIcon: string, text: string, tip: string) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `hb-mode-btn ${editorViewMode === mode ? 'active' : ''}`
    b.title = tip
    b.style.display = 'inline-flex'
    b.style.alignItems = 'center'
    b.style.gap = '6px'
    b.innerHTML = `${svgIcon}<span>${text}</span>`
    b.addEventListener('click', () => {
      editorViewMode = mode
      renderAll()
      if (mode === 'canvas') {
        requestAnimationFrame(() => fitToViewport())
      }
    })
    return b
  }
  const listSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>'
  const graphSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="9" y="15" width="6" height="6" rx="1"/><path d="M9 6h6"/><path d="M6 9v3a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V9"/></svg>'
  modeSwitch.append(
    mkModeBtn(
      'guided',
      listSvg,
      isZh ? '列表视图 · 步骤编排' : 'List View · Steps',
      isZh
        ? '日常推荐：按先后顺序查看、上下移动、插删环节及配置参数（与画布视图实时互通）'
        : 'Reorder, insert, remove and configure stages in a clean linear list'
    ),
    mkModeBtn(
      'canvas',
      graphSvg,
      isZh ? '画布视图 · 分支连线' : 'Graph View · DAG',
      isZh
        ? '进阶连线：查看与编辑多路条件分流、打回回环连线与节点坐标（与列表视图实时互通）'
        : 'Inspect and wire multi-branch routing and rework loops visually'
    )
  )

  const health = validatePipeline(currentModel.spec)
  const healthBadge = document.createElement('span')
  healthBadge.className = `hb-health-pill ${health.ok ? 'ok' : 'warn'}`
  healthBadge.textContent = health.message

  titleGroup.append(anchorLabel, modeSwitch, titleInput, healthBadge)

  const btns = document.createElement('div')
  btns.className = 'hb-toolbar-btns'

  const makeBtn = (label: string, cls: string, onClick: () => void) => {
    const b = document.createElement('button')
    b.className = `hb-btn ${cls}`.trim()
    b.textContent = label
    b.addEventListener('click', onClick)
    return b
  }

  if (editorViewMode === 'canvas') {
    const zoomGroup = document.createElement('div')
    zoomGroup.className = 'hb-zoom-group'
    const mkZoomBtn = (txt: string, title: string, fn: () => void) => {
      const b = document.createElement('button')
      b.textContent = txt
      b.title = title
      b.addEventListener('click', fn)
      return b
    }
    zoomGroup.append(
      mkZoomBtn('−', 'Zoom Out', () => {
        zoom = Math.max(0.35, Number((zoom - 0.15).toFixed(2)))
        applyStageTransform()
        renderTopbarAndPalette()
      }),
      mkZoomBtn(`${Math.round(zoom * 100)}%`, 'Reset 100%', () => {
        zoom = 1
        panX = 30
        panY = 30
        applyStageTransform()
        renderTopbarAndPalette()
      }),
      mkZoomBtn('+', 'Zoom In', () => {
        zoom = Math.min(1.6, Number((zoom + 0.15).toFixed(2)))
        applyStageTransform()
        renderTopbarAndPalette()
      }),
      mkZoomBtn(isZh ? '适应全图' : 'Fit View', 'Fit Entire Pipeline', fitToViewport)
    )
    btns.append(zoomGroup, makeBtn(isZh ? '自动排版' : 'Auto-Layout', '', autoLayoutTopological))
  }

  btns.append(
    makeBtn(isZh ? '撤销' : 'Undo', '', undo),
    makeBtn(isZh ? '重做' : 'Redo', '', redo),
    makeBtn(
      showYamlPreview ? (isZh ? '收起 YAML' : 'Hide YAML') : isZh ? 'YAML 源码' : 'YAML Split',
      showYamlPreview ? 'primary' : '',
      () => {
        showYamlPreview = !showYamlPreview
        renderAll()
      }
    )
  )
  topbar.append(titleGroup, btns)

  palette.style.display = editorViewMode === 'canvas' ? 'flex' : 'none'
  palette.replaceChildren()
  const palTitle = document.createElement('span')
  palTitle.style.cssText = 'font-size:11px;color:var(--hb-muted);margin-right:4px;white-space:nowrap;'
  palTitle.textContent = isZh ? '+ 点击添加流程节点:' : '+ Add Stage Node:'
  palette.append(palTitle)

  for (const item of NODE_CATALOG) {
    const chip = document.createElement('button')
    chip.className = 'hb-chip'
    const dot = document.createElement('span')
    dot.className = 'hb-dot'
    dot.style.background = item.color
    const txt = document.createElement('span')
    txt.textContent = item.title
    chip.append(dot, txt)
    chip.addEventListener('click', () => addNodeOfKind(item.kind))
    palette.append(chip)
  }
}

function summarizeNodeTags(node: PipelineNode): string[] {
  const cfg = node.config
  if (
    node.kind === 'coding_agent' ||
    node.kind === 'cross_review_agent' ||
    node.kind === 'readonly_agent'
  ) {
    const tags: string[] = []
    if (typeof cfg.fixedAgent === 'string' && cfg.fixedAgent) {
      tags.push(`CLI: ${cfg.fixedAgent}${cfg.fixedModel ? `/${String(cfg.fixedModel)}` : ''}`)
    } else {
      const slotName = String(cfg.agentSlot ?? 'coder')
      const resolvedSlot = editorMeta.roleSlots.find((s) => s.slot === slotName)
      tags.push(
        resolvedSlot
          ? `${slotName} → ${resolvedSlot.agent}`
          : `${isZh ? '槽位' : 'slot'}: ${slotName}`
      )
    }
    if (Array.isArray(cfg.sopFiles) && cfg.sopFiles.length > 0) {
      tags.push(`SOP: ${cfg.sopFiles.length}`)
    }
    if (node.kind === 'readonly_agent' && cfg.dualTrackSanitize !== false) {
      tags.push(isZh ? '双轨脱敏' : 'leak-guard')
    }
    if (node.kind === 'cross_review_agent' && cfg.enforceDistinctAgent !== false) {
      tags.push(isZh ? '强制异构' : 'distinct')
    }
    return tags
  }
  if (node.kind === 'condition_router') {
    const field = cfg.field === 'reviewVerdict' ? (isZh ? '复核结论' : 'review') : isZh ? '初审结论' : 'triage'
    const tags = [field]
    if (cfg.field === 'reviewVerdict') {
      tags.push(`${isZh ? '上限' : 'max'}: ${String(cfg.maxLoopCount ?? 2)}${isZh ? '轮' : 'x'}`)
    }
    return tags
  }
  if (node.kind === 'human_gate') {
    const channels: string[] = []
    if (cfg.notifyDesktop !== false) channels.push(isZh ? '桌面' : 'Desktop')
    if (cfg.notifyIm !== false) channels.push('IM')
    return [channels.join('+') || 'Gate']
  }
  if (node.kind === 'issue_source') {
    const sec = Number(cfg.pollIntervalSec ?? 120)
    return [
      sec > 0 ? `${sec}s ${isZh ? '轮询' : 'poll'}` : isZh ? '手动拉取' : 'manual',
      cfg.acquireGitLock !== false ? 'Git-Lock' : 'No-Lock'
    ]
  }
  if (node.kind === 'context_enricher') {
    return ['BM25', isZh ? '契约+记忆' : 'Contracts+Mem']
  }
  if (node.kind === 'linked_pr_group') {
    return [cfg.respectRepoTopology !== false ? (isZh ? '拓扑顺序' : 'topo-order') : 'parallel']
  }
  if (node.kind === 'release_and_close') {
    const m = String(cfg.mode ?? 'release_and_close')
    return [
      m === 'reply_wait_feedback'
        ? isZh
          ? '追问反馈'
          : 'await-info'
        : m === 'close_invalid'
          ? isZh
            ? '关闭无效单'
            : 'auto-close'
          : isZh
            ? '发Tag+关单+沉淀'
            : 'tag+close+mem'
    ]
  }
  return []
}

function renderEdgesSvg(): void {
  svgEdges.replaceChildren()
  const defs = document.createElementNS(svgNS, 'defs')
  const makeMarker = (id: string, color: string) => {
    const marker = document.createElementNS(svgNS, 'marker')
    marker.setAttribute('id', id)
    marker.setAttribute('viewBox', '0 0 10 10')
    marker.setAttribute('refX', '9')
    marker.setAttribute('refY', '5')
    marker.setAttribute('markerWidth', '6')
    marker.setAttribute('markerHeight', '6')
    marker.setAttribute('orient', 'auto-start-reverse')
    const p = document.createElementNS(svgNS, 'path')
    p.setAttribute('d', 'M 0 1 L 10 5 L 0 9 z')
    p.setAttribute('fill', color)
    marker.append(p)
    return marker
  }
  defs.append(
    makeMarker('hb-arrow-norm', '#64748b'),
    makeMarker('hb-arrow-sel', '#3b82f6'),
    makeMarker('hb-arrow-loop', '#f59e0b')
  )
  svgEdges.append(defs)

  const nodeMap = new Map(currentModel.spec.nodes.map((n) => [n.id, n]))

  for (const edge of currentModel.spec.edges) {
    const fromNode = nodeMap.get(edge.from)
    const toNode = nodeMap.get(edge.to)
    if (!fromNode || !toNode) continue

    const x1 = fromNode.position.x + NODE_WIDTH
    const y1 = fromNode.position.y + NODE_HEIGHT / 2
    const x2 = toNode.position.x
    const y2 = toNode.position.y + NODE_HEIGHT / 2

    const isRetryHint = Boolean(edge.label && /retry|blocker|rework/i.test(edge.label))
    const isLeftward = toNode.position.x + NODE_WIDTH <= fromNode.position.x
    const isTierWrapForward = isLeftward && !isRetryHint && y2 - y1 >= 180
    const isBackwardLoop = isLeftward && !isTierWrapForward

    let d: string
    let midX: number
    let midY: number

    if (isTierWrapForward) {
      // Smooth S-corridor route between Tier 1 and Tier 2 (never crosses any node card!)
      const laneY = y2 - NODE_HEIGHT / 2 - 48
      d = [
        `M ${x1} ${y1}`,
        `C ${x1 + 52} ${y1}, ${x1 + 52} ${laneY}, ${x1 - 24} ${laneY}`,
        `L ${x2 + 24} ${laneY}`,
        `C ${x2 - 52} ${laneY}, ${x2 - 52} ${y2}, ${x2} ${y2}`
      ].join(' ')
      midX = (x1 + x2) / 2
      midY = laneY
    } else if (isBackwardLoop) {
      const archY = Math.max(y1, y2) + 118
      d = `M ${x1} ${y1} C ${x1 + 76} ${archY}, ${x2 - 76} ${archY}, ${x2} ${y2}`
      midX = (x1 + x2) / 2
      midY = archY - 24
    } else {
      const dx = Math.max(54, Math.abs(x2 - x1) * 0.48)
      d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
      midX = (x1 + x2) / 2
      midY = Math.abs(y2 - y1) < 8 ? y1 - 14 : (y1 + y2) / 2 - 8
    }

    const isSelected = selectedEdgeId === edge.id
    const visiblePath = document.createElementNS(svgNS, 'path')
    visiblePath.setAttribute('d', d)
    visiblePath.setAttribute('fill', 'none')
    visiblePath.setAttribute(
      'stroke',
      isSelected ? '#3b82f6' : isBackwardLoop ? '#f59e0b' : '#64748b'
    )
    visiblePath.setAttribute('stroke-width', isSelected ? '2.8' : '2')
    if (isBackwardLoop) visiblePath.setAttribute('stroke-dasharray', '6 4')
    visiblePath.setAttribute(
      'marker-end',
      isSelected ? 'url(#hb-arrow-sel)' : isBackwardLoop ? 'url(#hb-arrow-loop)' : 'url(#hb-arrow-norm)'
    )

    const hitPath = document.createElementNS(svgNS, 'path')
    hitPath.setAttribute('d', d)
    hitPath.setAttribute('class', 'edge-hit')
    hitPath.addEventListener('pointerdown', (ev) => ev.stopPropagation())
    hitPath.addEventListener('click', (ev) => {
      ev.stopPropagation()
      selectedEdgeId = edge.id
      selectedNodeId = null
      renderAll()
    })

    svgEdges.append(visiblePath, hitPath)

    if (edge.label) {
      const shownEdgeText = displayEdgeLabel(edge.label)
      const charWidth = /[\u4e00-\u9fa5]/.test(shownEdgeText) ? 11.5 : 6.6
      const pillW = Math.max(40, shownEdgeText.length * charWidth + 14)
      const pillRect = document.createElementNS(svgNS, 'rect')
      pillRect.setAttribute('x', String(midX - pillW / 2))
      pillRect.setAttribute('y', String(midY - 10))
      pillRect.setAttribute('width', String(pillW))
      pillRect.setAttribute('height', '16')
      pillRect.setAttribute('rx', '4')
      pillRect.setAttribute('fill', 'rgba(13, 16, 23, 0.9)')
      pillRect.setAttribute(
        'stroke',
        isSelected ? '#3b82f6' : isBackwardLoop ? 'rgba(245, 158, 11, 0.45)' : 'rgba(148, 163, 184, 0.25)'
      )
      pillRect.setAttribute('stroke-width', '1')
      pillRect.style.pointerEvents = 'none'

      const labelText = document.createElementNS(svgNS, 'text')
      labelText.setAttribute('x', String(midX))
      labelText.setAttribute('y', String(midY + 1.5))
      labelText.setAttribute('text-anchor', 'middle')
      labelText.setAttribute(
        'fill',
        isSelected ? '#60a5fa' : isBackwardLoop ? '#fbbf24' : '#cbd5e1'
      )
      labelText.setAttribute('font-size', '10')
      labelText.setAttribute('font-weight', '600')
      labelText.style.pointerEvents = 'none'
      labelText.textContent = shownEdgeText
      svgEdges.append(pillRect, labelText)
    }
  }

  // Live Drag-to-Connect Guide Wire!
  if (dragWireState) {
    const srcNode = nodeMap.get(dragWireState.fromNodeId)
    if (srcNode) {
      const x1 = srcNode.position.x + NODE_WIDTH
      const y1 = srcNode.position.y + NODE_HEIGHT / 2
      const x2 = dragWireState.curX
      const y2 = dragWireState.curY
      const dx = Math.max(50, Math.abs(x2 - x1) * 0.45)
      const previewPath = document.createElementNS(svgNS, 'path')
      previewPath.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`)
      previewPath.setAttribute('fill', 'none')
      previewPath.setAttribute('stroke', '#3b82f6')
      previewPath.setAttribute('stroke-width', '2.4')
      previewPath.setAttribute('stroke-dasharray', '5 4')
      previewPath.setAttribute('marker-end', 'url(#hb-arrow-sel)')
      svgEdges.append(previewPath)
    }
  }
}

function renderCanvas(): void {
  applyStageTransform()
  renderEdgesSvg()
  nodesLayer.replaceChildren()

  const isWiringAny = Boolean(clickWiringFromNodeId || dragWireState)

  for (const node of currentModel.spec.nodes) {
    const meta = metaForKind(node.kind)
    const isDropTarget = dragWireState?.hoverNodeId === node.id
    const card = document.createElement('div')
    card.className = `hb-node${selectedNodeId === node.id ? ' selected' : ''}${
      isDropTarget ? ' drop-target' : ''
    }`
    card.dataset.nodeId = node.id
    card.style.left = `${node.position.x}px`
    card.style.top = `${node.position.y}px`

    const head = document.createElement('div')
    head.className = 'hb-node-head'
    const badge = document.createElement('span')
    badge.className = 'hb-badge'
    badge.style.background = meta.color
    badge.textContent = meta.badge

    const editHintSpan = document.createElement('span')
    editHintSpan.className = 'hb-node-id'
    editHintSpan.textContent = isZh ? '点击配置 ›' : 'Configure ›'
    head.append(badge, editHintSpan)

    const labelDiv = document.createElement('div')
    labelDiv.className = 'hb-node-label'
    labelDiv.textContent = displayNodeLabel(node)

    const tagsDiv = document.createElement('div')
    tagsDiv.className = 'hb-node-tags'
    for (const tagText of summarizeNodeTags(node)) {
      const tSpan = document.createElement('span')
      tSpan.className = 'hb-node-tag'
      tSpan.textContent = tagText
      tagsDiv.append(tSpan)
    }

    const inPort = document.createElement('div')
    inPort.className = `hb-port in${
      isWiringAny && clickWiringFromNodeId !== node.id && dragWireState?.fromNodeId !== node.id
        ? ' accepting'
        : ''
    }`
    inPort.title = isZh ? '输入端口（拖线至此或点击完成连线）' : 'Input port'
    inPort.addEventListener('pointerdown', (ev) => ev.stopPropagation())
    inPort.addEventListener('click', (ev) => {
      ev.stopPropagation()
      if (clickWiringFromNodeId && clickWiringFromNodeId !== node.id) {
        const fromId = clickWiringFromNodeId
        clickWiringFromNodeId = null
        connectNodes(fromId, node.id)
      }
    })

    const outPort = document.createElement('div')
    outPort.className = `hb-port out${
      clickWiringFromNodeId === node.id || dragWireState?.fromNodeId === node.id ? ' wiring' : ''
    }`
    outPort.title = isZh ? '按住拖拽至目标节点连线（或点击连线）' : 'Drag to target node (or click) to wire'

    // Support BOTH Drag-to-Connect AND Click-to-Connect on output port!
    outPort.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || doc.readOnly) return
      ev.stopPropagation()
      ev.preventDefault()
      const startPt = clientToStageCoords(ev.clientX, ev.clientY)
      let dragged = false
      dragWireState = {
        fromNodeId: node.id,
        curX: startPt.x,
        curY: startPt.y,
        hoverNodeId: null
      }

      const onMove = (me: PointerEvent) => {
        const pt = clientToStageCoords(me.clientX, me.clientY)
        if (Math.hypot(pt.x - startPt.x, pt.y - startPt.y) > 6) dragged = true
        let hovered: string | null = null
        for (const candidate of currentModel.spec.nodes) {
          if (candidate.id === node.id) continue
          if (
            pt.x >= candidate.position.x - 16 &&
            pt.x <= candidate.position.x + NODE_WIDTH + 12 &&
            pt.y >= candidate.position.y - 12 &&
            pt.y <= candidate.position.y + NODE_HEIGHT + 12
          ) {
            hovered = candidate.id
            break
          }
        }
        dragWireState = { fromNodeId: node.id, curX: pt.x, curY: pt.y, hoverNodeId: hovered }
        renderEdgesSvg()
        nodesLayer.querySelectorAll<HTMLElement>('.hb-node').forEach((el) => {
          el.classList.toggle('drop-target', el.dataset.nodeId === hovered)
        })
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        const targetId = dragWireState?.hoverNodeId ?? null
        dragWireState = null
        if (dragged) {
          clickWiringFromNodeId = null
          if (targetId) {
            connectNodes(node.id, targetId)
          } else {
            renderCanvas()
          }
        } else {
          // Was a click -> toggle click-to-connect mode
          clickWiringFromNodeId = clickWiringFromNodeId === node.id ? null : node.id
          renderCanvas()
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    card.append(inPort, head, labelDiv, tagsDiv, outPort)

    // Node Click / Drag Positioning
    card.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return
      ev.stopPropagation()

      if (clickWiringFromNodeId && clickWiringFromNodeId !== node.id) {
        const fromId = clickWiringFromNodeId
        clickWiringFromNodeId = null
        connectNodes(fromId, node.id)
        return
      }

      selectedNodeId = node.id
      selectedEdgeId = null
      renderDrawer()
      nodesLayer.querySelectorAll('.hb-node').forEach((el) => el.classList.remove('selected'))
      card.classList.add('selected')

      if (doc.readOnly) return
      const startX = ev.clientX
      const startY = ev.clientY
      const origX = node.position.x
      const origY = node.position.y
      let moved = false
      const beforeDrag = cloneModel(currentModel)

      const onMove = (me: PointerEvent) => {
        const dx = (me.clientX - startX) / zoom
        const dy = (me.clientY - startY) / zoom
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true
        if (!moved) return
        node.position.x = Math.max(10, Math.round((origX + dx) / 10) * 10)
        node.position.y = Math.max(10, Math.round((origY + dy) / 10) * 10)
        card.style.left = `${node.position.x}px`
        card.style.top = `${node.position.y}px`
        renderEdgesSvg()
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        if (moved) {
          undoStack.push(beforeDrag)
          redoStack.length = 0
          doc.change(currentModel)
          if (showYamlPreview) yamlPane.textContent = stringifyYaml(currentModel.spec)
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    nodesLayer.append(card)
  }

  hintBar.textContent = clickWiringFromNodeId
    ? isZh
      ? `正在从 [${clickWiringFromNodeId}] 连线：点击任意目标节点完成连接（点击空白处取消）`
      : `Wiring from [${clickWiringFromNodeId}]: click any target node to connect`
    : isZh
      ? '按住空白处拖拽平移画布 · Cmd/Ctrl+滚轮缩放 · 按住节点右侧圆点拖拽拉线 · 点击节点配置策略'
      : 'Drag canvas to pan · Cmd/Ctrl+Wheel to zoom · Drag right port to wire · Click node to configure'
}

// ============================================================================
// Structured Visual Node & Edge Property Inspector (No Raw JSON Typing Needed!)
// ============================================================================

function renderDrawer(): void {
  drawer.replaceChildren()
  if (editorViewMode !== 'canvas') {
    drawer.classList.add('hidden')
    return
  }
  drawer.classList.remove('hidden')

  const selectedNode = currentModel.spec.nodes.find((n) => n.id === selectedNodeId) ?? null
  const selectedEdge = currentModel.spec.edges.find((e) => e.id === selectedEdgeId) ?? null

  if (selectedNode) {
    renderNodeInspector(selectedNode)
  } else if (selectedEdge) {
    renderEdgeInspector(selectedEdge)
  } else {
    renderCanvasOverviewGuide()
  }
}

function renderCanvasOverviewGuide(): void {
  const head = document.createElement('div')
  head.className = 'hb-drawer-head'
  const titleEl = document.createElement('strong')
  titleEl.style.fontSize = '13px'
  titleEl.textContent = isZh ? '自由画布说明 & 支持的 9 类节点' : 'Canvas Guide & 9 Stage Capabilities'
  head.append(titleEl)
  drawer.append(head)

  const tip = document.createElement('div')
  tip.style.cssText = 'font-size:11.5px;color:var(--hb-muted);line-height:1.5;'
  tip.textContent = isZh
    ? '• 点击画布中任意节点或连线即可在此处编辑具体策略。\n• 顶部「列表视图」与「画布视图」是同一份流水线的两种平行视角：日常上下调序、插删步骤切到「列表视图」更直观。\n• 下方是系统支持的全部 9 类流程节点积木，可随时点击添加：'
    : 'Click any node or wire on the canvas to configure it. List View and Graph View edit the exact same pipeline in real time:'
  tip.style.whiteSpace = 'pre-line'
  drawer.append(tip)

  for (const cat of NODE_CATALOG) {
    const box = document.createElement('div')
    box.className = 'hb-guide-item'
    const top = document.createElement('div')
    top.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;'
    const left = document.createElement('div')
    left.style.cssText = 'display:flex;align-items:center;gap:6px;'
    const badge = document.createElement('span')
    badge.className = 'hb-badge'
    badge.style.background = cat.color
    badge.textContent = cat.badge
    const name = document.createElement('strong')
    name.style.fontSize = '12px'
    name.textContent = cat.title
    left.append(badge, name)

    const addBtn = document.createElement('button')
    addBtn.className = 'hb-btn'
    addBtn.style.padding = '2px 7px'
    addBtn.textContent = isZh ? '+ 添加' : '+ Add'
    addBtn.addEventListener('click', () => addNodeOfKind(cat.kind))
    top.append(left, addBtn)

    const desc = document.createElement('div')
    desc.style.cssText = 'font-size:11px;color:var(--hb-muted);line-height:1.4;'
    desc.textContent = isZh ? cat.descZh : cat.descEn
    box.append(top, desc)
    drawer.append(box)
  }
}

function renderNodeInspector(node: PipelineNode): void {
  const head = document.createElement('div')
  head.className = 'hb-drawer-head'
  const titleEl = document.createElement('strong')
  titleEl.style.fontSize = '13px'
  titleEl.textContent = isZh ? `节点配置 · ${metaForKind(node.kind).title}` : `Configure · ${metaForKind(node.kind).title}`
  const closeBtn = document.createElement('button')
  closeBtn.className = 'hb-btn'
  closeBtn.style.padding = '2px 7px'
  closeBtn.textContent = '×'
  closeBtn.addEventListener('click', () => {
    selectedNodeId = null
    renderAll()
  })
  head.append(titleEl, closeBtn)
  drawer.append(head)

  // Common: Display Label & Node Kind
  drawer.append(
    makeTextInput(isZh ? '节点显示名称' : 'Node Display Name', node.label, (val) => {
      commitSpecChange((spec) => {
        const t = spec.nodes.find((n) => n.id === node.id)
        if (t && val.trim()) t.label = val.trim()
      })
    }),
    makeSelect(
      isZh ? '节点职责类型' : 'Stage Type',
      node.kind,
      NODE_CATALOG.map((c) => ({ value: c.kind, label: `${c.badge} — ${c.title}` })),
      (val) => {
        const meta = metaForKind(val as PipelineNodeKind)
        commitSpecChange((spec) => {
          const t = spec.nodes.find((n) => n.id === node.id)
          if (t) {
            t.kind = val as PipelineNodeKind
            t.config = { ...meta.defaultConfig, ...t.config }
          }
        })
      }
    )
  )

  // Kind-specific visual forms!
  renderKindSpecificFormInto(node, drawer)

  // Collapsible Advanced Raw JSON (hidden by default!)
  const rawDetails = document.createElement('details')
  rawDetails.className = 'hb-raw-json'
  const summary = document.createElement('summary')
  summary.textContent = isZh ? '高级原始参数 (JSON)' : 'Advanced Raw Config (JSON)'
  rawDetails.append(
    summary,
    makeTextarea('', JSON.stringify(node.config, null, 2), (val) => {
      try {
        const parsed = JSON.parse(val) as Record<string, unknown>
        commitSpecChange((spec) => {
          const t = spec.nodes.find((n) => n.id === node.id)
          if (t) t.config = parsed
        })
      } catch {
        // wait until valid JSON
      }
    })
  )
  drawer.append(rawDetails)

  const delBtn = document.createElement('button')
  delBtn.className = 'hb-btn danger'
  delBtn.textContent = isZh ? '删除此节点及相连连线' : 'Delete Node & Attached Wires'
  delBtn.addEventListener('click', () => {
    const id = node.id
    selectedNodeId = null
    commitSpecChange((spec) => {
      spec.nodes = spec.nodes.filter((n) => n.id !== id)
      spec.edges = spec.edges.filter((e) => e.from !== id && e.to !== id)
    })
  })
  drawer.append(delBtn)
}

function renderKindSpecificFormInto(node: PipelineNode, container: HTMLElement): void {
  if (node.kind === 'issue_source') {
    renderIssueSourceForm(node, container)
  } else if (node.kind === 'context_enricher') {
    renderContextEnricherForm(node, container)
  } else if (
    node.kind === 'readonly_agent' ||
    node.kind === 'coding_agent' ||
    node.kind === 'cross_review_agent'
  ) {
    renderAgentNodeForm(node, container)
  } else if (node.kind === 'condition_router') {
    renderConditionRouterForm(node, container)
  } else if (node.kind === 'human_gate') {
    renderHumanGateForm(node, container)
  } else if (node.kind === 'linked_pr_group') {
    renderLinkedPrGroupForm(node, container)
  } else if (node.kind === 'release_and_close') {
    renderReleaseNodeForm(node, container)
  }
}

function renderIssueSourceForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  const filterArr = Array.isArray(cfg.filterLabels) ? cfg.filterLabels.map(String) : []
  const excludeArr = Array.isArray(cfg.excludeLabels) ? cfg.excludeLabels.map(String) : ['invalid', 'wontfix']

  container.append(
    makeSelect(
      isZh ? '后台自动轮询周期' : 'Background Poll Interval',
      String(cfg.pollIntervalSec ?? 120),
      [
        { value: '0', label: isZh ? '仅手动点击拉取 (0s)' : 'Manual Only (0s)' },
        { value: '60', label: isZh ? '每 1 分钟 (60s)' : 'Every 1 min (60s)' },
        { value: '120', label: isZh ? '每 2 分钟 (120s · 推荐)' : 'Every 2 min (120s)' },
        { value: '300', label: isZh ? '每 5 分钟 (300s)' : 'Every 5 min (300s)' },
        { value: '900', label: isZh ? '每 15 分钟 (900s)' : 'Every 15 min (900s)' }
      ],
      (v) => setCfg(node.id, 'pollIntervalSec', Number(v))
    ),
    makeSwitch(
      isZh ? '启用无服务端 Git 原子分布式抢单锁' : 'Acquire Git-CAS Distributed Task Lock',
      cfg.acquireGitLock !== false,
      (v) => setCfg(node.id, 'acquireGitLock', v)
    ),
    makeTextInput(
      isZh ? '仅拉取包含这些标签的 Issue (逗号分隔，留空不限)' : 'Required Labels (comma-separated)',
      filterArr.join(', '),
      (v) =>
        setCfg(
          node.id,
          'filterLabels',
          v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
    ),
    makeTextInput(
      isZh ? '自动忽略包含这些标签的 Issue' : 'Excluded Labels (comma-separated)',
      excludeArr.join(', '),
      (v) =>
        setCfg(
          node.id,
          'excludeLabels',
          v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
    )
  )
}

function renderContextEnricherForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  container.append(
    makeSwitch(
      isZh ? '检索历史已关闭相似 Issue 归因 (BM25)' : 'Search Similar Historical Issues',
      cfg.includeSimilarIssues !== false,
      (v) => setCfg(node.id, 'includeSimilarIssues', v)
    ),
    makeSwitch(
      isZh ? '扫描跨子仓 API 接口契约快照 (OpenAPI/Proto/Types)' : 'Include Cross-Repo API Contracts',
      cfg.includeRepoContracts !== false,
      (v) => setCfg(node.id, 'includeRepoContracts', v)
    ),
    makeSwitch(
      isZh ? '注入主仓 .harbor/memory 防坑工程记忆' : 'Inject Repo Engineering Memory Lessons',
      cfg.includeLessonsMemory !== false,
      (v) => setCfg(node.id, 'includeLessonsMemory', v)
    ),
    makeSelect(
      isZh ? '单次最多注入防坑规则条数' : 'Max Injected Memory Rules',
      String(cfg.maxLessons ?? 5),
      ['3', '5', '8', '12'].map((n) => ({ value: n, label: `${n} ${isZh ? '条' : 'rules'}` })),
      (v) => setCfg(node.id, 'maxLessons', Number(v))
    )
  )
}

function renderAgentNodeForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  const hasFixed = typeof cfg.fixedAgent === 'string' && cfg.fixedAgent.length > 0
  const defaultSlot =
    node.kind === 'readonly_agent'
      ? 'triage'
      : node.kind === 'cross_review_agent'
        ? 'reviewer'
        : 'coder'
  const curSlot = String(cfg.agentSlot ?? defaultSlot)

  const slotChoices = editorMeta.roleSlots.map((s) => ({
    value: s.slot,
    label: `${s.slot} (${isZh ? '本机当前绑定' : 'local'}: ${s.agent}${s.model ? ` · ${s.model}` : ''} · ${s.effort})`
  }))
  if (!slotChoices.some((c) => c.value === curSlot)) {
    slotChoices.push({
      value: curSlot,
      label: `${curSlot} (${isZh ? '自定义角色槽位' : 'custom slot'})`
    })
  }
  slotChoices.push({
    value: '__new_slot__',
    label: isZh ? '+ 新建专属角色槽位 (如 security / architect)…' : '+ Create Dedicated Role Slot…'
  })

  const slotWrap = makeSelect(
    isZh ? '绑定的角色槽位（随主仓 Git 共享，推荐）' : 'Assigned Role Slot (Team-Portable)',
    hasFixed ? curSlot : curSlot,
    slotChoices,
    (val) => {
      if (val === '__new_slot__') {
        const customName = node.kind === 'cross_review_agent' ? 'security_review' : `stage_${node.id.replace(/^node_/, '')}`
        commitSpecChange((spec) => {
          const t = spec.nodes.find((n) => n.id === node.id)
          if (!t) return
          delete t.config.fixedAgent
          delete t.config.fixedModel
          delete t.config.fixedEffort
          t.config.agentSlot = customName
        })
        return
      }
      commitSpecChange((spec) => {
        const t = spec.nodes.find((n) => n.id === node.id)
        if (!t) return
        delete t.config.fixedAgent
        delete t.config.fixedModel
        delete t.config.fixedEffort
        t.config.agentSlot = val
      })
    }
  )
  const slotHint = document.createElement('div')
  slotHint.style.cssText = 'font-size:10.5px;color:var(--hb-muted);line-height:1.45;margin-top:2px;'
  slotHint.textContent = isZh
    ? '提示：流水线仅记录角色槽位名；每位开发者在右侧边栏「配置与编排」中为各槽位绑定自己电脑上的 CLI 与模型。'
    : 'Pipeline stores the portable slot name; each developer maps slots to local CLIs/models in the sidebar Setup tab.'
  slotWrap.append(slotHint)
  container.append(slotWrap)

  const isStandardSlot = curSlot === 'triage' || curSlot === 'coder' || curSlot === 'reviewer'
  if (!isStandardSlot && !hasFixed) {
    container.append(
      makeTextInput(
        isZh ? '自定义槽位标识名（保存后自动出现在侧边栏角色列表中）' : 'Custom Slot Key (auto-synced to Sidebar)',
        curSlot,
        (val) => {
          const clean = val.trim().replace(/[^a-zA-Z0-9_-]/g, '')
          if (clean) setCfg(node.id, 'agentSlot', clean)
        }
      )
    )
  }

  // Role Prompt File selector + Live Markdown Preview + Open in Editor button
  const curRole = String(
    cfg.roleFile ??
      (node.kind === 'readonly_agent'
        ? '.harbor/roles/triage.md'
        : node.kind === 'cross_review_agent'
          ? '.harbor/roles/reviewer.md'
          : '.harbor/roles/coder.md')
  )
  const roleOpts = [...new Set([...editorMeta.roleFiles, curRole])].map((r) => ({ value: r, label: r }))
  const roleField = makeSelect(
    isZh ? '角色人设指令文件 (Role Prompt)' : 'Role Prompt File',
    curRole,
    roleOpts,
    (r) => setCfg(node.id, 'roleFile', r)
  )
  const roleActionRow = document.createElement('div')
  roleActionRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;'
  const previewText = editorMeta.filePreviews?.[curRole]
  const rolePreviewHint = document.createElement('span')
  rolePreviewHint.style.cssText =
    'font-size:10.5px;color:var(--hb-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;'
  rolePreviewHint.textContent = previewText
    ? previewText.replace(/\s+/g, ' ').slice(0, 72)
    : isZh
      ? '可在编辑器中打开查看或自定义角色系统提示词'
      : 'Open in editor to customize role system prompt'
  const openRoleBtn = document.createElement('button')
  openRoleBtn.type = 'button'
  openRoleBtn.className = 'hb-btn'
  openRoleBtn.style.cssText = 'padding:2px 8px;font-size:10.5px;'
  openRoleBtn.textContent = isZh ? '打开文件编辑 ↗' : 'Edit File ↗'
  openRoleBtn.addEventListener('click', () => {
    void orca.plugin.request('harbor.openWorkspaceFile', { relativePath: curRole })
  })
  roleActionRow.append(rolePreviewHint, openRoleBtn)
  roleField.append(roleActionRow)
  container.append(roleField)

  // Stage-specific inline supplemental prompt (no need to touch external .md files for quick customization!)
  const customPromptWrap = makeTextarea(
    isZh
      ? '此步骤补充专属指令 / 审查重点（可选，直接追加注入给本步 Agent）'
      : 'Stage-Specific Extra Instructions (optional, appended to prompt)',
    typeof cfg.customPrompt === 'string' ? cfg.customPrompt : '',
    (val) => setCfg(node.id, 'customPrompt', val.trim() || undefined)
  )
  customPromptWrap.style.gridColumn = '1 / -1'
  const taEl = customPromptWrap.querySelector('textarea')
  if (taEl) {
    taEl.style.minHeight = '58px'
    taEl.style.fontFamily = 'inherit'
    taEl.placeholder = isZh
      ? '例如：重点核查跨子仓鉴权错误码兼容性，修改接口必须同步补齐回归单测…'
      : 'e.g. Pay special attention to cross-repo auth token expiry & regression tests…'
  }
  container.append(customPromptWrap)

  if (node.kind === 'coding_agent' || node.kind === 'cross_review_agent') {
    const selectedSops = new Set(Array.isArray(cfg.sopFiles) ? cfg.sopFiles.map(String) : [])
    const allSops = [...new Set([...editorMeta.sopFiles, ...selectedSops])]
    const sopWrap = makeChecklist(
      isZh ? `挂载的项目 SOP 规范 (${selectedSops.size}/${allSops.length})` : 'Attached Workspace SOPs',
      allSops.map((s) => ({ value: s, label: s, checked: selectedSops.has(s) })),
      (nextChecked) => setCfg(node.id, 'sopFiles', nextChecked)
    )
    // Add quick "Open SOP" links inside checklist rows
    const rows = sopWrap.querySelectorAll('.hb-check-item')
    rows.forEach((row, idx) => {
      const sopPath = allSops[idx]
      if (!sopPath) return
      row.style.justifyContent = 'space-between'
      const editSopBtn = document.createElement('button')
      editSopBtn.type = 'button'
      editSopBtn.className = 'hb-btn'
      editSopBtn.style.cssText = 'padding:1px 6px;font-size:10px;'
      editSopBtn.textContent = isZh ? '查看 ↗' : 'Open ↗'
      editSopBtn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        void orca.plugin.request('harbor.openWorkspaceFile', { relativePath: sopPath })
      })
      row.append(editSopBtn)
    })
    container.append(sopWrap)
  }

  if (node.kind === 'coding_agent' && editorMeta.subRepos.length > 0) {
    const pinnedRepos = new Set(Array.isArray(cfg.pinnedSubRepos) ? cfg.pinnedSubRepos.map(String) : [])
    container.append(
      makeChecklist(
        isZh
          ? `限定作用子仓 (${pinnedRepos.size === 0 ? '默认按初审自动路由' : `仅限 ${pinnedRepos.size} 个子仓`})`
          : 'Scope to Sub-Repos (empty = auto from triage)',
        editorMeta.subRepos.map((sr) => ({
          value: sr.id,
          label: `${sr.name} (${sr.relativePath})`,
          checked: pinnedRepos.has(sr.id)
        })),
        (nextChecked) => setCfg(node.id, 'pinnedSubRepos', nextChecked)
      )
    )
  }

  if (node.kind === 'readonly_agent') {
    container.append(
      makeSwitch(
        isZh ? '双轨公私防泄密脱敏隔离' : 'Dual-Track Public Leak Sanitization',
        cfg.dualTrackSanitize !== false,
        (v) => setCfg(node.id, 'dualTrackSanitize', v)
      )
    )
  }
  if (node.kind === 'coding_agent') {
    container.append(
      makeSwitch(
        isZh ? '每个子仓创建独立隔离 Git Worktree' : 'Isolated Git Worktree per Sub-Repo',
        cfg.isolatedWorktrees !== false,
        (v) => setCfg(node.id, 'isolatedWorktrees', v)
      ),
      makeSwitch(
        isZh ? '触发套餐限流 (429) 自动切备用 Agent' : 'Auto-Failover on Subscription Quota Limit',
        cfg.enableFailover !== false,
        (v) => setCfg(node.id, 'enableFailover', v)
      )
    )
  }
  if (node.kind === 'cross_review_agent') {
    container.append(
      makeSwitch(
        isZh ? '强制使用与编码不同的异构 Agent 审查' : 'Enforce Distinct Reviewer Agent',
        cfg.enforceDistinctAgent !== false,
        (v) => setCfg(node.id, 'enforceDistinctAgent', v)
      ),
      makeSwitch(
        isZh ? '自动评估并建议 SemVer 发版级别标签' : 'Recommend SemVer Release Level',
        cfg.suggestReleaseLevel !== false,
        (v) => setCfg(node.id, 'suggestReleaseLevel', v)
      )
    )
  }

  // Optional collapsed single-machine CLI pin override (de-emphasized so it never clashes with Role Slots)
  const pinDetails = document.createElement('details')
  pinDetails.className = 'hb-raw-json'
  pinDetails.style.gridColumn = '1 / -1'
  if (hasFixed) pinDetails.open = true
  const pinSummary = document.createElement('summary')
  pinSummary.textContent = hasFixed
    ? isZh
      ? `高级覆盖（已启用）：此步骤固定锁定本机 ${String(cfg.fixedAgent)}`
      : `Advanced Override (Active): Pinned to ${String(cfg.fixedAgent)}`
    : isZh
      ? '高级覆盖：不走角色槽位，强制在此步硬编码指定某款 CLI（仅单人本机推荐）'
      : 'Advanced Override: Pin a specific local CLI directly to this step'
  pinDetails.append(pinSummary)

  const pinBody = document.createElement('div')
  pinBody.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;'
  pinBody.append(
    makeSwitch(
      isZh ? '在此步骤硬编码锁定具体 CLI（覆盖角色槽位）' : 'Override Role Slot with Fixed CLI',
      hasFixed,
      (enabled) => {
        commitSpecChange((spec) => {
          const t = spec.nodes.find((n) => n.id === node.id)
          if (!t) return
          if (enabled) {
            t.config.fixedAgent = editorMeta.agents.find((a) => a.installed)?.id ?? 'codex'
          } else {
            delete t.config.fixedAgent
            delete t.config.fixedModel
            delete t.config.fixedEffort
          }
        })
      }
    )
  )
  if (hasFixed) {
    const curAgent = String(cfg.fixedAgent) as OrcaAgentKind
    const agentMeta = editorMeta.agents.find((a) => a.id === curAgent)
    const agentOptions = editorMeta.agents.map((a) => ({
      value: a.id,
      label: `${a.installed ? '✓ ' : ''}${a.name}${a.installed ? '' : isZh ? ' (未安装)' : ' (not installed)'}`
    }))
    pinBody.append(
      makeSelect(isZh ? '锁定执行 CLI' : 'Pinned CLI', curAgent, agentOptions, (ag) => {
        commitSpecChange((spec) => {
          const t = spec.nodes.find((n) => n.id === node.id)
          if (t) {
            t.config.fixedAgent = ag
            t.config.fixedModel = ''
          }
        })
      })
    )
    const mergedModels = getMergedModelChoices(agentMeta?.models ?? [], isZh)
    if (mergedModels.length > 0) {
      pinBody.append(
        makeSelect(
          isZh ? '锁定模型' : 'Pinned Model',
          String(cfg.fixedModel ?? ''),
          [
            { value: '', label: isZh ? '跟随软件默认模型' : 'Client Default Model' },
            ...mergedModels.map((m) => ({ value: m.id, label: m.label }))
          ],
          (m) => setCfg(node.id, 'fixedModel', m)
        )
      )
    }
    pinBody.append(
      makeSelect(
        isZh ? '思考深度' : 'Thinking Depth',
        String(cfg.fixedEffort ?? 'high'),
        ['low', 'medium', 'high', 'xhigh', 'max'].map((e) => ({
          value: e,
          label: formatEffortLabel(e, isZh)
        })),
        (ef) => setCfg(node.id, 'fixedEffort', ef)
      )
    )
  }
  pinDetails.append(pinBody)
  container.append(pinDetails)
}

function renderConditionRouterForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  const field = String(cfg.field ?? 'triageVerdict')

  container.append(
    makeSelect(
      isZh ? '分支路由判定依据' : 'Routing Decision Source',
      field,
      [
        { value: 'triageVerdict', label: isZh ? 'AI 初审结论 (有效推进 / 追问反馈 / 无效关单)' : 'Triage Verdict (proceed / needs_info / invalid)' },
        { value: 'reviewVerdict', label: isZh ? '异构复核结论 (通过 / 阻塞打回 / 超限转人工)' : 'Review Verdict (approved / blocker / escalate)' }
      ],
      (nextField) => {
        commitSpecChange((spec) => {
          const t = spec.nodes.find((n) => n.id === node.id)
          if (t) t.config.field = nextField
        })
      }
    )
  )

  if (field === 'reviewVerdict') {
    container.append(
      makeSelect(
        isZh ? '最大自动打回重修轮次 (超出自动转人工裁决)' : 'Max Automated Repair Loops',
        String(cfg.maxLoopCount ?? 2),
        ['1', '2', '3', '4', '5'].map((n) => ({
          value: n,
          label: isZh ? `最多打回 ${n} 轮` : `Max ${n} round(s)`
        })),
        (v) => setCfg(node.id, 'maxLoopCount', Number(v))
      )
    )
  }

  const branchDefs =
    field === 'reviewVerdict'
      ? [
          { key: 'approved', title: isZh ? '当复核通过时 → 流向哪一步' : 'When Approved -> Target Step' },
          { key: 'blocker', title: isZh ? '当发现阻塞问题时 → 打回哪一步重修' : 'When Blocker -> Rework Target' },
          { key: 'escalate', title: isZh ? '当超过最大轮次时 → 转交哪一步' : 'When Max Loops Exceeded -> Target' }
        ]
      : [
          { key: 'proceed', title: isZh ? '当判定有效需求时 → 流向哪一步' : 'When Valid -> Next Step' },
          { key: 'needs_info', title: isZh ? '当信息不足时 → 流向哪一步' : 'When Needs Info -> Target' },
          { key: 'invalid', title: isZh ? '当无效提议时 → 流向哪一步' : 'When Invalid -> Target' }
        ]

  const otherNodes = currentModel.spec.nodes.filter((n) => n.id !== node.id)
  const routeCard = document.createElement('div')
  routeCard.className = 'hb-route-card'
  routeCard.style.gridColumn = '1 / -1'
  const rcTitle = document.createElement('div')
  rcTitle.style.cssText = 'font-size:11px;font-weight:650;color:var(--hb-fg);'
  rcTitle.textContent = isZh ? '分支去向映射（与二维画布连线实时双向同步）' : 'Branch Target Wiring (Synced with Canvas)'
  routeCard.append(rcTitle)

  const curRoutes =
    node.config.routes && typeof node.config.routes === 'object'
      ? (node.config.routes as Record<string, string>)
      : {}

  for (const b of branchDefs) {
    const matchesBranchLabel = (lbl?: string) =>
      lbl === b.key ||
      (b.key === 'blocker' && lbl === 'blocker_retry') ||
      (b.key === 'approved' && (lbl === 'ready' || lbl === 'ready_or_escalated'))
    const existingEdge = currentModel.spec.edges.find(
      (e) => e.from === node.id && matchesBranchLabel(e.label)
    )
    const selectedTarget = existingEdge?.to ?? curRoutes[b.key] ?? ''
    const sel = makeSelect(
      b.title,
      selectedTarget,
      [
        { value: '', label: isZh ? '— 未连接 —' : '— Unconnected —' },
        ...otherNodes.map((n) => ({ value: n.id, label: `${displayNodeLabel(n)}` }))
      ],
      (targetNodeId) => {
        commitSpecChange((spec) => {
          spec.edges = spec.edges.filter((e) => !(e.from === node.id && matchesBranchLabel(e.label)))
          if (targetNodeId) {
            spec.edges.push({
              id: existingEdge?.id ?? `e_${b.key}_${Date.now().toString(36).slice(-3)}`,
              from: node.id,
              to: targetNodeId,
              label: b.key
            })
          }
        })
      }
    )
    routeCard.append(sel)
  }
  container.append(routeCard)
}

function renderHumanGateForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  container.append(
    makeSelect(
      isZh ? '人工审批卡点类型' : 'Approval Gate Stage',
      String(cfg.gateType ?? 'triage_approval'),
      [
        { value: 'triage_approval', label: isZh ? '方案与派单拍板卡点 (可改目标子仓与执行 Agent)' : 'Plan & Agent Dispatch Gate' },
        { value: 'final_merge_approval', label: isZh ? '终审合入与发版卡点 (联动合入 PR + 选 Tag/Action)' : 'Final Merge & Tag/Action Gate' }
      ],
      (v) => setCfg(node.id, 'gateType', v)
    ),
    makeSwitch(
      isZh ? '发送 Orca 桌面系统通知提醒' : 'Show Desktop Notification',
      cfg.notifyDesktop !== false,
      (v) => setCfg(node.id, 'notifyDesktop', v)
    ),
    makeSwitch(
      isZh ? '推送手机 IM 远程互动审批卡片' : 'Push Serverless Mobile IM Approval Card',
      cfg.notifyIm !== false,
      (v) => setCfg(node.id, 'notifyIm', v)
    ),
    makeSwitch(
      isZh ? '允许管理员在拍板时临时改派执行 Agent' : 'Allow Temporary Agent Override at Gate',
      cfg.allowAgentOverride !== false,
      (v) => setCfg(node.id, 'allowAgentOverride', v)
    )
  )

  if (cfg.gateType === 'final_merge_approval') {
    container.append(
      makeSwitch(
        isZh ? '启用跨子仓关联 PR 拓扑一键联动合入' : 'Enable Topological Atomic PR Group Merge',
        cfg.allowAtomicGroupMerge !== false,
        (v) => setCfg(node.id, 'allowAtomicGroupMerge', v)
      ),
      makeSwitch(
        isZh ? '保留单仓逐个独立合入兜底按钮' : 'Keep Single-Repo Individual Merge Fallback',
        cfg.allowIndividualFallback !== false,
        (v) => setCfg(node.id, 'allowIndividualFallback', v)
      )
    )
  }
}

function renderLinkedPrGroupForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  container.append(
    makeSwitch(
      isZh ? '严格按子仓 dependsOn 依赖拓扑顺序编排合入' : 'Enforce Sub-Repo Dependency Topological Order',
      cfg.respectRepoTopology !== false,
      (v) => setCfg(node.id, 'respectRepoTopology', v)
    ),
    makeSwitch(
      isZh ? '初次提交时先创建为 Draft PR' : 'Open Pull Requests as Draft Initially',
      Boolean(cfg.draftInitially),
      (v) => setCfg(node.id, 'draftInitially', v)
    )
  )
}

function renderReleaseNodeForm(node: PipelineNode, container: HTMLElement = drawer): void {
  const cfg = node.config
  const mode = String(cfg.mode ?? 'release_and_close')
  container.append(
    makeSelect(
      isZh ? '收尾节点执行模式' : 'Terminal Action Mode',
      mode,
      [
        { value: 'release_and_close', label: isZh ? '合入后：按策略发版打 Tag + 触发 Action + 关单沉淀' : 'Post-Merge: SemVer Tag + Actions + Close Issue' },
        { value: 'reply_wait_feedback', label: isZh ? '信息不足：发送脱敏回复并挂起等待用户补充' : 'Needs Info: Post Sanitized Reply & Wait' },
        { value: 'close_invalid', label: isZh ? '无效提议：发送脱敏说明并自动关闭 Issue' : 'Invalid Proposal: Sanitized Reply & Auto-Close' }
      ],
      (v) => setCfg(node.id, 'mode', v)
    )
  )

  if (mode === 'release_and_close') {
    container.append(
      makeSwitch(
        isZh ? '按终审确认的 SemVer 级别自动发布 Git Tag / Release' : 'Publish Conditional SemVer Git Tag & Release',
        cfg.conditionalTagRelease !== false,
        (v) => setCfg(node.id, 'conditionalTagRelease', v)
      ),
      makeSwitch(
        isZh ? '向外部/公网 Issue 仓自动发送脱敏完结通知并关单' : 'Post Sanitized Public Closure Comment',
        cfg.postSanitizedPublicClosure !== false,
        (v) => setCfg(node.id, 'postSanitizedPublicClosure', v)
      ),
      makeSwitch(
        isZh ? '自动提炼本次打回与批复经验至主仓记忆库 & ADR' : 'Distill Engineering Memory Lessons & Auto-ADR',
        cfg.extractEngineeringMemory !== false,
        (v) => setCfg(node.id, 'extractEngineeringMemory', v)
      )
    )
  } else {
    container.append(
      makeTextInput(
        isZh ? '在原 Issue 上附加状态标签 (可选)' : 'Apply Issue Label (optional)',
        String(cfg.applyLabel ?? ''),
        (v) => setCfg(node.id, 'applyLabel', v.trim())
      )
    )
  }
}

function renderEdgeInspector(edge: PipelineEdge): void {
  const fromNode = currentModel.spec.nodes.find((n) => n.id === edge.from)
  const toNode = currentModel.spec.nodes.find((n) => n.id === edge.to)

  const head = document.createElement('div')
  head.className = 'hb-drawer-head'
  const titleEl = document.createElement('strong')
  titleEl.style.fontSize = '13px'
  titleEl.textContent = isZh ? '流转连线配置' : 'Transition Wire Inspector'
  const closeBtn = document.createElement('button')
  closeBtn.className = 'hb-btn'
  closeBtn.style.padding = '2px 7px'
  closeBtn.textContent = '×'
  closeBtn.addEventListener('click', () => {
    selectedEdgeId = null
    renderAll()
  })
  head.append(titleEl, closeBtn)
  drawer.append(head)

  const pathInfo = document.createElement('div')
  pathInfo.style.cssText = 'font-size:11.5px;color:var(--hb-muted);'
  pathInfo.textContent = `${fromNode ? displayNodeLabel(fromNode) : edge.from}  →  ${
    toNode ? displayNodeLabel(toNode) : edge.to
  }`
  drawer.append(pathInfo)

  if (fromNode?.kind === 'condition_router') {
    const presets =
      fromNode.config.field === 'reviewVerdict'
        ? [
            { value: 'approved', label: 'approved (复核通过)' },
            { value: 'blocker', label: 'blocker (阻塞打回重修)' },
            { value: 'escalate', label: 'escalate (超轮次转人工)' }
          ]
        : [
            { value: 'proceed', label: 'proceed (有效需求推进)' },
            { value: 'needs_info', label: 'needs_info (追问用户反馈)' },
            { value: 'invalid', label: 'invalid (无效自动关单)' }
          ]
    drawer.append(
      makeSelect(
        isZh ? '路由触发分支条件' : 'Router Branch Condition',
        edge.label ?? presets[0].value,
        presets,
        (val) => {
          commitSpecChange((spec) => {
            const t = spec.edges.find((e) => e.id === edge.id)
            if (t) t.label = val
          })
        }
      )
    )
  } else {
    drawer.append(
      makeTextInput(
        isZh ? '连线说明标签 (可选)' : 'Edge Label (optional)',
        edge.label ?? '',
        (val) => {
          commitSpecChange((spec) => {
            const t = spec.edges.find((e) => e.id === edge.id)
            if (t) t.label = val.trim() || undefined
          })
        }
      )
    )
  }

  const delBtn = document.createElement('button')
  delBtn.className = 'hb-btn danger'
  delBtn.textContent = isZh ? '删除此条连线' : 'Delete Wire'
  delBtn.addEventListener('click', () => {
    const id = edge.id
    selectedEdgeId = null
    commitSpecChange((spec) => {
      spec.edges = spec.edges.filter((e) => e.id !== id)
    })
  })
  drawer.append(delBtn)
}

function setCfg(nodeId: string, key: string, val: unknown): void {
  commitSpecChange((spec) => {
    const target = spec.nodes.find((n) => n.id === nodeId)
    if (target) target.config = { ...target.config, [key]: val }
  })
}

function makeTextInput(label: string, initial: string, onCommit: (v: string) => void): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'hb-field'
  if (label) {
    const l = document.createElement('label')
    l.textContent = label
    wrap.append(l)
  }
  const inp = document.createElement('input')
  inp.type = 'text'
  inp.value = initial
  inp.disabled = doc.readOnly
  inp.addEventListener('change', () => onCommit(inp.value))
  wrap.append(inp)
  return wrap
}

function makeTextarea(label: string, initial: string, onCommit: (v: string) => void): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'hb-field'
  if (label) {
    const l = document.createElement('label')
    l.textContent = label
    wrap.append(l)
  }
  const ta = document.createElement('textarea')
  ta.value = initial
  ta.disabled = doc.readOnly
  ta.addEventListener('change', () => onCommit(ta.value))
  wrap.append(ta)
  return wrap
}

function makeSelect(
  label: string,
  current: string,
  options: Array<{ value: string; label: string }>,
  onChange: (v: string) => void
): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'hb-field'
  const l = document.createElement('label')
  l.textContent = label
  const sel = document.createElement('select')
  sel.disabled = doc.readOnly
  for (const o of options) {
    const opt = document.createElement('option')
    opt.value = o.value
    opt.textContent = o.label
    if (o.value === current) opt.selected = true
    sel.append(opt)
  }
  sel.addEventListener('change', () => onChange(sel.value))
  wrap.append(l, sel)
  return wrap
}

function makeSwitch(label: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const row = document.createElement('label')
  row.className = 'hb-switch-row'
  const span = document.createElement('span')
  span.textContent = label
  const chk = document.createElement('input')
  chk.type = 'checkbox'
  chk.checked = checked
  chk.disabled = doc.readOnly
  chk.addEventListener('change', () => onChange(chk.checked))
  row.append(span, chk)
  return row
}

function makeChecklist(
  label: string,
  items: Array<{ value: string; label: string; checked: boolean }>,
  onChange: (checkedValues: string[]) => void
): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'hb-field'
  const l = document.createElement('label')
  l.textContent = label
  const box = document.createElement('div')
  box.className = 'hb-checklist'

  const currentSet = new Set(items.filter((i) => i.checked).map((i) => i.value))
  for (const it of items) {
    const row = document.createElement('label')
    row.className = 'hb-check-item'
    const chk = document.createElement('input')
    chk.type = 'checkbox'
    chk.checked = it.checked
    chk.disabled = doc.readOnly
    chk.addEventListener('change', () => {
      if (chk.checked) currentSet.add(it.value)
      else currentSet.delete(it.value)
      onChange([...currentSet])
    })
    const txt = document.createElement('span')
    txt.textContent = it.label
    row.append(chk, txt)
    box.append(row)
  }
  wrap.append(l, box)
  return wrap
}

function isRetryOrSideExitEdge(e: PipelineEdge): boolean {
  return (
    e.label === 'blocker' ||
    e.label === 'blocker_retry' ||
    e.label === 'needs_info' ||
    e.label === 'invalid'
  )
}

function extractPrimaryOrderedChain(spec: HarborPipelineSpec): PipelineNode[] {
  if (spec.nodes.length === 0) return []
  const nodeMap = new Map(spec.nodes.map((n) => [n.id, n]))
  const inCount = new Map<string, number>()
  for (const n of spec.nodes) inCount.set(n.id, 0)
  for (const e of spec.edges) {
    if (e.label === 'blocker' || e.label === 'blocker_retry') continue
    inCount.set(e.to, (inCount.get(e.to) ?? 0) + 1)
  }

  let cur: PipelineNode | undefined =
    spec.nodes.find((n) => n.kind === 'issue_source') ??
    spec.nodes.find((n) => (inCount.get(n.id) ?? 0) === 0) ??
    spec.nodes[0]

  const ordered: PipelineNode[] = []
  const seen = new Set<string>()
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    ordered.push(cur)
    const outs = spec.edges.filter((e) => e.from === cur!.id && !isRetryOrSideExitEdge(e))
    const nextEdge =
      outs.find((e) => e.label === 'proceed' || e.label === 'approved' || e.label === 'ready') ??
      outs[0]
    cur = nextEdge ? nodeMap.get(nextEdge.to) : undefined
  }
  return ordered
}

function recomputePositionsInPlace(spec: HarborPipelineSpec): void {
  const inDegree = new Map<string, number>()
  for (const n of spec.nodes) inDegree.set(n.id, 0)
  for (const e of spec.edges) {
    if (e.label?.includes('retry') || e.label === 'blocker') continue
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1)
  }
  const layers = new Map<string, number>()
  const queue = spec.nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id)
  for (const id of queue) layers.set(id, 0)

  const visited = new Set<string>()
  while (queue.length > 0) {
    const cur = queue.shift()!
    if (visited.has(cur)) continue
    visited.add(cur)
    const curLayer = layers.get(cur) ?? 0
    for (const edge of spec.edges.filter((e) => e.from === cur)) {
      if (edge.label?.includes('retry') || edge.label === 'blocker') continue
      if (!visited.has(edge.to)) {
        layers.set(edge.to, Math.max(layers.get(edge.to) ?? 0, curLayer + 1))
        queue.push(edge.to)
      }
    }
  }

  const byLayer = new Map<number, PipelineNode[]>()
  let maxLayer = 0
  for (const node of spec.nodes) {
    const l = layers.get(node.id) ?? 0
    if (l > maxLayer) maxLayer = l
    const list = byLayer.get(l) ?? []
    list.push(node)
    byLayer.set(l, list)
  }
  const totalLayers = maxLayer + 1
  const splitCol = totalLayers > 6 ? Math.min(5, Math.ceil(totalLayers / 2)) : totalLayers
  let tier1MaxBottom = 50 + NODE_HEIGHT

  for (const [layerIdx, list] of byLayer.entries()) {
    if (layerIdx >= splitCol) continue
    list.forEach((node, rowIdx) => {
      const y = 50 + rowIdx * 116
      node.position = { x: 50 + layerIdx * 276, y }
      tier1MaxBottom = Math.max(tier1MaxBottom, y + NODE_HEIGHT)
    })
  }
  const tier2StartY = tier1MaxBottom + 96
  for (const [layerIdx, list] of byLayer.entries()) {
    if (layerIdx < splitCol) continue
    const col = layerIdx - splitCol
    list.forEach((node, rowIdx) => {
      node.position = { x: 50 + col * 276, y: tier2StartY + rowIdx * 116 }
    })
  }
}

function defaultForwardLabel(kind: PipelineNodeKind): string {
  if (kind === 'issue_source') return 'new_issue'
  if (kind === 'context_enricher') return 'enriched'
  if (kind === 'readonly_agent') return 'evaluated'
  if (kind === 'condition_router') return 'proceed'
  if (kind === 'human_gate') return 'approved'
  if (kind === 'coding_agent') return 'coded'
  if (kind === 'linked_pr_group') return 'pr_opened'
  if (kind === 'cross_review_agent') return 'reviewed'
  return 'next'
}

interface LogicalStepUnit {
  primary: PipelineNode
  attachedRouter: PipelineNode | null
  headId: string
  tailId: string
}

function extractLogicalGuidedUnits(spec: HarborPipelineSpec): LogicalStepUnit[] {
  const raw = extractPrimaryOrderedChain(spec)
  const units: LogicalStepUnit[] = []
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i]
    const next = raw[i + 1]
    if (
      (cur.kind === 'readonly_agent' || cur.kind === 'cross_review_agent') &&
      next?.kind === 'condition_router'
    ) {
      units.push({
        primary: cur,
        attachedRouter: next,
        headId: cur.id,
        tailId: next.id
      })
      i += 1
    } else {
      units.push({
        primary: cur,
        attachedRouter: null,
        headId: cur.id,
        tailId: cur.id
      })
    }
  }
  return units
}

function forwardLabelForNode(node: PipelineNode | undefined): string {
  if (!node) return 'next'
  if (node.kind === 'condition_router') {
    return node.config.field === 'reviewVerdict' ? 'approved' : 'proceed'
  }
  return defaultForwardLabel(node.kind)
}

function swapAdjacentLogicalUnits(unitA: LogicalStepUnit, unitB: LogicalStepUnit): void {
  commitSpecChange((spec) => {
    const midEdge = spec.edges.find(
      (e) => e.from === unitA.tailId && e.to === unitB.headId && !isRetryOrSideExitEdge(e)
    )
    if (!midEdge) return

    const inToFirst = spec.edges.filter(
      (e) =>
        e.to === unitA.headId &&
        e.from !== unitB.tailId &&
        e.label !== 'blocker' &&
        e.label !== 'blocker_retry'
    )
    const outFromSecond = spec.edges.filter(
      (e) => e.from === unitB.tailId && e.to !== unitA.headId && !isRetryOrSideExitEdge(e)
    )

    for (const e of inToFirst) e.to = unitB.headId
    const tailANode = spec.nodes.find((n) => n.id === unitA.tailId)
    for (const e of outFromSecond) {
      e.from = unitA.tailId
      e.label = forwardLabelForNode(tailANode)
    }

    const tailBNode = spec.nodes.find((n) => n.id === unitB.tailId)
    midEdge.from = unitB.tailId
    midEdge.to = unitA.headId
    midEdge.label = forwardLabelForNode(tailBNode)

    const idx1 = spec.nodes.findIndex((n) => n.id === unitA.primary.id)
    const idx2 = spec.nodes.findIndex((n) => n.id === unitB.primary.id)
    if (idx1 >= 0 && idx2 >= 0) {
      const tmp = spec.nodes[idx1]
      spec.nodes[idx1] = spec.nodes[idx2]
      spec.nodes[idx2] = tmp
    }
    recomputePositionsInPlace(spec)
  })
}

function spliceSingleNodeOut(spec: HarborPipelineSpec, nodeId: string): void {
  const inEdges = spec.edges.filter(
    (e) => e.to === nodeId && e.label !== 'blocker' && e.label !== 'blocker_retry'
  )
  const outPrimary = spec.edges.find((e) => e.from === nodeId && !isRetryOrSideExitEdge(e))

  if (outPrimary) {
    for (const inE of inEdges) {
      if (inE.from === outPrimary.to) continue
      const dup = spec.edges.some(
        (other) => other !== inE && other.from === inE.from && other.to === outPrimary.to
      )
      if (!dup) {
        inE.to = outPrimary.to
      }
    }
  }

  const sideTargets = spec.edges
    .filter((e) => e.from === nodeId && (e.label === 'needs_info' || e.label === 'invalid'))
    .map((e) => e.to)

  spec.nodes = spec.nodes.filter((n) => n.id !== nodeId)
  spec.edges = spec.edges.filter((e) => e.from !== nodeId && e.to !== nodeId)

  for (const st of sideTargets) {
    const stillReferenced = spec.edges.some((e) => e.from === st || e.to === st)
    if (!stillReferenced) {
      spec.nodes = spec.nodes.filter((n) => n.id !== st)
    }
  }
}

function removeLogicalUnitAndBridgeChain(unit: LogicalStepUnit): void {
  commitSpecChange((spec) => {
    if (unit.attachedRouter) {
      spliceSingleNodeOut(spec, unit.attachedRouter.id)
    }
    spliceSingleNodeOut(spec, unit.primary.id)
    recomputePositionsInPlace(spec)
  })
  expandedStepIds.delete(unit.primary.id)
  if (unit.attachedRouter) expandedStepIds.delete(unit.attachedRouter.id)
  renderAll()
}

function renderAttachedRouterInlineControls(
  routerNode: PipelineNode,
  container: HTMLElement
): void {
  const field = String(routerNode.config.field ?? 'triageVerdict')
  const box = document.createElement('div')
  box.className = 'hb-route-card'
  box.style.gridColumn = '1 / -1'

  const title = document.createElement('div')
  title.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;'
  const strong = document.createElement('strong')
  strong.style.cssText = 'font-size:11.5px;color:var(--hb-fg);'
  strong.textContent =
    field === 'reviewVerdict'
      ? isZh
        ? '复核打回重修与循环守卫策略（与画布视图回环连线实时同步）'
        : 'Review Pushback & Loop Guard Policy (Synced with Graph View)'
      : isZh
        ? '初审异常单自动分流策略（与画布视图旁路分支实时同步）'
        : 'Triage Auto-Routing Policy (Synced with Graph View)'
  const toGraphBtn = document.createElement('button')
  toGraphBtn.type = 'button'
  toGraphBtn.className = 'hb-btn'
  toGraphBtn.style.cssText = 'padding:2px 8px;font-size:10.5px;'
  toGraphBtn.textContent = isZh ? '在画布视图查看分支线 ↗' : 'View Wires in Graph ↗'
  toGraphBtn.addEventListener('click', () => {
    selectedNodeId = routerNode.id
    selectedEdgeId = null
    editorViewMode = 'canvas'
    renderAll()
    requestAnimationFrame(() => fitToViewport())
  })
  title.append(strong, toGraphBtn)
  box.append(title)

  if (field === 'reviewVerdict') {
    const hasBlockerWire = currentModel.spec.edges.some(
      (e) => e.from === routerNode.id && (e.label === 'blocker' || e.label === 'blocker_retry')
    )
    box.append(
      makeSwitch(
        isZh
          ? '发现阻塞级缺陷 (blocker) 时自动打回给编码 Agent 返工修复'
          : 'Auto-send blocker findings back to Coding Agent for repair',
        hasBlockerWire,
        (enabled) => {
          commitSpecChange((spec) => {
            spec.edges = spec.edges.filter(
              (e) => !(e.from === routerNode.id && (e.label === 'blocker' || e.label === 'blocker_retry'))
            )
            if (enabled) {
              const coderTarget = spec.nodes.find((n) => n.kind === 'coding_agent')
              if (coderTarget) {
                spec.edges.push({
                  id: `e_blocker_${Date.now().toString(36).slice(-3)}`,
                  from: routerNode.id,
                  to: coderTarget.id,
                  label: 'blocker'
                })
              }
            }
          })
        }
      )
    )
    if (hasBlockerWire) {
      box.append(
        makeSelect(
          isZh ? '最大自动打回重修轮次（超限后自动升级给你人工仲裁，防止死循环烧额度）' : 'Max Automated Repair Rounds Before Human Escalation',
          String(routerNode.config.maxLoopCount ?? 2),
          ['1', '2', '3', '4', '5'].map((n) => ({
            value: n,
            label: isZh ? `最多自动打回 ${n} 轮` : `Max ${n} round(s)`
          })),
          (v) => setCfg(routerNode.id, 'maxLoopCount', Number(v))
        )
      )
    }
  } else {
    const hasNeedsInfoExit = currentModel.spec.edges.some(
      (e) => e.from === routerNode.id && e.label === 'needs_info'
    )
    const hasInvalidExit = currentModel.spec.edges.some(
      (e) => e.from === routerNode.id && e.label === 'invalid'
    )
    box.append(
      makeSwitch(
        isZh
          ? '当复现信息不足 (needs_info) 时：自动发送脱敏追问回帖并挂起等待补充'
          : 'When Needs Info: auto-post sanitized reply & wait for reporter feedback',
        hasNeedsInfoExit,
        (enabled) => {
          commitSpecChange((spec) => {
            spec.edges = spec.edges.filter(
              (e) => !(e.from === routerNode.id && e.label === 'needs_info')
            )
            if (enabled) {
              let waitNode = spec.nodes.find(
                (n) => n.kind === 'release_and_close' && n.config.mode === 'reply_wait_feedback'
              )
              if (!waitNode) {
                waitNode = {
                  id: 'node_public_wait',
                  kind: 'release_and_close',
                  label: 'Reply & Await Feedback',
                  position: { x: 1154, y: 168 },
                  config: { mode: 'reply_wait_feedback', applyLabel: 'needs-more-info' }
                }
                spec.nodes.push(waitNode)
              }
              spec.edges.push({
                id: `e_needs_info_${Date.now().toString(36).slice(-3)}`,
                from: routerNode.id,
                to: waitNode.id,
                label: 'needs_info'
              })
              recomputePositionsInPlace(spec)
            }
          })
        }
      ),
      makeSwitch(
        isZh
          ? '当判定为无效/灌水提议 (invalid) 时：自动发送礼貌说明并关闭 Issue'
          : 'When Invalid Proposal: auto-post polite explanation & close issue',
        hasInvalidExit,
        (enabled) => {
          commitSpecChange((spec) => {
            spec.edges = spec.edges.filter(
              (e) => !(e.from === routerNode.id && e.label === 'invalid')
            )
            if (enabled) {
              let closeNode = spec.nodes.find(
                (n) => n.kind === 'release_and_close' && n.config.mode === 'close_invalid'
              )
              if (!closeNode) {
                closeNode = {
                  id: 'node_auto_close',
                  kind: 'release_and_close',
                  label: 'Close Invalid Proposal',
                  position: { x: 1154, y: 282 },
                  config: { mode: 'close_invalid', applyLabel: 'invalid' }
                }
                spec.nodes.push(closeNode)
              }
              spec.edges.push({
                id: `e_invalid_${Date.now().toString(36).slice(-3)}`,
                from: routerNode.id,
                to: closeNode.id,
                label: 'invalid'
              })
              recomputePositionsInPlace(spec)
            }
          })
        }
      )
    )
  }

  container.append(box)
}

function insertStepAfterInChain(afterNodeId: string, nextNodeId: string | null, kind: PipelineNodeKind): void {
  const meta = metaForKind(kind)
  const newId = `node_${kind.split('_')[0]}_${Date.now().toString(36).slice(-4)}`
  commitSpecChange((spec) => {
    const cfg = JSON.parse(JSON.stringify(meta.defaultConfig)) as Record<string, unknown>
    if (
      (kind === 'coding_agent' || kind === 'cross_review_agent') &&
      editorMeta.sopFiles.length > 0
    ) {
      cfg.sopFiles = [...editorMeta.sopFiles]
    }
    const newNode: PipelineNode = {
      id: newId,
      kind,
      label: meta.title,
      position: { x: 200, y: 200 },
      config: cfg
    }

    const afterIdx = spec.nodes.findIndex((n) => n.id === afterNodeId)
    if (afterIdx >= 0) spec.nodes.splice(afterIdx + 1, 0, newNode)
    else spec.nodes.push(newNode)

    if (nextNodeId) {
      const linkEdge = spec.edges.find(
        (e) => e.from === afterNodeId && e.to === nextNodeId && !isRetryOrSideExitEdge(e)
      )
      if (linkEdge) {
        linkEdge.to = newId
      } else {
        const afterNode = spec.nodes.find((n) => n.id === afterNodeId)
        spec.edges.push({
          id: `e_${Date.now().toString(36).slice(-4)}a`,
          from: afterNodeId,
          to: newId,
          label: afterNode ? defaultForwardLabel(afterNode.kind) : 'next'
        })
      }
      spec.edges.push({
        id: `e_${Date.now().toString(36).slice(-4)}b`,
        from: newId,
        to: nextNodeId,
        label: defaultForwardLabel(kind)
      })
    } else {
      const afterNode = spec.nodes.find((n) => n.id === afterNodeId)
      spec.edges.push({
        id: `e_${Date.now().toString(36).slice(-4)}`,
        from: afterNodeId,
        to: newId,
        label: afterNode ? defaultForwardLabel(afterNode.kind) : 'next'
      })
    }

    recomputePositionsInPlace(spec)
  })
  openInsertMenuAfterId = null
  expandedStepIds.add(newId)
  renderAll()
}

function renderGuidedView(): void {
  guidedPane.replaceChildren()
  const spec = currentModel.spec
  const inner = document.createElement('div')
  inner.className = 'hb-guided-inner'

  // ---- 1. Clear View Relationship & Dynamic Reorderable Explanation Banner ----
  const banner = document.createElement('div')
  banner.style.cssText =
    'padding:13px 16px;border-radius:10px;border:1px solid rgba(59,130,246,0.38);background:rgba(59,130,246,0.09);display:flex;flex-direction:column;gap:5px;'
  const bTitle = document.createElement('strong')
  bTitle.style.cssText = 'font-size:13px;color:#60a5fa;'
  bTitle.textContent = isZh
    ? '列表视图与画布视图平行互通（所有业务步骤均可调序增删，与右侧闭环工作台 1:1 实时同步）'
    : 'Parallel List & Graph Views (Zero Hardcoded Stages — Live Synced with Workbench)'
  const bDesc = document.createElement('div')
  bDesc.style.cssText = 'font-size:12px;color:var(--hb-fg);line-height:1.55;'
  bDesc.textContent = isZh
    ? '• 两种平行视角：当前「列表视图」把主线流程拉直展示，适合日常上下调序、插删步骤及配置角色与 SOP；顶部「画布视图」适合查看或自由拖拽多路条件分支连线。\n• 内聚分流与循环守卫：初审的「信息不足追问 / 无效单自动关闭」和复核的「阻塞缺陷自动打回轮次」已直接整合在对应步骤的「配置此步参数 ▼」中，移动步骤时自动成组迁移，不会错位。'
    : '• Parallel views: List View is ideal for reordering, inserting/removing stages, and binding roles & SOPs; switch to Graph View anytime to inspect or wire multi-way branches.\n• Cohesive routing: Triage auto-routing and Review rework loop caps are built directly into those steps so moving stages never breaks branch logic.'
  bDesc.style.whiteSpace = 'pre-line'
  banner.append(bTitle, bDesc)
  inner.append(banner)

  // ---- 2. Quick Baseline Templates ----
  const presetBox = document.createElement('div')
  presetBox.style.cssText = 'display:flex;flex-direction:column;gap:8px;'
  const presetTitle = document.createElement('div')
  presetTitle.style.cssText = 'font-size:12.5px;font-weight:650;color:var(--hb-muted);'
  presetTitle.textContent = isZh
    ? '快速套用起始模板（套用后仍可在下方任意调序、插删步骤）：'
    : 'Quick Baseline Templates (freely reorder or insert/delete steps below afterwards):'
  presetBox.append(presetTitle)

  const activePreset = detectActivePresetId(spec)
  const presetGrid = document.createElement('div')
  presetGrid.className = 'hb-presets-grid'

  for (const pr of WORKFLOW_PRESETS) {
    const tile = document.createElement('button')
    tile.type = 'button'
    tile.className = `hb-preset-tile ${activePreset === pr.id ? 'active' : ''}`
    tile.disabled = doc.readOnly

    const head = document.createElement('div')
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;width:100%;gap:6px;'
    const st = document.createElement('strong')
    st.style.cssText = 'font-size:12.5px;color:var(--hb-fg);'
    st.textContent = isZh ? pr.titleZh : pr.titleEn
    const pill = document.createElement('span')
    pill.style.cssText = `font-size:10px;padding:2px 7px;border-radius:99px;${
      activePreset === pr.id
        ? 'background:rgba(16,185,129,0.18);color:#10b981;font-weight:700;'
        : 'color:var(--hb-muted);'
    }`
    pill.textContent =
      activePreset === pr.id ? (isZh ? '✓ 当前匹配' : '✓ Matched') : isZh ? '点击套用' : 'Apply'
    head.append(st, pill)

    const flow = document.createElement('div')
    flow.className = 'hb-preset-tile-flow'
    flow.textContent = isZh ? pr.flowPreviewZh : pr.flowPreviewEn

    const desc = document.createElement('div')
    desc.style.cssText = 'font-size:11px;color:var(--hb-muted);line-height:1.45;'
    desc.textContent = isZh ? pr.summaryZh : pr.summaryEn

    tile.append(head, flow, desc)
    tile.addEventListener('click', () => {
      commitSpecChange((targetSpec) => {
        const built = buildPipelineFromPreset(pr.id, editorMeta.sopFiles)
        targetSpec.name = built.name
        targetSpec.description = built.description
        targetSpec.nodes = built.nodes
        targetSpec.edges = built.edges
      })
    })
    presetGrid.append(tile)
  }
  presetBox.append(presetGrid)
  inner.append(presetBox)

  // ---- 3. Live Dynamic Ordered Business Step Sequence (`logicalUnits`) ----
  const logicalUnits = extractLogicalGuidedUnits(spec)
  const insertableCatalog = NODE_CATALOG.filter(
    (c) => c.kind !== 'issue_source' && c.kind !== 'condition_router'
  )

  const renderInsertDivider = (afterNodeId: string, nextNodeId: string | null, stepAfterNum: number) => {
    const wrap = document.createElement('div')
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:8px;'

    const bar = document.createElement('div')
    bar.className = 'hb-insert-bar'
    const l1 = document.createElement('span')
    l1.className = 'hb-insert-line'
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'hb-insert-btn'
    btn.disabled = doc.readOnly
    const isOpen = openInsertMenuAfterId === afterNodeId
    btn.textContent = isOpen
      ? isZh
        ? '× 收起插入菜单'
        : '× Cancel Insert'
      : isZh
        ? `+ 在第 ${stepAfterNum} 步之后插入新环节`
        : `+ Insert New Step After #${stepAfterNum}`
    btn.addEventListener('click', () => {
      openInsertMenuAfterId = isOpen ? null : afterNodeId
      renderGuidedView()
    })
    const l2 = document.createElement('span')
    l2.className = 'hb-insert-line'
    bar.append(l1, btn, l2)
    wrap.append(bar)

    if (isOpen) {
      const picker = document.createElement('div')
      picker.className = 'hb-insert-picker'
      const pHead = document.createElement('strong')
      pHead.style.fontSize = '12.5px'
      pHead.textContent = isZh
        ? `选择要插入到第 ${stepAfterNum} 步之后的能力环节（插入后自动接通前后流程）：`
        : `Choose a capability stage to insert after Step #${stepAfterNum}:`
      picker.append(pHead)

      const grid = document.createElement('div')
      grid.className = 'hb-insert-grid'
      for (const cat of insertableCatalog) {
        const choice = document.createElement('button')
        choice.type = 'button'
        choice.className = 'hb-insert-choice'
        const topRow = document.createElement('div')
        topRow.style.cssText = 'display:flex;align-items:center;gap:6px;'
        const badge = document.createElement('span')
        badge.className = 'hb-badge'
        badge.style.background = cat.color
        badge.textContent = cat.badge
        const nm = document.createElement('strong')
        nm.style.cssText = 'font-size:12px;color:var(--hb-fg);'
        nm.textContent = cat.title
        topRow.append(badge, nm)

        const ds = document.createElement('div')
        ds.style.cssText = 'font-size:11px;color:var(--hb-muted);line-height:1.4;'
        ds.textContent = isZh ? cat.descZh : cat.descEn
        choice.append(topRow, ds)
        choice.addEventListener('click', () => {
          insertStepAfterInChain(afterNodeId, nextNodeId, cat.kind)
        })
        grid.append(choice)
      }
      picker.append(grid)
      const graphNote = document.createElement('div')
      graphNote.style.cssText = 'font-size:11px;color:var(--hb-muted);'
      graphNote.textContent = isZh
        ? '提示：如需自定义复杂的多路条件分流连线，可切换至顶部「画布视图 · 分支连线」自由添加路由节点与拉线。'
        : 'Tip: Switch to Graph View in the top bar anytime to wire custom multi-branch condition routers.'
      picker.append(graphNote)
      wrap.append(picker)
    }

    return wrap
  }

  logicalUnits.forEach((unit, idx) => {
    const node = unit.primary
    const stepNum = idx + 1
    const meta = metaForKind(node.kind)
    const isEntryTrigger = idx === 0 && node.kind === 'issue_source'
    const canMoveUp = idx > 1 || (idx === 1 && logicalUnits[0]?.primary.kind !== 'issue_source')
    const canMoveDown = !isEntryTrigger && idx < logicalUnits.length - 1
    const isExpanded = expandedStepIds.has(node.id)

    const card = document.createElement('div')
    card.className = 'hb-stage-card'

    const top = document.createElement('div')
    top.className = 'hb-stage-top'

    const left = document.createElement('div')
    left.className = 'hb-stage-title-wrap'
    left.style.flexWrap = 'wrap'

    const numEl = document.createElement('span')
    numEl.className = 'hb-stage-num'
    numEl.style.background = meta.color
    numEl.textContent = String(stepNum)

    const kindBadge = document.createElement('span')
    kindBadge.className = 'hb-badge'
    kindBadge.style.background = meta.color
    kindBadge.textContent = meta.badge

    const titleInp = document.createElement('input')
    titleInp.type = 'text'
    titleInp.className = 'hb-step-title-inp'
    titleInp.value = displayNodeLabel(node)
    titleInp.disabled = doc.readOnly
    titleInp.title = isZh ? '点击可直接修改此环节显示名称' : 'Click to rename this step'
    titleInp.addEventListener('change', () => {
      const nextVal = titleInp.value.trim()
      if (!nextVal) return
      commitSpecChange((sp) => {
        const target = sp.nodes.find((n) => n.id === node.id)
        if (target) target.label = nextVal
      })
    })

    left.append(numEl, kindBadge, titleInp)

    // Summary tags inline (including attached router summary tags!)
    const tagsWrap = document.createElement('div')
    tagsWrap.style.cssText = 'display:flex;align-items:center;gap:5px;flex-wrap:wrap;'
    const combinedTags = [
      ...summarizeNodeTags(node),
      ...(unit.attachedRouter ? summarizeNodeTags(unit.attachedRouter) : [])
    ]
    for (const tg of combinedTags) {
      const sp = document.createElement('span')
      sp.className = 'hb-node-tag'
      sp.textContent = tg
      tagsWrap.append(sp)
    }
    left.append(tagsWrap)

    // Right Toolbar: [↑ 上移] [↓ 下移] [配置此步参数] [移除]
    const right = document.createElement('div')
    right.style.cssText = 'display:flex;align-items:center;gap:5px;flex-wrap:wrap;'

    if (!isEntryTrigger) {
      const upBtn = document.createElement('button')
      upBtn.type = 'button'
      upBtn.className = 'hb-btn'
      upBtn.style.padding = '3px 8px'
      upBtn.disabled = doc.readOnly || !canMoveUp
      upBtn.style.opacity = upBtn.disabled ? '0.38' : '1'
      upBtn.textContent = isZh ? '↑ 上移' : '↑ Up'
      upBtn.title = isZh ? '将此环节（含附属分流规则）提前一步执行' : 'Move step earlier'
      upBtn.addEventListener('click', () => {
        if (canMoveUp) swapAdjacentLogicalUnits(logicalUnits[idx - 1], unit)
      })

      const downBtn = document.createElement('button')
      downBtn.type = 'button'
      downBtn.className = 'hb-btn'
      downBtn.style.padding = '3px 8px'
      downBtn.disabled = doc.readOnly || !canMoveDown
      downBtn.style.opacity = downBtn.disabled ? '0.38' : '1'
      downBtn.textContent = isZh ? '↓ 下移' : '↓ Down'
      downBtn.title = isZh ? '将此环节（含附属分流规则）延后一步执行' : 'Move step later'
      downBtn.addEventListener('click', () => {
        if (canMoveDown) swapAdjacentLogicalUnits(unit, logicalUnits[idx + 1])
      })

      right.append(upBtn, downBtn)
    } else {
      const fixedHint = document.createElement('span')
      fixedHint.style.cssText = 'font-size:11px;color:var(--hb-muted);'
      fixedHint.textContent = isZh ? '采集触发起点' : 'Entry Trigger'
      right.append(fixedHint)
    }

    const cfgBtn = document.createElement('button')
    cfgBtn.type = 'button'
    cfgBtn.className = `hb-btn ${isExpanded ? 'primary' : ''}`
    cfgBtn.style.padding = '3px 9px'
    cfgBtn.textContent = isExpanded
      ? isZh
        ? '收起参数 ▲'
        : 'Close ▲'
      : isZh
        ? '配置此步参数 ▼'
        : 'Configure ▼'
    cfgBtn.addEventListener('click', () => {
      if (isExpanded) expandedStepIds.delete(node.id)
      else expandedStepIds.add(node.id)
      renderGuidedView()
    })
    right.append(cfgBtn)

    if (!isEntryTrigger) {
      const delBtn = document.createElement('button')
      delBtn.type = 'button'
      delBtn.className = 'hb-btn danger'
      delBtn.style.padding = '3px 8px'
      delBtn.disabled = doc.readOnly
      delBtn.textContent = isZh ? '移除' : 'Remove'
      delBtn.title = isZh ? '移除此步骤并自动连通前后环节' : 'Remove step and bridge neighbors'
      delBtn.addEventListener('click', () => removeLogicalUnitAndBridgeChain(unit))
      right.append(delBtn)
    }

    top.append(left, right)

    // Capability plain-language description + side branch info from node or attachedRouter
    const branchSourceId = unit.attachedRouter ? unit.attachedRouter.id : node.id
    const sideEdges = spec.edges.filter(
      (e) => e.from === branchSourceId && isRetryOrSideExitEdge(e)
    )
    const sideSummary =
      sideEdges.length > 0
        ? ` （${isZh ? '内置分流：' : 'Auto-routing: '}${sideEdges
            .map((se) => {
              const tNode = spec.nodes.find((n) => n.id === se.to)
              return `${displayEdgeLabel(se.label)} → ${tNode ? displayNodeLabel(tNode) : se.to}`
            })
            .join('；')}）`
        : ''

    const descP = document.createElement('p')
    descP.className = 'hb-stage-desc'
    descP.textContent = `${isZh ? meta.descZh : meta.descEn}${sideSummary}`
    card.append(top, descP)

    // Expanded inline configuration form for this exact step + its attached router policy!
    if (isExpanded) {
      const formGrid = document.createElement('div')
      formGrid.className = 'hb-inline-form'
      renderKindSpecificFormInto(node, formGrid)
      if (unit.attachedRouter) {
        renderAttachedRouterInlineControls(unit.attachedRouter, formGrid)
      }
      card.append(formGrid)
    }

    inner.append(card)

    const nextInChain = logicalUnits[idx + 1]?.headId ?? null
    inner.append(renderInsertDivider(unit.tailId, nextInChain, stepNum))
  })

  guidedPane.append(inner)
}

function renderAll(): void {
  renderTopbarAndPalette()
  const isGuided = editorViewMode === 'guided'
  guidedPane.style.display = isGuided ? 'block' : 'none'
  viewport.style.display = isGuided ? 'none' : 'block'
  hintBar.style.display = isGuided ? 'none' : 'block'

  if (isGuided) {
    renderGuidedView()
    drawer.classList.add('hidden')
  } else {
    renderCanvas()
    renderDrawer()
  }

  yamlPane.style.display = showYamlPreview ? 'block' : 'none'
  if (showYamlPreview) {
    yamlPane.textContent = stringifyYaml(currentModel.spec)
  }
}

// Grab-to-Pan on empty canvas + Click-to-Clear selection
viewport.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return
  const startX = ev.clientX
  const startY = ev.clientY
  const origPanX = panX
  const origPanY = panY
  let panned = false
  viewport.classList.add('panning')

  const onMove = (me: PointerEvent) => {
    const dx = me.clientX - startX
    const dy = me.clientY - startY
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panned = true
    if (!panned) return
    panX = origPanX + dx
    panY = origPanY + dy
    applyStageTransform()
  }

  const onUp = () => {
    viewport.classList.remove('panning')
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    if (!panned) {
      clickWiringFromNodeId = null
      selectedNodeId = null
      selectedEdgeId = null
      renderAll()
    }
  }

  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
})

// Trackpad Two-Finger Pan & Cmd/Ctrl+Wheel Zoom
viewport.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault()
    if (ev.ctrlKey || ev.metaKey) {
      const factor = ev.deltaY < 0 ? 1.08 : 0.92
      const nextZoom = Math.max(0.35, Math.min(1.6, Number((zoom * factor).toFixed(2))))
      const rect = viewport.getBoundingClientRect()
      const cx = ev.clientX - rect.left
      const cy = ev.clientY - rect.top
      panX = cx - ((cx - panX) / zoom) * nextZoom
      panY = cy - ((cy - panY) / zoom) * nextZoom
      zoom = nextZoom
      applyStageTransform()
      renderTopbarAndPalette()
    } else {
      panX -= ev.deltaX
      panY -= ev.deltaY
      applyStageTransform()
    }
  },
  { passive: false }
)

window.addEventListener('keydown', (ev) => {
  const activeTag = (document.activeElement?.tagName ?? '').toLowerCase()
  const inInput = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select'

  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z' && !inInput) {
    ev.preventDefault()
    if (ev.shiftKey) redo()
    else undo()
    return
  }

  if ((ev.key === 'Backspace' || ev.key === 'Delete') && !inInput && !doc.readOnly) {
    if (selectedNodeId) {
      const id = selectedNodeId
      selectedNodeId = null
      commitSpecChange((spec) => {
        spec.nodes = spec.nodes.filter((n) => n.id !== id)
        spec.edges = spec.edges.filter((e) => e.from !== id && e.to !== id)
      })
    } else if (selectedEdgeId) {
      const edgeId = selectedEdgeId
      selectedEdgeId = null
      commitSpecChange((spec) => {
        spec.edges = spec.edges.filter((e) => e.id !== edgeId)
      })
    }
  }
})

doc.onReplace((replaced) => {
  currentModel = cloneModel(replaced)
  renderAll()
})

orca.on('theme', () => renderAll())
renderAll()
requestAnimationFrame(() => fitToViewport())
