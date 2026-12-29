---
layout: home

hero:
  name: "Harbor"
  text: "Serverless Multi-Repo Visual AI Workflow Engine"
  tagline: "Built for Orca Desktop · 100% Free & Open Source · Zero Cloud Server · Orchestrate your local Codex, CodeBuddy & Antigravity subscriptions across multi-repo Issue Triage → Mobile IM Approval → Isolated Worktree Coding → Cross-Agent PR Review → Topological Atomic Group Merge → Self-Evolving Memory."
  image:
    src: /logo.svg
    alt: Harbor Anchor Logo
  actions:
    - theme: brand
      text: Get Started →
      link: /en/guide/getting-started
    - theme: alt
      text: Pipeline Designer
      link: /en/guide/pipeline-designer
    - theme: alt
      text: GitHub Repository
      link: https://github.com/frank6com/orca-harbor

features:
  - title: Reorderable Step Sequencer & 2D DAG Canvas
    details: Zero hardcoded stage order. Move any stage up or down, insert new AI agents or human gates anywhere, and sync 1:1 in real time with the 2D Bezier DAG canvas, YAML, and Workbench.
  - title: Auto-Discovery & Workflow-as-Code (.harbor/)
    details: Open an orchestration root folder to auto-detect sub-repositories, Git remotes, SOPs, and skills for 1-click guided setup. Teammates pull the root repo and inherit the exact workflow.
  - title: Live Local Software Model Probing
    details: Zero cloud API bills and zero outdated hardcoded model guesses — probes real installed models and thinking effort tiers directly from Codex, CodeBuddy, Antigravity, and OpenCode.
  - title: Dual-Track Public/Private Leak Guard
    details: Poll issues from a dedicated public feedback repo while fencing triage agents in read-only hooks, generating private sub-repo architectural plans alongside sanitized public replies.
  - title: Serverless Git-CAS Distributed Task Locks
    details: Prevents teammates from double-claiming the same issue using atomic Git plumbing pushes to refs/harbor/locks/* with lease heartbeats — zero cloud server and zero branch pollution.
  - title: Serverless Mobile IM Approval Cards
    details: Outbound WebSocket & long-polling bridges for Feishu/Lark, DingTalk Stream, Telegram, Slack Socket Mode, and WeCom let you approve plans and dispatch local agents from your phone.
  - title: Cross-Agent Review & Topological Group Merge
    details: Enforces distinct Coding vs. Review agents with max rework guards and rate-limit failover, then merges linked multi-repo PRs atomically in upstream-first dependsOn order.
  - title: Bilingual BM25 RAG & Self-Evolving Memory
    details: Indexes historical resolved issues and cross-repo contracts locally, distilling review pushbacks and maintainer guidance into .harbor/memory/lessons.jsonl over time.
---

## Functional UI Tour

### 1. Dynamic Reorderable Pipeline Sequencer

<div class="hb-shot-wide">

![Harbor Reorderable Pipeline Sequencer](/screenshots/08-pipeline-sequencer.png)

<div class="hb-shot-caption">Freely reorder steps (Move Up / Move Down), insert new stages between any two steps, and configure role slots & SOP checklists inline.</div>
</div>

### 2. Full-Screen 2D Visual DAG Canvas

<div class="hb-shot-wide">

![Harbor 2D Visual DAG Canvas](/screenshots/09-pipeline-dag-canvas.png)

<div class="hb-shot-caption">Live 3-way conflict-free synchronization between the Step Sequencer, 2D Bezier DAG Canvas, and .harbor/pipeline.harbor.yaml.</div>
</div>

### 3. Closed-Loop Workbench: Dual-Track Triage Gate & Topological PR Group Merge

<div class="hb-shot-pair">
<div class="hb-shot-panel">

![Workbench Triage Human Gate](/screenshots/02-workbench-triage-gate.png)

<div class="hb-shot-caption">Read-only triage emits internal private sub-repo targets alongside a sanitized public reply draft for maintainer approval.</div>
</div>
<div class="hb-shot-panel">

![Topological Linked PR Group Atomic Merge](/screenshots/03-atomic-pr-group-merge.png)

<div class="hb-shot-caption">After heterogeneous Cross-Agent PR Review passes, merge all linked sub-repo PRs in topological dependency order with conditional SemVer tags and GitHub Actions.</div>
</div>
</div>
