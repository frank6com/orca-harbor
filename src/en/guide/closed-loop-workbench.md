# Closed-Loop Workbench Manual

The **Workbench** tab is your daily command center. Its step progress bar is never hardcoded — it dynamically mirrors the exact stages, order, and role bindings of `.harbor/pipeline.harbor.yaml`.

## Stage 1: Issue Sync, Manual Queue vs. Auto-Pilot & New Tasks

- **Manual Queue Mode (`Auto: OFF`, Default)**: Clicking **Sync** fetches open issues into `STEP 1 Open Issues Queue` without burning any AI quota. Click **AI Triage** on high-value items, **Skip** noise, or **View** to open the issue inside Orca's built-in browser.
- **Auto-Pilot Mode (`Auto: ON`)**: Newly discovered open issues automatically acquire a `refs/harbor/locks/*` Git lock and enter read-only AI triage, pushing mobile IM approval cards when actionable.
- **Direct Requirement Creation (`+ New Task`)**: Start an engineering task locally without opening a browser first, with an optional checkbox to simultaneously create a real GitHub Issue on your remote tracker.

## Stage 2: Read-Only Dual-Track Triage & Plan Approval Gate

During triage, Harbor injects BM25 historical matches and team memory while physically blocking file writes via Orca's `agent.tool.before` and `terminal.send` hooks. Actionable (`proceed`) issues pause at the **Plan Approval Gate**:

![Workbench Dual-Track Triage Gate](/screenshots/02-workbench-triage-gate.png)

> Issue `#142` paused at the Plan Approval Gate with internal sub-repo routing, provenance badge, and editable sanitized public reply draft.

Controls available at this gate:
1. **Execution Provenance Badge**: Explicitly indicates whether the analysis ran via **`Live CLI`** or **`Local Analyzer`** fallback (hover for details).
2. **Editable Sanitized Public Reply Draft**: Tweak the outgoing public reply text directly inside the card (re-sanitized automatically on submit) and optionally check *Post reply above to public issue upon approval*.
3. **Target Sub-Repo Checkboxes & Temporary Agent Override**: Check/uncheck affected sub-repositories and optionally override the coding CLI for this run.
4. **Maintainer Instructions & 3 Decisions**:
   - Architectural notes entered here are both injected into the coding brief and distilled as a draft guardrail lesson;
   - **Approve & Dispatch Agent** creates isolated worktrees and launches coding;
   - **Ask Info** posts the sanitized reply to request reporter logs and releases the lock;
   - **Close** posts the sanitized explanation and closes the remote issue.

## Stage 3: Isolated Multi-Repo Coding & Human Intervention

1. **Isolated Sub-Repo Worktrees & `.env` Sync**: Harbor creates `.harbor/worktrees/issue-<N>/<subRepo>` on branch `harbor/issue-<N>` and copies local `.env*` files so your main working tree stays untouched. Click **`Brief ↗`** to inspect the generated `HARBOR_TASK_BRIEF.md`.
2. **Conflict Guard & Quota Failover**: Overlapping file edits across concurrent runs trigger a top **Conflict Guard** banner; `429` rate limits automatically fail over to your configured backup CLI in the same worktree.
3. **Auto-Advance vs. Manual Confirmation**:
   - When the coding CLI finishes and exits (`done`), Harbor automatically advances to PR creation and cross-review;
   - Click **`View Terminal`** anytime to interact with the CLI. If the CLI paused for a confirmation or you tweaked code manually, click **`Confirm Coded → Open PR & Review`** to stage any remaining edits, push branches, open linked PRs, and trigger cross-review immediately.

## Stage 4: Cross-Agent Review, Inline Diffs & Topological Merge

Harbor runs detected test suites (`pnpm`, `bun`, `yarn`, `npm`, `cargo test`, `go test`, `pytest`), strips noisy lockfiles from diffs, and dispatches a **distinct reviewer CLI**. Passing runs pause at the **Final Merge Gate**:

![Topological Linked PR Group Atomic Merge](/screenshots/03-atomic-pr-group-merge.png)

> Issue `#138` ready for topological atomic merge (`shared-protocol → cloud-gateway → desktop-client`) with inline multi-repo diff preview and SemVer tag calculation.

1. **Inline Multi-Repo Diff Drawer**: Expand per-subrepo file stats and unified diff hunks right inside the card without leaving Orca.
2. **One-Click Topological Merge vs. Single-Repo Fallback**: Click **`Approve & Atomic Merge to main`** to merge all linked PRs sequentially in upstream-first `dependsOn` order, or use **`Merge 1`** beside individual PRs for step-by-step landing.
3. **Conditional SemVer Tags & Workflows**: Select `none`, `patch`, `minor`, or `major` (with live `v2.4.0 → v2.5.0` previews) and check post-merge GitHub Actions workflows to trigger upon completion.
