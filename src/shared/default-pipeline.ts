// Browser-safe default pipeline factory shared by Custom Editor frame (no Node fs imports).
import type { HarborPipelineSpec } from './types'

export function createDefaultPipelineSpec(): HarborPipelineSpec {
  return {
    version: 1,
    name: 'Harbor Standard Multi-Repo Delivery Flow',
    description:
      'External Issue Poll -> BM25 RAG & Memory -> Read-Only Triage -> Admin Gate -> Multi-Repo Coding -> Cross-Agent Review -> Atomic PR Group Merge -> Tag & Memory Evolution',
    nodes: [
      {
        id: 'node_source',
        kind: 'issue_source',
        label: 'Poll External Issues',
        position: { x: 50, y: 50 },
        config: { pollIntervalSec: 120, acquireGitLock: true }
      },
      {
        id: 'node_rag',
        kind: 'context_enricher',
        label: 'RAG & Evolving Memory',
        position: { x: 326, y: 50 },
        config: { includeSimilarIssues: true, includeRepoContracts: true, includeLessonsMemory: true }
      },
      {
        id: 'node_triage',
        kind: 'readonly_agent',
        label: 'Read-Only AI Triage',
        position: { x: 602, y: 50 },
        config: { roleFile: '.harbor/roles/triage.md', agentSlot: 'triage', dualTrackSanitize: true }
      },
      {
        id: 'node_triage_router',
        kind: 'condition_router',
        label: 'Triage Decision Router',
        position: { x: 878, y: 50 },
        config: {
          field: 'triageVerdict',
          routes: { proceed: 'node_human_plan', needs_info: 'node_public_wait', invalid: 'node_auto_close' }
        }
      },
      {
        id: 'node_public_wait',
        kind: 'release_and_close',
        label: 'Reply & Await Feedback',
        position: { x: 1154, y: 168 },
        config: { mode: 'reply_wait_feedback', applyLabel: 'needs-more-info' }
      },
      {
        id: 'node_auto_close',
        kind: 'release_and_close',
        label: 'Close Invalid Proposal',
        position: { x: 1154, y: 282 },
        config: { mode: 'close_invalid', applyLabel: 'invalid' }
      },
      {
        id: 'node_human_plan',
        kind: 'human_gate',
        label: 'Admin Plan Approval',
        position: { x: 1154, y: 50 },
        config: { gateType: 'triage_approval', notifyDesktop: true, notifyIm: true }
      },
      {
        id: 'node_coder',
        kind: 'coding_agent',
        label: 'Multi-Repo Coding Agent',
        position: { x: 50, y: 468 },
        config: {
          roleFile: '.harbor/roles/coder.md',
          sopFiles: ['.harbor/sops/coding-standards.md'],
          agentSlot: 'coder',
          enableFailover: true
        }
      },
      {
        id: 'node_pr_group',
        kind: 'linked_pr_group',
        label: 'Assemble Linked PR Group',
        position: { x: 326, y: 468 },
        config: { respectRepoTopology: true }
      },
      {
        id: 'node_reviewer',
        kind: 'cross_review_agent',
        label: 'Cross-Agent PR Review',
        position: { x: 602, y: 468 },
        config: {
          roleFile: '.harbor/roles/reviewer.md',
          sopFiles: ['.harbor/sops/review-checklist.md'],
          agentSlot: 'reviewer',
          enforceDistinctAgent: true
        }
      },
      {
        id: 'node_review_router',
        kind: 'condition_router',
        label: 'Review Loop Guard',
        position: { x: 878, y: 468 },
        config: {
          field: 'reviewVerdict',
          maxLoopCount: 2,
          routes: { approved: 'node_final_gate', blocker: 'node_coder', escalate: 'node_final_gate' }
        }
      },
      {
        id: 'node_final_gate',
        kind: 'human_gate',
        label: 'Final Review & Group Merge',
        position: { x: 1154, y: 468 },
        config: { gateType: 'final_merge_approval', allowAtomicGroupMerge: true, allowIndividualFallback: true }
      },
      {
        id: 'node_release',
        kind: 'release_and_close',
        label: 'Tag, Action & Distill Memory',
        position: { x: 1430, y: 468 },
        config: {
          mode: 'release_and_close',
          conditionalTagRelease: true,
          postSanitizedPublicClosure: true,
          extractEngineeringMemory: true
        }
      }
    ],
    edges: [
      { id: 'e1', from: 'node_source', to: 'node_rag', label: 'new_issue' },
      { id: 'e2', from: 'node_rag', to: 'node_triage', label: 'enriched' },
      { id: 'e3', from: 'node_triage', to: 'node_triage_router', label: 'evaluated' },
      { id: 'e4', from: 'node_triage_router', to: 'node_human_plan', label: 'proceed' },
      { id: 'e5', from: 'node_triage_router', to: 'node_public_wait', label: 'needs_info' },
      { id: 'e6', from: 'node_triage_router', to: 'node_auto_close', label: 'invalid' },
      { id: 'e7', from: 'node_human_plan', to: 'node_coder', label: 'approved' },
      { id: 'e8', from: 'node_coder', to: 'node_pr_group', label: 'coded' },
      { id: 'e9', from: 'node_pr_group', to: 'node_reviewer', label: 'pr_opened' },
      { id: 'e10', from: 'node_reviewer', to: 'node_review_router', label: 'reviewed' },
      { id: 'e11', from: 'node_review_router', to: 'node_coder', label: 'blocker' },
      { id: 'e12', from: 'node_review_router', to: 'node_final_gate', label: 'approved' },
      { id: 'e13', from: 'node_final_gate', to: 'node_release', label: 'merged' }
    ]
  }
}
