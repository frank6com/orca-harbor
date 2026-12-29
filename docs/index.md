---
layout: home

hero:
  name: "Harbor"
  text: "多仓库异构 AI Agent 可视化研发闭环引擎"
  tagline: "面向 Orca 桌面端 · 100% 开源免费 · 零云服务器依赖 · 复用本机 Codex / CodeBuddy / Antigravity 套餐额度驱动「Issue 初审 → 远程卡片拍板 → 多子仓隔离编码 → 异构交叉复核 → 关联 PR 拓扑一键合入 → 自进化记忆」全链路。"
  image:
    src: /logo.svg
    alt: Harbor Anchor Logo
  actions:
    - theme: brand
      text: 快速上手 →
      link: /guide/getting-started
    - theme: alt
      text: 浏览可视化编排器
      link: /guide/pipeline-designer
    - theme: alt
      text: GitHub 仓库
      link: https://github.com/frank6com/orca-harbor

features:
  - title: 动态可调序编排器 + 二维 DAG 画布
    details: 告别写死流程：任意步骤支持上下移动顺序、任意位置插入新 Agent 或人工卡点，与二维贝塞尔节点画布、YAML 配置及侧边栏工作台 1:1 实时同步。
  - title: 主仓自动识别 & 随仓分发即用
    details: 打开编排主仓即自动扫描子项目拓扑、Git 远端、已有 SOP 与 Skills 并自动填表引导生成 .harbor/，团队拉取主仓即可复刻同一研发标准。
  - title: 本机软件原生模型实时直拉
    details: 零云端 API 额外账单、零过时模型硬编码——直接从本机已安装的 Codex、CodeBuddy / WorkBuddy、Antigravity、OpenCode 实时探测可用模型与思考深度。
  - title: 闭源项目「公私双轨」防泄密沙箱
    details: 支持从独立公开仓库采集用户 Issues；通过 agent.tool.before 物理锁定只读初审权限，输出对内架构定位方案与对外自动脱敏回帖草稿。
  - title: 无服务端 Git 原子分布式抢单锁
    details: 无需额外部署云服务，基于 Git 底层引用 refs/harbor/locks/* 原子推送与租约心跳防止多人本地重复认领同一 Issue 烧额度，绝不污染代码分支。
  - title: 无公网长连接手机 IM 远程审批
    details: 原生内置飞书 WebSocket、钉钉 Stream、Telegram 长轮询、Slack Socket Mode 与企微通知，不在线也能在手机点卡片一键放行本机 Agent 开工。
  - title: 异构交叉复核 & 关联 PR 拓扑一键合入
    details: 强制编码与复核采用不同 Agent 交叉制衡，内置最大重修轮次与套餐限流备用 Agent 自动接力；支持按 dependsOn 拓扑顺序一键联动合入跨仓 PR（含单仓独立合入兜底）。
  - title: 中英双语 BM25 RAG & 自进化工程记忆
    details: 零外部向量库依赖，自动检索历史相似 Issue 归因与跨仓契约，并将复核打回与人工批复提炼沉淀至 .harbor/memory/lessons.jsonl，越用越懂项目。
---

## 核心界面全景速览

### 1. 全屏顺序流程编排器（任意步骤可调序、可插删）

<div class="hb-shot-wide">

![Harbor 全屏顺序流程编排器](/screenshots/08-pipeline-sequencer.png)

<div class="hb-shot-caption">除起点外每一步均可自由 ↑ 上移 / ↓ 下移、在任意两步之间一键插入新环节，并直接展开配置角色槽位与 SOP 规范。</div>
</div>

### 2. 全屏二维可视化 DAG 节点连线画布

<div class="hb-shot-wide">

![Harbor 二维可视化 DAG 连线画布](/screenshots/09-pipeline-dag-canvas.png)

<div class="hb-shot-caption">与顺序编排器及 .harbor/pipeline.harbor.yaml 三向无冲突实时同步的二维连线画布，右侧提供结构化节点策略检查器。</div>
</div>

### 3. 闭环工作台：防泄密初审审批 & 跨仓关联 PR 拓扑一键联动合入

<div class="hb-shot-pair">
<div class="hb-shot-panel">

![闭环工作台初审审批卡点](/screenshots/02-workbench-triage-gate.png)

<div class="hb-shot-caption">只读防泄密初审输出「对内子仓定位 + 对外脱敏回帖」双轨报告，管理员勾选涉及子仓并派发编码 Agent。</div>
</div>
<div class="hb-shot-panel">

![关联 PR 事务组一键联动合入](/screenshots/03-atomic-pr-group-merge.png)

<div class="hb-shot-caption">异构 Agent 独立复核通过后，按上下游依赖拓扑一键联动合入多仓 PR，并按需发布 SemVer Tag 与触发 Actions。</div>
</div>
</div>
