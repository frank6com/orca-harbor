# Harbor Flow Pipeline Designer

No workflow stage in Harbor is hardcoded. Click **Harbor Flow** in the sidebar or open `.harbor/pipeline.harbor.yaml` in Orca to launch the full-screen visual workflow editor.

## Two Parallel Views (Not Sequential Wizard Steps)

The Harbor Flow top bar provides a segmented toggle between **`List View · Steps`** and **`Graph View · DAG`** (plus an optional **`YAML Split`** preview pane):

::: tip One Pipeline, Two Parallel Perspectives
**List View** and **Graph View** are **not** "Step 1 then Step 2" — they are two synchronized views over the exact same `.harbor/pipeline.harbor.yaml` document:
- **Use `List View · Steps` for 90% of daily edits**: Apply 1-click workflow presets, move stages up or down, insert new AI agents or human gates between any two stages, toggle triage auto-routing and review loop caps inline, attach SOPs, and write stage-specific prompts.
- **Switch to `Graph View · DAG` for visual branch wiring**: Inspect 3-way triage forks and rework loop wires on a 2-tier auto-laid-out Bezier canvas, or drag wires to build custom multi-branch routing topologies.
:::

## Customizing Workflows in List View

![Harbor Flow List View](/screenshots/08-pipeline-sequencer.png)

> List View: Apply presets, reorder stages, insert new capabilities anywhere, and expand inline configuration forms synced live with the sidebar Workbench.

### 1. Built-In Workflow Presets

| Preset | Effective Stage Sequence | Best For |
| :--- | :--- | :--- |
| **Dual-Gate Enterprise Loop (Default)** | Poll → RAG → Triage → **[Plan Gate]** → Coding → PR Group → Cross-Review → **[Final Merge]** → Release | Multi-repo architecture changes requiring plan sign-off before spending coding quota. |
| **Fast Single-Gate Autopilot** | Poll → RAG → Triage → Coding → PR Group → Cross-Review → **[Final Merge]** → Release | Trusted triage queues where valid issues proceed straight to coding & peer review. |
| **Lean Quota-Saving Loop** | Poll → RAG → Triage → **[Plan Gate]** → Coding → PR Group → **[Final Merge]** → Release | Smaller iterations skipping the secondary AI review pass to conserve quota. |

### 2. Walkthrough: Inserting a Custom "Security Audit Agent"

1. Click **`+ Insert New Step After #k`** below `Assemble Linked PR Group` and choose **`Cross-Review Agent`**.
2. Rename the step title inline to **`Cross-Repo Security Audit`**.
3. In its expanded configuration form:
   - **Assigned Role Slot**: Select **`+ Create Dedicated Role Slot…`** and name it `security_review` (this slot automatically appears in the sidebar Setup tab so each teammate can bind their preferred local model);
   - **Stage-Specific Extra Instructions**: Type `Audit OAuth token scopes, SQL/command injection, and cross-repo error leaks` (or click **`Edit File ↗`** beside Role / SOP files to edit `.md` files directly in Orca);
   - **Attached Workspace SOPs**: Check `sops/security-checklist.md`.

### 3. Cohesive Routing & Atomic Step Reordering

Triage side-exits (`needs_info` auto-reply & `invalid` auto-close switches) and Review rework loop guards (`maxLoopCount` selector) are embedded directly inside the **Read-Only Triage** and **Cross-Review Agent** cards in List View. Moving or removing either stage automatically moves or bridges its paired router atomically so routing logic never gets mis-ordered.

## Visual Wiring in Graph View

![Harbor Flow 2D Graph View](/screenshots/09-pipeline-dag-canvas.png)

> Graph View: 2-tier topological swimlanes showing 3-way triage routing and rework loop wires alongside the right-hand node inspector drawer.

- **Navigation**: Drag background to pan, `Cmd/Ctrl + Wheel` to zoom, or click **`Fit View`** / **`Auto-Layout`**.
- **Wiring**: Drag from any node's right output port to a target node to create an animated Bezier transition wire, then click any node or wire to edit properties in the right drawer.

## Built-In 9 Node Kinds Reference

| Node Kind | Label | Runtime Responsibility & Key Settings |
| :--- | :--- | :--- |
| `issue_source` | **Issue Source** | Polls external issues on interval/manual trigger, filters labels, and acquires `refs/harbor/locks/*` locks. |
| `context_enricher` | **RAG & Memory** | Injects bilingual BM25 similar-issue root causes, cross-repo contracts, and `lessons.jsonl` rules (`maxLessons`). |
| `readonly_agent` | **Read-Only Triage** | Runs inside read-only guardrails; configures `agentSlot`, `roleFile`, `customPrompt`, leak guard, and auto-routing switches. |
| `condition_router` | **Condition Router** | Branches on `triageVerdict` or `reviewVerdict` and enforces `maxLoopCount` repair caps. |
| `human_gate` | **Human Gate** | Pauses for maintainer sign-off in Orca or mobile IM cards (`triage_approval` / `final_merge_approval`). |
| `coding_agent` | **Coding Agent** | Prepares isolated sub-repo Git worktrees + `.env`, mounts SOPs & `customPrompt`, and fails over on `429` limits. |
| `linked_pr_group` | **Linked PR Group** | Auto-commits worktree edits, opens sub-repo PRs, and sorts merge order by `dependsOn` topology. |
| `cross_review_agent` | **Cross-Review Agent** | Runs polyglot tests, compresses diffs, enforces a distinct reviewer CLI, and recommends SemVer levels. |
| `release_and_close` | **Release & Close** | Publishes SemVer tags, triggers workflows, posts sanitized public closure replies, and distills memory & Auto-ADRs. |
