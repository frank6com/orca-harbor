# Multi-Repo Topology, Locks & Publishing

Switch to the **Repos & Mem** tab to manage sub-repository merge dependencies, search historical BM25 memory, inspect serverless Git locks, and prepare Harbor (or your own fork) for team distribution or the **Orca Community Plugins** directory.

## Multi-Repo Matrix & Inline `dependsOn` Topology Editor

Every repository card displays live branch, latest SemVer tag, active worktrees, dirty file count, and open PRs alongside 1-click **`Issues`**, **`PRs`**, **`Actions`**, **`Tags`** (opening directly in **Orca's built-in browser tab**) and **`Shell`** buttons.

Expand **`Edit Topological Dependencies & Release Workflows`** at the bottom of any sub-repository card to update `.harbor/workspace.yaml` visually:
1. **Upstream Sub-Repos (`dependsOn`)**: Check which sibling sub-repos must merge *before* this repository during atomic PR group merges (e.g., `cloud-gateway` depends on `shared-protocol`).
2. **Role Description**: Helps AI Triage route incoming issues to the right sub-repositories accurately.
3. **Default Release Workflows**: Comma-separated workflow filenames (e.g., `release.yml, deploy-prod.yml`) pre-selected at the Final Merge Gate.

![Multi-Repo Telemetry Matrix](/screenshots/04-multi-repo-matrix.png)

> Live branch, tag, worktree, and PR telemetry across all repositories with 1-click Orca browser links and inline `dependsOn` topology editing.

## Bilingual BM25 RAG & Self-Evolving Memory

- **Historical Search**: Queries resolved issue root causes and cross-repo API contracts (`*.proto`, `openapi.yaml`, `types.ts`) locally using CJK-bigram + English BM25 ranking.
- **Self-Evolving Guardrails (`.harbor/memory/lessons.jsonl`)**: Review pushbacks and maintainer gate instructions automatically distill into content-hash deduplicated **`✗ Anti-Pattern`** vs. **`✓ Mandatory Rule`** entries (with `×N` hit badges) injected into future tasks touching those sub-repositories.

## Serverless Git-CAS Distributed Task Locks (`refs/harbor/locks/*`)

Harbor prevents multiple teammates from double-claiming the same issue without any cloud coordination server:
1. Constructs lock metadata directly in Git's object store (`git hash-object` → `git mktree` → `git commit-tree`) with zero branch or working-tree noise;
2. Claims ownership atomically via `git push origin <sha>:refs/harbor/locks/<issue-key>`;
3. Renews active leases every 15 minutes via `--force-with-lease` and lets teammates click **Reclaim Stale** if a machine goes offline past the lease TTL.

![BM25 RAG, Self-Evolving Memory & Git-CAS Locks](/screenshots/05-rag-evolving-memory.png)

> Bilingual BM25 search, `.harbor/memory/lessons.jsonl` guardrails, Agent 1st-Pass leaderboard, and serverless `refs/harbor/locks/*` distributed locks.

## Production Distribution & Publishing to Orca Plugins

### Option 1: Direct Git URL Installation (Immediate Production Use)

Any user or teammate can install directly from GitHub without waiting for marketplace listing:
- In **Orca → Settings → Plugins → Add plugin → From a Git URL…**, enter `https://github.com/frank6com/orca-harbor.git` (or run `orca plugin install frank6com/orca-harbor`).
- Orca automatically resolves the latest `vX.Y.Z` tag, pins the exact commit SHA and `contentHash`, and prompts for capability approval.

### Option 2: Listing in the Official Orca Community Directory (`orca.dev/plugins`)

Orca's plugin directory (`https://orca.dev/plugins/add`) lists public GitHub repositories **automatically** — no manual PR or ticket required:

1. **Validate Manifest v2**: Ensure `orca-plugin.json` at the repo root declares `"manifestVersion": 2`, `"publisher": "<your-github-owner>"` (e.g., `"publisher": "frank6com"`), and `"license": "MIT"` with a `LICENSE` file and zero binary executables:
   ```bash
   orca plugin validate .
   orca plugin check .
   ```
2. **Add the `orca-plugin` GitHub Topic**:
   ```bash
   gh repo edit frank6com/orca-harbor --add-topic orca-plugin
   ```
3. **Push a SemVer `vX.Y.Z` Tag**:
   The crawler indexes new `vX.Y.Z` tags into its append-only lockfile (`releases.lock.json`):
   ```bash
   git tag v0.11.0 && git push origin v0.11.0
   ```
4. **Check Listing Status**: Visit `https://orca.dev/plugins/<owner>/<repo>` to inspect validation status (optionally add a 16:10 `cover` ≥800×500 and up to six `screenshots` ≥1280×800 in `orca-plugin.json` for rich marketplace cards).
