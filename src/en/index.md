---
layout: home

hero:
  name: Harbor
  text: Multi-Repo AI Workflow Engine
  tagline: Serverless Orca desktop plugin orchestrating local CLI agents from Issue Triage and Mobile IM Approvals to Atomic Multi-Repo PR Merge.
  image:
    src: /logo.svg
    alt: Harbor Logo
  actions:
    - theme: brand
      text: Get Started
      link: /en/guide/getting-started
    - theme: alt
      text: Pipeline Designer
      link: /en/guide/pipeline-designer
    - theme: alt
      text: GitHub
      link: https://github.com/frank6com/orca-harbor

features:
  - icon: 🧭
    title: Auto-Discovery & Workflow-as-Code
    details: Automatically scans orchestration roots, sub-repositories, Git remotes, and SOPs to generate a Git-shared .harbor/ blueprint for the whole team.
    link: /en/guide/getting-started
    linkText: Quick Start
  - icon: 🔀
    title: Step Sequencer & 2D DAG Canvas
    details: Zero hardcoded stage order. Move stages up or down, insert agents or human gates anywhere, and sync live across the 2D canvas, YAML, and Workbench.
    link: /en/guide/pipeline-designer
    linkText: Pipeline Designer
  - icon: 🛡️
    title: Dual-Track Triage & Atomic PR Merge
    details: Fence public issue triage in read-only hooks with automatic leak sanitization, enforce cross-agent PR review, and merge multi-repo PRs in topological order.
    link: /en/guide/closed-loop-workbench
    linkText: Workbench Guide
  - icon: ⚡
    title: Live Local CLI Model Probing
    details: Zero cloud CI AI charges — probes real available models and thinking effort tiers directly from installed Codex, CodeBuddy, Antigravity, and OpenCode CLIs.
    link: /en/guide/models-and-mobile-im
    linkText: Model Setup
  - icon: 📱
    title: Serverless Mobile IM Approvals
    details: Outbound WebSocket and long-polling bridges for Feishu/Lark, DingTalk Stream, Telegram, Slack, and WeCom let you dispatch local agents from your phone.
    link: /en/guide/models-and-mobile-im#serverless-mobile-im-remote-approvals
    linkText: Mobile Approvals
  - icon: 🔒
    title: Git-CAS Task Locks & BM25 Memory
    details: Prevent duplicate issue claims via atomic refs/harbor/locks/* plumbing pushes while indexing historical root causes and deduplicated team guardrails.
    link: /en/guide/multi-repo-memory-locks
    linkText: Locks & Memory
---
