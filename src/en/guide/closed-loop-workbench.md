# Closed-Loop Workbench

Once initialized, the Harbor sidebar opens to the **Closed-Loop Workbench**. Its step progress bar dynamically mirrors the exact count, order, and role bindings of your `.harbor/pipeline.harbor.yaml`.

## Local Issue Polling Modes

Harbor polls your configured issue tracker locally without consuming GitHub Actions AI minutes:

- **Manual Queue Mode (Default)**: Untriaged open issues appear in the `STEP 1 Open Issues Queue` so you can pick high-priority items for **AI Triage**, skip noise, or click **`+ New Task`** to start a requirement directly.
- **Auto-Pilot Mode**: Toggle `Auto: ON` to automatically claim a serverless Git lock and dispatch read-only AI triage for newly discovered open issues.

## Read-Only Dual-Track Triage

During triage, Harbor uses Orca's synchronous `agent.tool.before` and `terminal.send` hooks to **physically block file writes and destructive shell commands**, producing a **Dual-Track Triage Report**:

- **Internal Architectural Plan**: Lists target private sub-repositories, suspected source paths, and risk assessment for maintainers.
- **Sanitized Public Reply Draft**: Strips local filesystem paths, private repository slugs, internal symbols, and secrets before anything is posted to a public issue tracker.

![Workbench Dual-Track Triage Gate](/screenshots/02-workbench-triage-gate.png)

> Issue #142 paused at the Plan Approval Human Gate: maintainers review internal sub-repo targets and the sanitized public reply draft, adjust sub-repos or coding agent, and dispatch work.

## Isolated Worktrees & Cross-Agent Review

When approved from the Orca sidebar or remotely via a mobile IM card:

1. **Isolated Sub-Repo Worktrees & Env Sync**: Harbor checks out isolated branches under `.harbor/worktrees/issue-<N>/<subRepo>`, copies git-ignored `.env*` files for immediate test readiness, warns via **Parallel Worktree Conflict Guard** if two active runs touch the same file, and prunes completed worktrees per `worktreeRetentionHours` (default 24h; `0` = immediate).
2. **Automatic Rate-Limit Failover**: If the primary coding agent hits a subscription quota cap or `429 Rate Limit`, Harbor hands off remaining work in the same worktree to your configured fallback agent.
3. **Polyglot Tests, Cross-Agent Review & Inline Diff Drawer**: After auto-committing remaining worktree edits and opening linked PRs (via `gh`/`glab` or GitHub/GitLab/Gitea REST APIs), Harbor runs detected `pnpm`/`bun`/`yarn`/`npm`/`cargo`/`go`/`pytest` suites, prunes noisy lockfiles from unified diffs, dispatches a **distinct reviewer agent** with bounded rework guards, and provides an **Inline Multi-Repo Diff Preview** drawer inside the card.

## Topological Atomic Merge & Release

At the **Final Review & Merge Gate**, Harbor orders all linked sub-repo PRs according to your `dependsOn` dependency graph (e.g., `shared-protocol #48` → `cloud-gateway #119` → `desktop-client #204`):

- **One-Click Topological Atomic Merge**: Verifies CI checks and mergeability across all PRs, then merges the entire cross-repo PR group in upstream-first order.
- **Per-Repo Merge Fallback**: Every PR item retains individual **`Merge 1`** and **`View PR`** buttons for granular step-by-step merging.
- **Conditional SemVer Tag & Workflows**: Preview next SemVer tags across affected sub-repos, select post-merge GitHub Actions workflows to trigger, post a sanitized closure comment to the public issue, and distill engineering memory automatically.

![Topological Linked PR Group Atomic Merge](/screenshots/03-atomic-pr-group-merge.png)

> Issue #138 ready for topological atomic merge across 3 sub-repositories after passing heterogeneous Cross-Agent PR Review, complete with SemVer tag preview and workflow triggers.
