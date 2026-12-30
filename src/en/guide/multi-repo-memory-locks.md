# Multi-Repo, Locks & Memory

Switch to the **Repos & Mem** tab for panoramic visibility across every repository in your workspace, serverless team concurrency control, and Harbor's self-evolving local RAG memory engine.

## Multi-Repo Telemetry Matrix

Harbor aggregates live Git and tracker telemetry across your orchestration root, public issue collection repo, and every sub-repository:

- **At-a-Glance Health**: Monitor current branches, latest SemVer tags, active isolated worktrees, dirty file counts, and open PRs per repository.
- **1-Click In-App Navigation**: Every repository card provides `Issues`, `PRs`, `Actions`, `Tags`, and `Shell` buttons that open directly inside **Orca's built-in browser tab** (or focus a terminal in that sub-repo) without leaving your IDE.

![Multi-Repo Telemetry Matrix](/screenshots/04-multi-repo-matrix.png)

> Live branch, latest tag, active worktree, and PR telemetry across the orchestration root, public tracker, and sub-repositories with 1-click Orca browser links.

## Bilingual BM25 RAG & Self-Evolving Memory

Harbor embeds a zero-dependency **Chinese/English BM25 retrieval engine** alongside a Git-shared engineering guardrail store:

1. **Historical Similar-Issue RAG & Cross-Repo Contracts**:
   - Indexes past resolved root causes, linked PRs, and declared cross-repo schema contracts (`Protobuf`, `OpenAPI`, shared `types.ts`);
   - Automatically enriches incoming issue triage and supports instant interactive keyword search.
2. **Self-Evolving Lessons Memory (`.harbor/memory/lessons.jsonl`)**:
   - Deduplicates cross-review rejections and maintainer gate comments by content hash into **`✗ Anti-Pattern`** vs. **`✓ Mandatory Rule`** pairs scoped to specific sub-repositories;
   - Committed to the root orchestration repo so every teammate's coding and review agents enforce hard-won project lessons.
3. **Heterogeneous Agent 1st-Pass Leaderboard**:
   - Tracks total dispatches, first-pass review approval rates, repair rounds, and quota failover counts per local CLI agent.

## Serverless Git-CAS Distributed Task Locks

When multiple teammates run Harbor locally against the same issue backlog, Harbor uses atomic **Git Plumbing Compare-And-Swap (`refs/harbor/locks/*`)** inside your private orchestration repo to prevent duplicate issue claims without deploying a cloud server:

1. **Zero Branch Pollution**: Builds lock metadata (`holder`, `machineId`, `stage`, `leaseUntil`) directly in Git's object store via `git hash-object` → `git mktree` → `git commit-tree` without touching `HEAD` or any branch history.
2. **Atomic Remote Claim**: Executes a non-force `git push origin <sha>:refs/harbor/locks/<issue-key>`. Git's native ref-update atomicity guarantees only the first machine wins; peers immediately skip the claimed issue.
3. **Lease Heartbeats & Stale Recovery**: Active runs renew leases every 15 minutes via `--force-with-lease`; if a machine goes offline past the lease TTL (default 120 min), teammates can reclaim expired locks in 1 click.

![BM25 RAG, Self-Evolving Memory & Git-CAS Locks](/screenshots/05-rag-evolving-memory.png)

> Bilingual BM25 historical search, `.harbor/memory/lessons.jsonl` guardrails, Agent 1st-Pass approval stats, and serverless `refs/harbor/locks/*` distributed task locks.
