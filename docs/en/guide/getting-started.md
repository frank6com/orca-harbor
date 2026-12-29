# Quick Start & Guided Multi-Repo Onboarding

**Harbor (`frank6com.harbor`)** is built for **Multi-Repo engineering workspaces** where an orchestration root repository coordinates multiple backend services, shared protocol packages, and client sub-repositories. The plugin ships with **zero external npm runtime dependencies** so it installs directly in [Orca](https://orca.dev) from a Git URL with zero build steps.

---

## 1. Install Directly from Git URL in Orca

1. Open **Orca → Settings → Plugins** (ensure Plugins are enabled).
2. Click **Add plugin → From a Git URL…** and enter:
   ```text
   https://github.com/frank6com/orca-harbor.git
   ```
3. Review and approve the requested workspace, agent, and OS keyring permissions.
4. Click the **Harbor Anchor** icon in Orca's right sidebar.

---

## 2. Auto-Discovery & 1-Click Guided Setup

When you open an uninitialized orchestration root folder in Orca, Harbor scans your directory topology and pre-fills the guided onboarding wizard non-destructively:

- **Root Metadata & Existing Assets**: Automatically detects your Git remote, default branch, version tag, `workspace.manifest.yaml`, `.gitmodules`, `sops/*.md`, `.agents/skills/*`, and `AGENTS.md`.
- **Two Issue Collection Modes**:
  - **Root Repo Issues**: Ideal for open-source repositories or internal monorepos/meta-repos.
  - **Separate Public / External Tracker (Recommended for Closed-Source)**: Polls issues from a dedicated public feedback repo (or self-hosted GitLab / Gitea / Jira / ZenTao) and activates the **Dual-Track Leak Guard**.
- **Discovered Sub-Repositories & Dependency Graph**: Pre-selects discovered nested Git sub-repositories along with their `dependsOn` upstream relationships.

<div class="hb-shot-panel">

![Guided Multi-Repo Onboarding Wizard](/screenshots/01-auto-onboarding.png)

<div class="hb-shot-caption">Harbor auto-detects the root orchestration repo, existing SOPs & Skills, and 4 sub-repositories while enabling dual-track leak sanitization for a separate public feedback tracker.</div>
</div>

---

## 3. Shared `.harbor/` Directory Layout

Clicking **Initialize Workflow** scaffolds a clean, Git-friendly `.harbor/` folder inside your orchestration root:

```text
<orchestration-root>/
├── .harbor/
│   ├── workspace.yaml          # Root repo, issue source, sub-repos & dependsOn topology
│   ├── pipeline.harbor.yaml    # Visual DAG workflow definition (opens in CustomEditor)
│   ├── roles/                  # Markdown role prompts (triage, coder, reviewer, etc.)
│   ├── sops/                   # Standard operating procedures linked to coding/review stages
│   ├── memory/
│   │   └── lessons.jsonl       # Git-shared self-evolving engineering guardrails
│   └── worktrees/              # Git-ignored isolated per-issue sub-repo worktrees
```

::: tip Zero-Friction Team Distribution
Workflow definitions, SOPs, and engineering memory live inside `.harbor/` in your orchestration repo, while each developer's **personal CLI model choices and API/IM credentials** stay locally in Orca storage and the OS keyring. When teammates clone the root repo and open it in Orca, Harbor loads the exact team workflow automatically and offers 1-click cloning for any missing sub-repositories.
:::
