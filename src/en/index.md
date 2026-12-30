---
layout: home

hero:
  name: "Harbor"
  text: "Serverless Multi-Repo Visual AI Workflow Engine"
  tagline: "Built for Orca Desktop · 100% Free & Open Source · Zero Cloud Server · Orchestrate your local Codex, CodeBuddy & Antigravity subscriptions across Issue Triage, Mobile IM Approvals, Isolated Worktree Coding, Cross-Agent PR Review, and Topological Atomic Group Merge."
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
    details: Prevents teammates from double-claiming the same issue using atomic Git plumbing pushes to refs/harbor/locks/* with background lease heartbeats — zero cloud server and zero branch noise.
  - title: Serverless Mobile IM Approval Cards
    details: Outbound WebSocket & long-polling bridges for Feishu/Lark (native binary pbbp2.Frame), DingTalk Stream, Telegram, Slack Socket Mode, and WeCom let you dispatch local agents from your phone.
  - title: Cross-Agent Review & Topological Group Merge
    details: Enforces distinct Coding vs. Review agents with Parallel Worktree Conflict Guard and rate-limit failover, then merges linked multi-repo PRs atomically in upstream-first dependsOn order.
  - title: Bilingual BM25 RAG & Self-Evolving Memory
    details: Indexes historical resolved issues and cross-repo contracts locally, deduplicating review pushbacks and maintainer rules by content hash into .harbor/memory/lessons.jsonl.
---

<div class="hb-home-wrap">
  <section class="hb-arch-card">
    <div class="hb-arch-head">
      <span class="hb-kicker">END-TO-END MULTI-REPO ARCHITECTURE</span>
      <h2 class="hb-arch-title">A Fully Customizable Local-First Multi-Repo Delivery Loop</h2>
      <p class="hb-arch-sub">Every stage below can be reordered, inserted, removed, or rebound to different local CLI models in the visual Pipeline Designer — consuming zero GitHub Actions AI minutes.</p>
    </div>
    <div class="hb-flow-grid">
      <div class="hb-flow-step">
        <span class="hb-flow-idx">01</span>
        <strong>Issue Poll &amp; Git-CAS Lock</strong>
        <span>Polls root or public feedback issues and claims atomic refs/harbor/locks/*</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">02</span>
        <strong>BM25 RAG &amp; Guardrail Recall</strong>
        <span>Injects historical root causes, cross-repo API contracts &amp; project lessons</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">03</span>
        <strong>Read-Only Dual-Track Triage</strong>
        <span>Fences file writes while producing private repo targets &amp; sanitized replies</span>
      </div>
      <div class="hb-flow-step accent">
        <span class="hb-flow-idx">04</span>
        <strong>Desktop / Mobile IM Gate</strong>
        <span>Approve sub-repos and assign a local coding agent in Orca or on your phone</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">05</span>
        <strong>Isolated Worktree Coding</strong>
        <span>Provisions per-repo branches &amp; .env files with live cross-run Conflict Guard</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">06</span>
        <strong>Heterogeneous Cross-Review</strong>
        <span>Audits pruned diffs &amp; polyglot test suites with a distinct reviewer agent</span>
      </div>
      <div class="hb-flow-step emerald">
        <span class="hb-flow-idx">07</span>
        <strong>Topological Merge &amp; Release</strong>
        <span>Merges linked PRs in dependsOn order, tags SemVer releases &amp; distills memory</span>
      </div>
    </div>
  </section>

  <section class="hb-quick-grid">
    <div class="hb-quick-card">
      <span class="hb-kicker">ZERO-BUILD INSTALL</span>
      <h3>Install in 30 Seconds from Git URL</h3>
      <p>The <code>main</code> branch maintains zero external npm runtime dependencies — paste the repository URL directly inside Orca with no build step required:</p>
      <div class="hb-code-box">
        <div class="hb-code-label">Orca → Settings → Plugins → Add plugin → From a Git URL…</div>
        <code>https://github.com/frank6com/orca-harbor.git</code>
      </div>
    </div>
    <div class="hb-quick-card">
      <span class="hb-kicker">WORKFLOW AS CODE</span>
      <h3>Shared <code>.harbor/</code> Multi-Repo Blueprint</h3>
      <p>Pipelines, SOPs, and evolving memory travel with your root orchestration repo in Git, while personal CLI model mappings and secrets stay encrypted in each developer's OS keyring:</p>
      <pre class="hb-tree-box"><code>.harbor/
├── workspace.yaml          # Sub-repo inventory, tracker &amp; dependsOn graph
├── pipeline.harbor.yaml    # Reorderable sequencer &amp; 2D visual DAG spec
├── roles/ &amp; sops/          # Role prompts &amp; attached engineering SOPs
└── memory/lessons.jsonl    # Content-hash deduped self-evolving guardrails</code></pre>
    </div>
  </section>
</div>
