# Quick Start & Example Walkthrough

**Harbor (`frank6com.harbor`)** is built for **Multi-Repo engineering workspaces** where a top-level orchestration repository coordinates multiple backend services, shared protocol packages, and client sub-repositories. This guide walks through a complete Day-0 setup and first multi-repo delivery loop using the **`AcmeCloudSuite` 4-subrepo example**.

## Recommended Multi-Repo Folder Layout

Organize your workspace with an **orchestration root folder** at the top level containing shared SOPs and nested sub-repository folders, and **open that top-level orchestration folder in [Orca](https://orca.dev)**:

```text
AcmeCloudSuite/                 # Orchestration root (open THIS folder in Orca!)
├── sops/                       # Team-wide coding standards, API contracts & SOPs
├── shared-protocol/            # Sub-repo 1 (Upstream Protobuf / TS types, no dependencies)
├── cloud-gateway/              # Sub-repo 2 (API Gateway, dependsOn: shared-protocol)
├── desktop-client/             # Sub-repo 3 (Desktop App, dependsOn: shared-protocol, cloud-gateway)
└── mobile-companion/           # Sub-repo 4 (Mobile App, dependsOn: cloud-gateway)
```

## Step 1: Install Harbor in Orca

1. Open **Orca → Settings → Plugins** (ensure Plugins are enabled).
2. Click **Add plugin → From a Git URL…** and enter:
   ```text
   https://github.com/frank6com/orca-harbor.git
   ```
   (Or run `orca plugin install frank6com/orca-harbor` in your terminal.)
3. Approve the requested local workspace, agent launch, and OS keyring permissions.
4. Click the **Harbor Anchor** icon in Orca's right sidebar.

## Step 2: Guided Day-0 Workspace Onboarding

When you focus an uninitialized `AcmeCloudSuite` folder in Orca, Harbor scans the directory non-destructively and pre-fills the **Guided Onboarding Wizard**:

1. **Verify Detected Assets**: Review the detected Git remote, default branch, existing `sops/*.md`, and Skills badges.
2. **Choose Issue Collection Mode**:
   - **Root Repo Issues**: Best for open-source projects or internal meta-repos.
   - **Separate Public / External Tracker (Recommended for Closed-Source)**: Poll issues from a dedicated public feedback repo (e.g., `acme-org/acme-public-feedback`) or self-hosted GitLab / Gitea / Jira / ZenTao. Enabling this mode activates the **Dual-Track Leak Guard** to strip private sub-repo names, local paths, and secrets from public replies.
3. **Confirm Sub-Repositories & `dependsOn` Graph**: Check the discovered sub-repositories (and optionally add extra `dir=owner/repo` entries).
4. Click **Initialize AcmeCloudSuite Workflow**.

![Guided Multi-Repo Onboarding Wizard](/screenshots/01-auto-onboarding.png)

> Example onboarding view: Harbor auto-detects `AcmeCloudSuite`, existing SOPs & Skills, and 4 sub-repositories with Dual-Track Leak Guard enabled for `acme-org/acme-public-feedback`.

### What `.harbor/` Stores (Shared vs. Local)

| Path | Commit to Git? | Purpose |
| :--- | :--- | :--- |
| `.harbor/workspace.yaml` | **Yes (Shared)** | Root repo, issue tracker source, sub-repo inventory, and `dependsOn` merge order. |
| `.harbor/pipeline.harbor.yaml` | **Yes (Shared)** | Visual workflow specification editable in **Harbor Flow**. |
| `.harbor/roles/*.md` | **Yes (Shared)** | System prompts for `triage`, `coder`, `reviewer`, and custom role slots. |
| `.harbor/sops/*.md` | **Yes (Shared)** | Standard operating procedures mounted into coding and review agents. |
| `.harbor/memory/lessons.jsonl` | **Yes (Shared)** | Content-hash deduplicated team guardrails distilled from review pushbacks. |
| `.harbor/worktrees/` & `runs/` | **No (Git-ignored)** | Per-issue isolated sub-repo Git worktrees and local headless CLI artifacts. |

## Step 3: Bind Local CLI Models & Auth (1 Minute)

Open the **Setup** tab in the Harbor sidebar to configure your personal machine bindings (stored locally, never polluting Git):

1. **Git Authentication**: If you are signed in via `gh auth login`, Harbor detects and reuses your session automatically. Otherwise, save a PAT once into your OS keyring.
2. **Role Slot Bindings**:
   - `triage`: Bind a fast read-only analysis CLI (e.g., `CodeBuddy`);
   - `coder`: Bind your primary coding CLI and reasoning effort (e.g., `Codex` · `high`);
   - `reviewer`: **Pick a different CLI from `coder`** (e.g., `Antigravity`) for heterogeneous cross-review;
   - `Quota Failover Agent`: Select a backup CLI to take over automatically on `429` rate limits.

## Step 4: Run Your First Multi-Repo Requirement

Return to the **Workbench** tab:
1. Click **Sync** to pull open issues and click **AI Triage** on an item (or click **`+ New Task`** to create a requirement directly).
2. Review the internal sub-repo plan and editable sanitized public reply at the **Plan Approval Gate**, add any architectural note, and click **Approve & Dispatch Agent**.
3. Harbor prepares isolated `.harbor/worktrees/issue-<N>/` branches, launches your coding CLI, opens linked PRs in `dependsOn` order, runs heterogeneous cross-review, and pauses at the **Final Merge Gate** where you can inspect inline diffs and merge all PRs in 1 click.

## Troubleshooting FAQ

::: details Harbor says focus is on my OS home directory (~)
Click one of the **Detected Open Projects** buttons in the Harbor card or select your orchestration root folder in Orca's left explorer so Harbor switches context away from `~`.
:::

::: details Why does a triage card show "Local Analyzer" instead of "Live CLI"?
Harbor invokes your `triage` CLI in non-interactive read-only mode. If that CLI binary is not in `PATH`, not signed in, or times out, Harbor falls back to its local sub-repo topology analyzer so your workflow doesn't stall. Hover over the badge to see the exact diagnostic note.
:::
