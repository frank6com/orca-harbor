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

![Workbench Dual-Track Triage Gate](/screenshots/02-workbench-triage-gate.png)

*Issue #142 paused at the Plan Approval Human Gate: maintainers review internal sub-repo targets and the sanitized public reply draft, adjust sub-repos or coding agent, and dispatch work.*

---

## 3. Isolated Multi-Repo Worktrees, Quota Failover & Cross-Agent Review

When approved from the Orca sidebar (or remotely via a mobile IM card):

1. **Isolated Sub-Repo Git Worktrees & Env Provisioning**: Harbor checks out isolated branches under `.harbor/worktrees/issue-<N>/<subRepo>`, automatically copies git-ignored `.env*` files for immediate test readiness, warns via **Parallel Worktree Conflict Guard** if two active runs touch the same file, and prunes completed worktrees automatically per `worktreeRetentionHours` (default 24h; `0` = immediate).
2. **Automatic Rate-Limit Failover**: If the primary coding agent hits a subscription quota cap or `429 Rate Limit`, Harbor automatically hands off remaining work in the same worktree to your configured fallback agent.
3. **Polyglot Test Runner, Cross-Agent Review & Inline Diff Drawer**: After auto-committing any remaining worktree edits and opening linked PRs (via `gh`/`glab` or GitHub/GitLab/Gitea REST APIs), Harbor auto-detects `pnpm`/`bun`/`yarn`/`npm`/`cargo`/`go`/`pytest`, prunes noisy lockfiles from unified diffs, dispatches a **distinct reviewer agent** with bounded rework guards, and exposes an **Inline Multi-Repo Diff Preview** drawer right inside the card.

---

## 4. Topological One-Click Atomic Merge & Conditional Release

At the **Final Review & Merge Gate**, Harbor orders all linked sub-repo PRs according to your `dependsOn` dependency graph (e.g., `shared-protocol #48` → `cloud-gateway #119` → `desktop-client #204`):

- **One-Click Topological Atomic Merge**: Verifies CI checks and mergeability across all PRs, then merges the entire cross-repo PR group in upstream-first order.
- **Per-Repo Merge Fallback**: Every PR item retains its own **`Merge 1`** and **`View PR`** buttons for granular manual merging.
- **Conditional SemVer Tag & GitHub Actions**: Preview exact next SemVer tags (`v2.4.0 → v2.5.0`) across affected sub-repos, select post-merge GitHub Actions workflows to trigger, post a sanitized closure comment to the public issue, and distill engineering memory automatically.

![Topological Linked PR Group Atomic Merge](/screenshots/03-atomic-pr-group-merge.png)

*Issue #138 ready for topological atomic merge across 3 sub-repositories after passing heterogeneous Cross-Agent PR Review, complete with SemVer tag preview and workflow triggers.*
