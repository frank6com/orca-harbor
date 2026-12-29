# Closed-Loop Workbench & Atomic PR Group Merge

Once initialized, the Harbor sidebar opens to the **Closed-Loop Workbench**. Its step progress bar is **never hardcoded** — it dynamically mirrors the exact count, order, and role bindings of your `.harbor/pipeline.harbor.yaml`.

---

## 1. Local Issue Polling: Manual Queue vs. Auto-Pilot

Harbor polls your configured issue tracker locally without spending a single minute of GitHub Actions AI quota:

- **Manual Queue Mode (Default)**: Untriaged open issues appear in the `STEP 1 Open Issues Queue` so you can pick high-priority items for **AI Triage**, skip noise, or click **`+ New Task`** to start a requirement directly.
- **Auto-Pilot Mode**: Toggle `Auto: ON` to automatically claim a serverless Git lock and dispatch read-only AI triage for newly discovered open issues.

---

## 2. Read-Only Dual-Track Triage & Plan Approval Gate

During triage, Harbor uses Orca's synchronous `agent.tool.before` and `terminal.send` hooks to **physically block file mutations and destructive shell commands**, producing a **Dual-Track Triage Report**:

- **Internal Architectural Plan**: Lists target private sub-repositories, suspected source paths, and risk assessment for maintainers.
- **Sanitized Public Reply Draft**: Strips local filesystem paths, private repository slugs, internal symbols, and secrets before anything is posted to a public issue tracker.

<div class="hb-shot-panel">

![Workbench Dual-Track Triage Gate](/screenshots/02-workbench-triage-gate.png)

<div class="hb-shot-caption">Issue #142 paused at the Plan Approval Human Gate: maintainers review internal sub-repo targets and the sanitized public reply draft, adjust sub-repos or coding agent, and dispatch work.</div>
</div>

---

## 3. Isolated Multi-Repo Worktrees, Quota Failover & Cross-Agent Review

When approved from the Orca sidebar (or remotely via a mobile IM card):

1. **Isolated Sub-Repo Git Worktrees**: Harbor checks out isolated branches under `.harbor/worktrees/issue-<N>/<subRepo>` so background agents never disturb your active working tree.
2. **Automatic Rate-Limit Failover**: If the primary coding agent hits a subscription quota cap or `429 Rate Limit`, Harbor automatically hands off remaining work in the same worktree to your configured fallback agent.
3. **Heterogeneous Cross-Agent PR Review**: After opening linked sub-repo PRs, Harbor dispatches a **distinct reviewer agent** (e.g., `Antigravity` auditing `Codex`'s PRs) with a bounded rework loop guard (default max 2 rounds) before escalating or advancing to final merge.

---

## 4. Topological One-Click Atomic Merge & Conditional Release

At the **Final Review & Merge Gate**, Harbor orders all linked sub-repo PRs according to your `dependsOn` dependency graph (e.g., `shared-protocol #48` → `cloud-gateway #119` → `desktop-client #204`):

- **One-Click Topological Atomic Merge**: Verifies CI checks and mergeability across all PRs, then merges the entire cross-repo PR group in upstream-first order.
- **Per-Repo Merge Fallback**: Every PR item retains its own **`Merge 1`** and **`View PR`** buttons for granular manual merging.
- **Conditional SemVer Tag & GitHub Actions**: Preview exact next SemVer tags (`v2.4.0 → v2.5.0`) across affected sub-repos, select post-merge GitHub Actions workflows to trigger, post a sanitized closure comment to the public issue, and distill engineering memory automatically.

<div class="hb-shot-panel">

![Topological Linked PR Group Atomic Merge](/screenshots/03-atomic-pr-group-merge.png)

<div class="hb-shot-caption">Issue #138 ready for topological atomic merge across 3 sub-repositories after passing heterogeneous Cross-Agent PR Review, complete with SemVer tag preview and workflow triggers.</div>
</div>
