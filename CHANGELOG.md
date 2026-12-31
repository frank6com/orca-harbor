# Changelog

All notable changes to **Harbor (`frank6com.harbor`)** are documented in this file.

## [0.11.0] - 2026-12-31

### Added & Improved
- **Harbor Flow Parallel View Architecture (`editor/main.ts`)**: Replaced misleading `1. / 2.` step numbering on the view switcher with crisp vector-icon **List View · Steps (`列表视图 · 步骤编排`)** and **Graph View · DAG (`画布视图 · 分支连线`)** parallel tabs; grouped paired `condition_router` nodes atomically with Triage and Cross-Review steps in List View so routers cannot be accidentally moved out of order, and embedded intuitive auto-routing / max-repair-round switches directly inside those step cards.
- **Role/SOP Live Preview, Editor Jump & Per-Stage Custom Prompts**: Added inline Role/SOP markdown previews, one-click **`Edit File ↗`** buttons (`harbor.openWorkspaceFile`), per-stage supplemental prompt instructions (`customPrompt`), and simplified Role Slot binding (moving single-machine CLI pinning into a collapsed advanced override).
- **Direct Runtime Preferences, Sub-Repo Topology Editor & Editable Public Replies (`src/panel/main.ts`)**: Added an in-panel **Polling, Locks & Worktree Lifecycle** configuration card (`harbor.updateEnginePrefs`), inline sub-repository `dependsOn` & `releaseWorkflows` editor (`harbor.updateSubRepoConfig`), editable sanitized public reply drafts at Plan Approval gates, and transparent `Live CLI` vs. `Local Analyzer` execution provenance badges.
- **Orca Community Catalog Readiness (`orca-plugin.json`)**: Added explicit `"publisher": "frank6com"` field required by `orca.dev/plugins/add`.

## [0.10.0] - 2026-12-30

### Added
- Focus-preserving & IME-safe panel render controller (`dom-focus.ts`) preventing background polling updates from interrupting active form input or cursor selection.
- Workbench **Parallel Worktree Conflict Guard** warning banner, expandable **Inline Multi-Repo Diff Preview** drawer (`diff-drawer.ts`), and deduplicated memory hit-count badges (`×N`).
- Comprehensive `0.x` upgrade verification suite (`test/harbor-upgrades.test.ts`) covering workspace isolation, diff pruning, Conflict Guard, `beads` memory dedup, Feishu binary frames, YAML block scalars, and worktree path sandboxes.

## [0.9.0] - 2026-12-30

### Added
- Zero-dependency Feishu/Lark WebSocket binary Protobuf `pbbp2.Frame` codec (`feishu-frame.ts`) delivering `<10ms` binary ACK frames with mobile card toast confirmations and automatic Ping/Pong handling.
- Jittered exponential backoff auto-reconnect (`1s -> 30s`) across Feishu WebSocket, DingTalk Stream, and Slack Socket Mode bridges.
- Multi-line YAML block scalar (`|`, `|-`, `>`, `>-`) parsing support in `yaml-lite.ts`.

## [0.8.0] - 2026-12-30

### Added
- Per-workspace bucketed runtime persistence (`harbor.runtime.v2`) with automatic `v1` migration, eliminating cross-project run/gate leakage when switching repositories.
- Worktree lifecycle manager (`worktree-manager.ts`) featuring `.env*` environment file provisioning, configurable post-completion worktree TTL pruning (`worktreeRetentionHours`), `openorchestrator`-inspired cross-run parallel file **Conflict Guard**, and inline multi-repo diff previews.
- Background 15-minute `--force-with-lease` Git-CAS lock heartbeat renewal and `beads`-inspired content-hash append-only engineering memory deduplication with hit-count recall boosting.
- Worktree path-sandboxed write guardrails and subshell (`bash -c`) command segment inspection.

## [0.7.0] - 2026-12-30

