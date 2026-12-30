# Release History & v1.0.0 Changelog

Harbor has evolved from its zero-dependency `v0.1.0` protocol foundation into **`v1.0.0`**, incorporating battle-tested engineering patterns from leading open-source agent orchestrators.

---

## `v1.0.0` — Focus-Safe Rendering, Inline Multi-Repo Diff Preview & v1.0 Test Suite

- **Focus-Preserving & IME-Safe Render Controller (`dom-focus.ts`)**: Defers background polling DOM swaps while the user is typing or composing IME input, restoring exact focus and `selectionStart`/`selectionEnd` cursor ranges after actions.
- **Inline Multi-Repo Diff Preview Drawer (`diff-drawer.ts`)**: Inspired by `vibe-kanban`, maintainers can expand per-subrepo changed file lists and pruned unified diffs directly inside Workbench run cards before merging.
- **Parallel Worktree Conflict Guard Banner & Memory Hit Badges (`×N`)**: Highlights overlapping file edits across concurrent active runs and surfaces deduplicated occurrence counts on self-evolving engineering lessons.

---

## `v0.9.0` — Zero-Dep Feishu Binary Frame Codec, Auto-Reconnect & Block YAML

- **Zero-Dependency Feishu `pbbp2.Frame` Binary Protobuf Codec (`feishu-frame.ts`)**: Modeled on `larksuite/node-sdk`, natively decodes binary `ArrayBuffer` frames, handles `ping/pong`, and replies with `<10ms` binary ACK frames plus mobile card toast confirmations well within Feishu's 3-second callback window.
- **Jittered Exponential Backoff Auto-Reconnect (`1s → 30s`)**: Automatically heals dropped WebSocket connections across Feishu, DingTalk Stream, and Slack Socket Mode after sleep/wake or network blips.
- **YAML Multi-Line Block Scalars (`|` & `>`)**: Full support for hand-edited multi-line literal (`|`, `|-`) and folded (`>`, `>-`) strings in `yaml-lite.ts`.

---

## `v0.8.0` — Per-Workspace Isolation, Worktree Lifecycle Guard & `beads` Memory

- **Per-Workspace Bucketed Persistence (`harbor.runtime.v2`)**: Isolates runs, gates, PR groups, and inbox queues per orchestration `rootPath` (with seamless `v1` migration) while keeping personal CLI role preferences global.
- **Worktree Lifecycle Manager & Conflict Guard (`worktree-manager.ts`)**: Inspired by `openorchestrator`, provisions git-ignored `.env*` files into new worktrees, prunes completed worktrees past `worktreeRetentionHours` (default 24h; `0` = immediate), and detects overlapping file edits across parallel runs.
- **15-Minute Git-CAS Lock Heartbeats & `beads`-Inspired Memory Deduplication**: Renews owned `refs/harbor/locks/*` leases via `--force-with-lease` in the background; upgrades `lessons.jsonl` to deterministic content-hash IDs, EOF append-only writes, and token-Jaccard duplicate merging with `hitCount`-boosted BM25 recall.
- **Worktree Path-Sandboxed Guardrails**: Blocks coding sessions from mutating files outside isolated issue worktrees and inspects nested `bash -c` subshell commands.

---

## `v0.7.0` — Headless CLI Triage/Review Runner & Full REST PR Loop

- **Headless Read-Only CLI Runner & Token-Aware Diff Pruning (`cli-runner.ts`)**: Inspired by `Codium-ai/pr-agent`, executes local CLIs non-interactively to produce structured JSON triage & cross-review reports, strips noisy lockfiles/minified bundles from diffs, and auto-detects `pnpm`, `bun`, `yarn`, `npm`, `cargo test`, `go test`, and `pytest`.
- **Full REST API PR Creation & Auto-Commit Safety Net (`adapters.ts`)**: Auto-stages uncommitted agent edits before pushing and supports full REST API PR/MR creation, lookup, labeling, and closure across GitHub PAT, GitLab, and Gitea (plus unified release/tag finalization when merging single PRs individually).

---

## `v0.1.0` ~ `v0.6.0` — Foundational Milestones

- **`v0.6.0`**: Auto-discovery onboarding wizard, dynamic single-spine Closed-Loop Workbench, live CLI model selector, and per-platform Mobile IM setup wizard.
- **`v0.5.0`**: Dynamic reorderable Step Sequencer + localized 2D Bezier DAG Canvas + conflict-free 3-way YAML editor sync.
- **`v0.4.0`**: Native per-software live CLI model prober, serverless mobile IM bridges, and dynamic DAG worker.
- **`v0.3.0`**: Multi-platform adapters, dual-track public leak sanitizer, bilingual BM25 RAG, and `agent.tool.before` guardrails.
- **`v0.2.0`**: Multi-repo topology discovery, `.harbor/` bootstrapper, and serverless `refs/harbor/locks/*` Git-CAS locks.
- **`v0.1.0`**: Orca Plugin v2 zero-dependency manifest, typed RPC protocol, and i18n foundation.
