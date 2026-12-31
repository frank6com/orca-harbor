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
      text: Quick Start & Example
      link: /en/guide/getting-started
    - theme: alt
      text: Harbor Flow Designer
      link: /en/guide/pipeline-designer
    - theme: alt
      text: GitHub
      link: https://github.com/frank6com/orca-harbor

features:
  - icon: 🧭
    title: Auto-Discovery & Workflow-as-Code
    details: Scans orchestration roots, sub-repositories, Git remotes, and SOPs to generate a Git-shared .harbor/ blueprint for the whole team.
    link: /en/guide/getting-started
    linkText: Walkthrough Guide
  - icon: 🔀
    title: Parallel List & Graph Views in Harbor Flow
    details: Edit stages in List View with cohesive routing and custom prompts, or wire multi-branch DAGs visually in Graph View — synced 1:1 in real time.
    link: /en/guide/pipeline-designer
    linkText: Harbor Flow Guide
  - icon: 🛡️
    title: Dual-Track Triage & Atomic PR Merge
    details: Fence public issue triage in read-only hooks with editable sanitized replies, enforce cross-agent review, and merge PRs in topological order.
    link: /en/guide/closed-loop-workbench
    linkText: Workbench Manual
  - icon: ⚡
    title: Live Local CLI Model Probing
    details: Zero cloud CI AI charges — probes real available models and thinking effort tiers directly from installed Codex, CodeBuddy, Antigravity, and OpenCode CLIs.
    link: /en/guide/models-and-mobile-im
    linkText: Models & Runtime Prefs
  - icon: 📱
    title: Serverless Mobile IM Approvals
    details: Outbound WebSocket and long-polling bridges for Feishu/Lark, DingTalk Stream, Telegram, Slack, and WeCom let you dispatch local agents from your phone.
    link: /en/guide/models-and-mobile-im#serverless-mobile-im-remote-approvals
    linkText: Mobile Approvals
  - icon: 🔒
    title: Git-CAS Locks, Memory & Marketplace
    details: Prevent duplicate claims via refs/harbor/locks/*, edit sub-repo dependsOn graphs inline, distill BM25 guardrails, and publish to Orca Plugins.
    link: /en/guide/multi-repo-memory-locks
    linkText: Locks & Publishing
---
