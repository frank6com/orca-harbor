// Browser-safe Live Model Helpers, Effort Labels, Dynamic Pipeline Step Projector & Workflow Presets.
// IMPORTANT: Zero hardcoded/outdated fake model guesses! Models come strictly from live software probing.

import { createDefaultPipelineSpec } from './default-pipeline'
import type {
  DiscoveredModelOption,
  HarborPipelineSpec,
  LocalRoleProfileMapping,
  PipelineNode,
  PipelineStepView
} from './types'

export interface MergedModelChoice {
  id: string
  label: string
  efforts: string[]
  isDefault: boolean
}

const DEFAULT_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

const NODE_DEFAULT_ZH_TITLES: Record<string, string> = {
  'Poll External Issues': '拉取外部 Issues',
  'RAG & Evolving Memory': '检索历史与防坑记忆',
  'Historical RAG & Memory': '检索历史与防坑记忆',
  'Read-Only AI Triage': 'AI 只读初审',
  'Triage Decision Router': '初审结果分流',
  'Reply & Await Feedback': '脱敏回帖追问补充',
  'Close Invalid Proposal': '自动关闭无效单',
  'Auto-Close Invalid Proposal': '自动关闭无效单',
  'Admin Plan Approval': '管理员方案复审',
  'Multi-Repo Coding Agent': '跨子仓隔离编码',
  'Assemble Linked PR Group': '组装跨仓关联 PR',
  'Create Linked PR Group': '组装跨仓关联 PR',
  'Cross-Agent PR Review': '异构 Agent 复核',
  'Review Loop Guard': '复核打回守卫',
  'Review Gate & Loop Guard': '复核打回守卫',
  'Final Review & Group Merge': '管理员终审与合入',
  'Admin Final Review & Merge': '管理员终审与合入',
  'Tag, Action & Distill Memory': '打 Tag 发版与沉淀',
  'Tag, Action & Evolve Memory': '打 Tag 发版与沉淀'
}

export function localizeNodeTitle(rawLabel: string, zh: boolean): string {
  if (zh && NODE_DEFAULT_ZH_TITLES[rawLabel]) {
    return NODE_DEFAULT_ZH_TITLES[rawLabel]
  }
  return rawLabel
}

/**
 * Returns ONLY the real models probed from the installed CLI software on this machine.
 * Never injects outdated or guessed model names.
 */
export function getMergedModelChoices(
  probedModels: readonly DiscoveredModelOption[],
  zh: boolean
): MergedModelChoice[] {
  return probedModels.map((pm) => ({
    id: pm.id,
    label: `${pm.label || pm.id}${
      pm.isDefault ? (zh ? ' · 软件当前默认' : ' · default') : ''
    }`,
    efforts: pm.efforts.length > 0 ? pm.efforts : DEFAULT_EFFORTS,
    isDefault: pm.isDefault
  }))
}

export function formatEffortLabel(effort: string, zh: boolean): string {
  const mapZh: Record<string, string> = {
    low: '轻量快速 (low · 省额度)',
    medium: '均衡标准 (medium)',
    high: '深度思考 (high · 推荐编码)',
    xhigh: '超强推理 (xhigh · 复杂跨仓)',
    max: '极限推演 (max · 疑难攻坚)'
  }
  const mapEn: Record<string, string> = {
    low: 'Light & Fast (low)',
    medium: 'Balanced (medium)',
    high: 'Deep Thinking (high)',
    xhigh: 'Extra High (xhigh)',
    max: 'Maximum Reasoning (max)'
  }
  return (zh ? mapZh[effort] : mapEn[effort]) ?? effort
}

/**
 * Walks the user's actual `.harbor/pipeline.harbor.yaml` DAG along its primary forward execution
 * chain to project the real ordered steps shown on the Workbench and Task Cards (100% dynamic!).
 */