### Added
- Headless read-only CLI triage & cross-review runner (`cli-runner.ts`) with `pr-agent`-inspired token-aware unified diff compression and polyglot test runner auto-detection (`pnpm`, `bun`, `yarn`, `npm`, `cargo`, `go test`, `pytest`).
- Complete REST API PR/MR creation, lookup, label management, and issue closure across GitHub PAT, GitLab, and Gitea, plus automatic staging/committing of uncommitted agent worktree changes before pushing.
- Preserved `linkedSopFiles` & `linkedSkillDirs` across `workspace.yaml` loads and auto-ignored `.harbor/worktrees/` and `.harbor/runs/`.

## [0.6.0] - 2026-12-29

### Added
- State-aware sidebar UI auto-detecting uninitialized orchestration roots for 1-click guided `.harbor/` setup.
- Single-spine Closed-Loop Workbench featuring in-place GitHub auth diagnostics, semi-auto Open Issues queue + Auto-Pilot toggle, and unified lifecycle cards whose progress bar dynamically mirrors `pipeline.harbor.yaml`.
- Zero-guesswork 3-dropdown Role/CLI/Model/Thinking configurator, 5-tab dedicated Mobile IM wizard, multi-repo telemetry matrix with Orca Browser quick views, and bilingual `README.md` / `README.zh-CN.md`.

## [0.5.0] - 2026-12-29

### Added
- Custom Editor (`harbor-pipeline`) with conflict-free 3-way YAML buffer synchronization and 50-step Undo/Redo.
- Dynamic Ordered Step Sequencer allowing every pipeline stage to be renamed, moved `Up`/`Down`, configured inline with real workspace SOPs & probed models, spliced out, or inserted between any two steps.
- Localized 2-tier 2D visual Bezier DAG canvas with grab-to-pan, wheel zoom, drag-to-connect port wiring, bidirectional router sync, and editor unit tests.

## [0.4.0] - 2026-12-29

### Added
- Native per-software live model & binary prober extracting real models directly from installed CLIs (`Codex`, `CodeBuddy`, `Antigravity`, `OpenCode`, etc.).
- Serverless outbound mobile IM approval bridges (Feishu WebSocket, DingTalk Stream/ActionCard, Telegram Long-Polling, Slack Socket Mode, WeCom) with OS keyring isolation.
- Dynamic node-instance DAG orchestration engine supporting isolated sub-repo `.harbor/worktrees/` preparation, heterogeneous cross-agent PR review, topological atomic PR group merge, and live `pipeline.harbor.yaml` file watching.
- Core unit tests and `orca/testing` worker integration test suite.

## [0.3.0] - 2026-12-29

### Added
- Pluggable open-source Issue & PR/Release adapters for GitHub (with auth diagnostics & remote issue creation), GitLab, Gitea, Jira, and ZenTao.
- Dual-track public/private leak sanitizer stripping internal repo slugs, local paths, and credentials from public tracker replies.
- Bilingual (CJK + Latin) BM25 RAG over historical resolved issues, cross-repo API contract snapshots, and self-evolving `.harbor/memory/lessons.jsonl` + Auto-ADR.
- Fail-closed `agent.tool.before` and `terminal.send` security guardrails fencing read-only triage and preventing unauthorized direct merges.

## [0.2.0] - 2026-12-29

### Added
- Safe child-process executor (`execFile` without shell interpolation) with full macOS/Linux user CLI `PATH` resolution.
- Deep root orchestration project auto-discovery (`workspace.manifest.yaml`, `.gitmodules`, nested Git sub-repos, `sops/*.md`, `.agents/skills/*`).
- `.harbor/` workspace scaffolder, sub-repository topological dependency sorter, and GitHub Actions workflow scanner.
- Serverless Git atomic distributed task lock manager (`refs/harbor/locks/*`) using Git plumbing (`hash-object`, `mktree`, `commit-tree`, lease push).

## [0.1.0] - 2026-12-29

### Added
- Orca Plugin v2 manifest (`frank6com.harbor`), TypeScript config, MIT license, and bilingual i18n dictionary.
- Shared multi-repo workflow domain schema, typed Panel/Editor <-> Worker RPC protocol, and zero-dependency YAML parser with 3-way DAG merge.
- Dynamic pipeline step projection helpers and baseline workflow templates (`dual_gate`, `fast_single_gate`, `lean_direct`).
