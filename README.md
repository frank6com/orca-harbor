# ⚓ Harbor (`frank6com.harbor`)

English | [简体中文](./README.zh-CN.md)

**Harbor** is a 100% free, open-source, zero-cloud-server **Multi-Repository Visual AI Workflow Engine** for [Orca](https://orca.dev).

Designed for complex multi-repository engineering setups (an **Orchestration Root Repo** coordinating multiple backend, SDK, and client sub-repositories), Harbor replaces ad-hoc chat sessions with a deterministic, visual, GitOps-driven **Issue → Triage → Human Gate → Multi-Repo Coding → Heterogeneous Cross-Agent PR Review → Topological Atomic Group Merge → Conditional Tag/Action & Self-Evolving Memory** loop.

---

## ✨ Key Capabilities

1. **Dynamic Reorderable Step Sequencer & 2D Visual DAG Canvas (`CustomEditor`)**
   - Open `.harbor/pipeline.harbor.yaml` in Orca to freely move steps `↑ Up` / `↓ Down`, insert new AI analysis/coding/review/gate stages anywhere between steps, or switch to the 2D Bezier DAG canvas — live-synced 1:1 with the sidebar Workbench progress bar and 3-way conflict-free YAML sync.
2. **Workflow-as-Code Distributed via Root Orchestration Repo (`.harbor/`) & Live Software Model Probing**
   - Auto-detects multi-repo topology (`workspace.manifest.yaml`, `.gitmodules`, nested Git repos, `sops/*.md`, `skills/`) for 1-click guided initialization, while probing real installed CLI models directly from local tools (`Codex`, `CodeBuddy / WorkBuddy`, `Antigravity`, `OpenCode`, etc.) with zero hardcoded guesswork.
3. **Public Issue Collection Repo ↔ Private Code Repos Dual-Track Leak Guard**
   - Poll issues from a dedicated public feedback repository without spending GitHub Actions AI minutes. Read-only triage agents are fenced via fail-closed `agent.tool.before` hooks and emit **dual-track reports** (detailed private file mapping for internal admins vs. strictly sanitized replies for public trackers).
4. **Serverless Git Atomic Distributed Task Locks (`refs/harbor/locks/*`)**
   - Zero cloud server needed to prevent teammates from double-claiming the same issue: Harbor uses Git plumbing (`hash-object` → `mktree` → `commit-tree` → non-force atomic `git push` / `--force-with-lease`) on your private root repo without polluting branches or commit history.
5. **Serverless Mobile IM Remote Approval Cards**
   - Outbound long-connection bridges (**Feishu/Lark WebSocket**, **DingTalk Stream**, **Slack Socket Mode**, **Telegram Long-Polling**, and **WeCom**) deliver interactive approval cards to your phone and trigger local agents on click — zero public IP or tunnel required.
6. **Heterogeneous Cross-Agent Review, Quota Failover & Linked PR Atomic Group Merge**
   - Ensures the reviewer agent differs from the coding agent, enforces max rework loop guards, automatically fails over on subscription rate limits, and provides **One-Click Topological Atomic Merge** across all linked sub-repo PRs (with single-repo merge fallback), followed by SemVer tag publishing and GitHub Actions triggers.
7. **Bilingual BM25 RAG & Self-Evolving Engineering Memory**
   - Built-in Chinese/English BM25 indexing over historical resolved issues and cross-repo API contracts (`OpenAPI`, `Protobuf`, shared `types.ts`), plus automatic distillation of review pushbacks and admin corrections into `.harbor/memory/lessons.jsonl` and Auto-ADRs.

---

## 🚀 Installation

### From Git URL in Orca
1. Open **Orca → Settings → Plugins** (ensure Plugins are turned on).
2. Click **Add plugin → From a Git URL…** and enter:
   ```text
   https://github.com/frank6com/orca-harbor.git
   ```
3. Review and approve the requested host capabilities, then click the **Harbor Anchor** icon in the right sidebar!

### Local Development & Verification
```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev watch . --check
```

---

## 📄 License

[MIT](./LICENSE) © [frank6com](https://github.com/frank6com)