export function projectOrderedPipelineSteps(
  spec: HarborPipelineSpec,
  roleMapping: LocalRoleProfileMapping,
  zh: boolean
): PipelineStepView[] {
  if (spec.nodes.length === 0) return []
  const nodeMap = new Map(spec.nodes.map((n) => [n.id, n]))
  const incomingCount = new Map<string, number>()
  for (const n of spec.nodes) incomingCount.set(n.id, 0)
  for (const e of spec.edges) {
    if (e.label === 'blocker' || e.label === 'blocker_retry') continue
    incomingCount.set(e.to, (incomingCount.get(e.to) ?? 0) + 1)
  }

  let cur: PipelineNode | undefined =
    spec.nodes.find((n) => n.kind === 'issue_source') ??
    spec.nodes.find((n) => (incomingCount.get(n.id) ?? 0) === 0) ??
    spec.nodes[0]

  const orderedNodes: PipelineNode[] = []
  const visited = new Set<string>()

  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id)
    orderedNodes.push(cur)

    // Choose primary forward outgoing edge (`proceed` / `approved` / `ready` / non-side-exit)
    const outEdges = spec.edges.filter(
      (e) =>
        e.from === cur!.id &&
        e.label !== 'blocker' &&
        e.label !== 'blocker_retry' &&
        e.label !== 'needs_info' &&
        e.label !== 'invalid'
    )
    const preferred =
      outEdges.find((e) => e.label === 'proceed' || e.label === 'approved' || e.label === 'ready') ??
      outEdges[0]
    cur = preferred ? nodeMap.get(preferred.to) : undefined
  }

  // Convert into visible user-facing steps (skipping the entry `issue_source` trigger and pure internal routers
  // unless the user specifically wants every functional step shown; routers are branching glue between steps)
  const visibleNodes = orderedNodes.filter(
    (n) => n.kind !== 'issue_source' && n.kind !== 'condition_router'
  )

  return visibleNodes.map((n, idx) => {
    const isAgentStep =
      n.kind === 'readonly_agent' || n.kind === 'coding_agent' || n.kind === 'cross_review_agent'
    let executorSummary = ''
    if (isAgentStep) {
      if (typeof n.config.fixedAgent === 'string' && n.config.fixedAgent) {
        executorSummary = `${n.config.fixedAgent}${
          n.config.fixedModel ? ` · ${String(n.config.fixedModel)}` : ''
        }`
      } else {
        const slot = String(
          n.config.agentSlot ??
            (n.kind === 'readonly_agent'
              ? 'triage'
              : n.kind === 'cross_review_agent'
                ? 'reviewer'
                : 'coder')
        )
        const ag =
          slot === 'triage'
            ? roleMapping.triageAgent
            : slot === 'reviewer'
              ? roleMapping.reviewerAgent
              : slot === 'coder'
                ? roleMapping.coderAgent
                : roleMapping.customSlots?.[slot]?.agent ?? roleMapping.coderAgent
        executorSummary = `${ag}`
      }
    } else if (n.kind === 'human_gate') {
      executorSummary = zh ? '人工拍板' : 'Human Gate'
    } else if (n.kind === 'context_enricher') {
      executorSummary = 'RAG'
    } else if (n.kind === 'linked_pr_group') {
      executorSummary = 'PR Group'
    } else if (n.kind === 'release_and_close') {
      executorSummary = zh ? '发版关单' : 'Release'
    }

    return {
      nodeId: n.id,
      stepNumber: idx + 1,
      kind: n.kind,
      label: localizeNodeTitle(n.label, zh),
      executorSummary,
      isHumanGate: n.kind === 'human_gate',
      isAgentStep
    }
  })
}

export type WorkflowPresetId = 'dual_gate' | 'fast_single_gate' | 'lean_direct'

export interface WorkflowPresetInfo {
  id: WorkflowPresetId
  titleZh: string
  titleEn: string
  summaryZh: string
  summaryEn: string
  flowPreviewZh: string
  flowPreviewEn: string
}

export const WORKFLOW_PRESETS: readonly WorkflowPresetInfo[] = [
  {
    id: 'dual_gate',
    titleZh: '严谨双审模板（默认）',
    titleEn: 'Dual-Gate Enterprise Loop',
    summaryZh: '编码前先由你复审方案再派单，编码提 PR 后经另一 Agent 异构复核，最后由你终审合入并决定发版。',
    summaryEn: 'Human approval before coding AND before final merge, with cross-agent PR review in between.',
    flowPreviewZh: '检索记忆 → AI初审 → 【你复审派单】 → 多仓编码 → 组装PR → 异构复核 → 【你终审合入】 → 发版沉淀',
    flowPreviewEn: 'RAG -> AI Triage -> [Plan Gate] -> Coding -> PR Group -> Cross-Review -> [Final Merge] -> Release'
  },
  {
    id: 'fast_single_gate',
    titleZh: '极速单审模板（免初审卡点）',
    titleEn: 'Fast Single-Gate Autopilot',
    summaryZh: '删掉了编码前人工复审步：AI 初审有效后直接自动派发编码与异构复核，只在最终合入前审一次。',
    summaryEn: 'Removes pre-coding human gate; valid issues go straight to Coding & Cross-Review.',
    flowPreviewZh: '检索记忆 → AI初审 → 多仓编码 → 组装PR → 异构复核 → 【你终审合入】 → 发版沉淀',
    flowPreviewEn: 'RAG -> AI Triage -> Coding -> PR Group -> Cross-Review -> [Final Merge] -> Release'
  },
  {
    id: 'lean_direct',
    titleZh: '精简省流模板（免异构复核）',
    titleEn: 'Lean Quota-Saving Loop',
    summaryZh: '删掉了异构 AI 复核步以节省额度：你拍板方案后，编码 Agent 提完 PR 直接交给你终审合入。',
    summaryEn: 'Removes secondary AI cross-review step to save subscription quota.',
    flowPreviewZh: '检索记忆 → AI初审 → 【你复审派单】 → 多仓编码 → 组装PR → 【你终审合入】 → 发版沉淀',
    flowPreviewEn: 'RAG -> AI Triage -> [Plan Gate] -> Coding -> PR Group -> [Final Merge] -> Release'
  }
]

