# Reorderable Step Sequencer & 2D Visual DAG Canvas

Every stage in Harbor is user-configurable. Click **Edit Steps** in the sidebar or open `.harbor/pipeline.harbor.yaml` in Orca to launch Harbor's full-screen **Custom Pipeline Editor**, featuring live 3-way synchronization between the **Step Sequencer**, **2D Bezier DAG Canvas**, and **YAML source** (with 50-step Undo/Redo and live DAG validation).

---

## 1. Dynamic Reorderable Step Sequencer

The default **Step Sequencer** lets you reshape your workflow without touching raw node wires:

- **3 One-Click Workflow Templates**: Switch between *Dual-Gate Enterprise Loop*, *Fast Single-Gate Autopilot*, and *Lean Quota-Saving Loop*, then customize any step further.
- **Move Any Step Up or Down**: Every stage after the entry trigger includes **`↑ Move Up`** and **`↓ Move Down`** controls to swap execution order immediately.
- **Insert or Remove Stages Anywhere**: Click **`+ Insert New Stage After Step k`** between any two steps to add extra analysis, coding, test-writing, security review, or human approval gates; removing a step automatically bridges its upstream and downstream neighbors.
- **Inline Stage Configuration**: Expand any step card in place to bind role slots, role prompt files (`.harbor/roles/*.md`), SOP checklists, and sanitization policies.

<div class="hb-shot-wide">

![Harbor Dynamic Step Sequencer](/screenshots/08-pipeline-sequencer.png)

<div class="hb-shot-caption">Step Sequencer mode: reorder steps up/down, insert new stages between any pair of steps, and expand inline parameter forms — synced live with the sidebar Workbench.</div>
</div>

---

## 2. 2D Visual Bezier DAG Canvas

Switch to **2D Visual Node Canvas** whenever you want to inspect or wire multi-branch `condition_router` paths and rework loop guards visually:

- **Fluid Canvas Navigation**: Grab-to-pan, `Cmd/Ctrl + Wheel` zoom, `Fit View`, `Auto-Layout`, and drag-to-connect animated Bezier wires.
- **Structured Visual Inspector Drawer**: Click any node or edge to edit domain-specific dropdowns and checklists populated directly from your workspace's discovered sub-repos, SOPs, role prompts, and probed local CLI models.

<div class="hb-shot-wide">

![Harbor 2D Visual DAG Canvas](/screenshots/09-pipeline-dag-canvas.png)

<div class="hb-shot-caption">2D Visual DAG Canvas showing 3-way triage routing and bounded rework loop guards alongside the structured Multi-Repo Coding Agent inspector drawer.</div>
</div>

---

## 3. Built-In 9 Pipeline Node Types

| Node Kind | Purpose & Configurable Capabilities |
| :--- | :--- |
| `issue_source` | Polls GitHub / GitLab / Gitea / Jira / ZenTao issues, filters labels, and claims `refs/harbor/locks/*` atomic locks. |
| `context_enricher` | Injects bilingual BM25 similar-issue RAG hits, cross-repo API contracts, and `.harbor/memory/lessons.jsonl` rules. |
| `readonly_agent` | Runs inside fail-closed read-only hooks to assess feasibility, locate target sub-repos, and draft dual-track reports. |
| `condition_router` | Routes branches on triage (`proceed` / `needs_info` / `invalid`) or review verdicts (`approved` / `blocker` / `escalate`) with max loop caps. |
| `human_gate` | Pauses execution for maintainer sign-off in the Orca sidebar or via mobile Feishu / DingTalk / Telegram / Slack / WeCom cards. |
| `coding_agent` | Creates isolated sub-repo Git worktrees, mounts SOPs, dispatches the bound CLI agent, and fails over on quota rate limits. |
| `linked_pr_group` | Packages multi-repo PRs in `dependsOn` topological order and monitors CI status checks. |
| `cross_review_agent` | Enforces a distinct reviewer agent to audit PR diffs, test results, and SemVer release recommendations. |
| `release_and_close` | Publishes SemVer Git tags, triggers workflows, posts sanitized public closure replies, and distills engineering memory. |