export function buildPipelineFromPreset(
  presetId: WorkflowPresetId,
  existingSopFiles?: string[]
): HarborPipelineSpec {
  const spec = createDefaultPipelineSpec()
  if (existingSopFiles && existingSopFiles.length > 0) {
    for (const n of spec.nodes) {
      if (n.kind === 'coding_agent' || n.kind === 'cross_review_agent') {
        n.config.sopFiles = [...existingSopFiles]
      }
    }
  }

  if (presetId === 'dual_gate') {
    spec.name = '严谨双审多仓开发闭环'
    return spec
  }

  if (presetId === 'fast_single_gate') {
    spec.name = '极速单审自动编码闭环'
    spec.nodes = spec.nodes.filter((n) => n.id !== 'node_human_plan')
    spec.edges = spec.edges
      .filter((e) => e.from !== 'node_human_plan' && e.to !== 'node_human_plan')
      .concat([{ id: 'e_fast_proceed', from: 'node_triage_router', to: 'node_coder', label: 'proceed' }])
    const router = spec.nodes.find((n) => n.id === 'node_triage_router')
    if (router) {
      router.config.routes = {
        proceed: 'node_coder',
        needs_info: 'node_public_wait',
        invalid: 'node_auto_close'
      }
    }
    return spec
  }

  spec.name = '精简省流多仓开发闭环'
  spec.nodes = spec.nodes.filter(
    (n) => n.id !== 'node_reviewer' && n.id !== 'node_review_router'
  )
  spec.edges = spec.edges
    .filter(
      (e) =>
        e.from !== 'node_reviewer' &&
        e.to !== 'node_reviewer' &&
        e.from !== 'node_review_router' &&
        e.to !== 'node_review_router'
    )
    .concat([{ id: 'e_lean_pr_to_final', from: 'node_pr_group', to: 'node_final_gate', label: 'pr_opened' }])
  return spec
}

export function detectActivePresetId(spec: HarborPipelineSpec): WorkflowPresetId | 'custom' {
  const hasPlanGate = spec.nodes.some(
    (n) => n.kind === 'human_gate' && n.config.gateType === 'triage_approval'
  )
  const hasReviewer = spec.nodes.some((n) => n.kind === 'cross_review_agent')
  const hasFinalGate = spec.nodes.some(
    (n) => n.kind === 'human_gate' && n.config.gateType === 'final_merge_approval'
  )
  if (!hasFinalGate) return 'custom'
  if (hasPlanGate && hasReviewer && spec.nodes.length === 13) return 'dual_gate'
  if (!hasPlanGate && hasReviewer && spec.nodes.length === 12) return 'fast_single_gate'
  if (hasPlanGate && !hasReviewer && spec.nodes.length === 11) return 'lean_direct'
  return 'custom'
}

export function summarizePipelineCapabilities(spec: HarborPipelineSpec, zh: boolean): string[] {
  const pills: string[] = []
  const src = spec.nodes.find((n) => n.kind === 'issue_source')
  if (src?.config.acquireGitLock !== false) {
    pills.push(zh ? '✓ Git防撞车锁' : '✓ Git Task Lock')
  }
  if (spec.nodes.some((n) => n.kind === 'context_enricher')) {
    pills.push(zh ? '✓ RAG与记忆注入' : '✓ RAG & Memory')
  }
  const gatesCount = spec.nodes.filter((n) => n.kind === 'human_gate').length
  pills.push(zh ? `${gatesCount} 道人工审批卡点` : `${gatesCount} Human Gate(s)`)

  const codingCount = spec.nodes.filter((n) => n.kind === 'coding_agent').length
  const reviewCount = spec.nodes.filter((n) => n.kind === 'cross_review_agent').length
  pills.push(
    zh
      ? `${codingCount} 步编码 · ${reviewCount} 步复核`
      : `${codingCount} Coding · ${reviewCount} Review`
  )
  return pills
}
