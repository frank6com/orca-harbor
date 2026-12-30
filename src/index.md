---
layout: home

hero:
  name: "Harbor"
  text: "多仓库异构 AI Agent 可视化研发闭环引擎"
  tagline: "面向 Orca 桌面端 · 100% 开源免费 · 零云服务器依赖 · 复用本机 Codex / CodeBuddy / Antigravity 套餐额度驱动从 Issue 初审、远程卡片拍板、多子仓隔离编码、异构交叉复核到关联 PR 拓扑一键合入的完整工程闭环。"
  image:
    src: /logo.svg
    alt: Harbor Anchor Logo
  actions:
    - theme: brand
      text: 快速上手 →
      link: /guide/getting-started
    - theme: alt
      text: 流程编排指南
      link: /guide/pipeline-designer
    - theme: alt
      text: GitHub 仓库
      link: https://github.com/frank6com/orca-harbor

features:
  - title: 动态可调序编排器 + 二维 DAG 画布
    details: 告别写死流程：任意步骤支持上下调换顺序、任意间隙插入新 Agent 或人工卡点，与二维贝塞尔节点画布、YAML 配置及侧边栏工作台 1:1 实时同步。
  - title: 主仓自动识别 & 随仓分发即用
    details: 打开编排主仓即自动扫描子项目拓扑、Git 远端、已有 SOP 与 Skills 并自动填表引导生成 .harbor/，团队拉取主仓即可复刻同一研发标准。
  - title: 本机软件原生模型实时直拉
    details: 零云端 API 额外账单、零过时模型硬编码——直接从本机已安装的 Codex、CodeBuddy / WorkBuddy、Antigravity、OpenCode 实时探测可用模型与思考深度。
  - title: 闭源项目「公私双轨」防泄密沙箱
    details: 支持从独立公开仓库采集用户 Issues；通过 agent.tool.before 物理锁定只读初审权限，输出对内架构定位方案与对外自动脱敏回帖草稿。
  - title: 无服务端 Git 原子分布式抢单锁
    details: 无需额外部署云服务，基于 Git 底层引用 refs/harbor/locks/* 原子推送与后台自动续租防止多人本地重复认领同一 Issue 烧额度，绝不污染代码分支。
  - title: 无公网长连接手机 IM 远程审批
    details: 原生内置飞书二进制帧 WebSocket、钉钉 Stream、Telegram 长轮询、Slack Socket Mode 与企微通知，手机点卡片即可毫秒级放行本机 Agent 开工。
  - title: 异构交叉复核 & 关联 PR 拓扑一键合入
    details: 强制编码与复核采用不同 Agent 交叉制衡，内置跨单文件冲突守卫（Conflict Guard）与限流备用 Agent 自动接力，按上下游依赖拓扑一键联动合入多仓 PR。
  - title: 中英双语 BM25 RAG & 自进化工程记忆
    details: 零外部向量库依赖，自动检索历史相似 Issue 归因与跨仓契约，并将复核打回与人工批复按内容 Hash 去重沉淀至 .harbor/memory/lessons.jsonl。
---

<div class="hb-home-wrap">
  <section class="hb-arch-card">
    <div class="hb-arch-head">
      <span class="hb-kicker">END-TO-END MULTI-REPO ARCHITECTURE</span>
      <h2 class="hb-arch-title">一条可自由调序编排的本地桌面端 + 云端托管仓研发闭环</h2>
      <p class="hb-arch-sub">所有节点均可在顺序编排器或二维 DAG 画布中自由移动先后次序、增删环节或替换本地执行模型，零 GitHub Actions AI 用量消耗。</p>
    </div>
    <div class="hb-flow-grid">
      <div class="hb-flow-step">
        <span class="hb-flow-idx">01</span>
        <strong>外部 Issue 采集与原子锁</strong>
        <span>定时拉取主仓或独立公网反馈仓，通过 Git CAS 锁防队友重复抢单</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">02</span>
        <strong>历史 RAG 与防坑记忆</strong>
        <span>中英双语 BM25 检索相似病灶、跨子仓接口契约与团队历史防坑规则</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">03</span>
        <strong>只读沙箱双轨初审</strong>
        <span>拦截一切写操作，输出对内私有子仓定位方案与对外脱敏回复草稿</span>
      </div>
      <div class="hb-flow-step accent">
        <span class="hb-flow-idx">04</span>
        <strong>桌面 / 手机 IM 拍板</strong>
        <span>在 Orca 侧边栏或飞书 / 钉钉 / TG 手机互动卡片确认子仓并指派 Agent</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">05</span>
        <strong>多子仓隔离 Worktree 编码</strong>
        <span>自动切出隔离分支同步 .env，挂载主仓 SOP 编码并检测跨单文件冲突</span>
      </div>
      <div class="hb-flow-step">
        <span class="hb-flow-idx">06</span>
        <strong>异构 Agent 交叉复核</strong>
        <span>换另一不同 Agent 审查精简 Diff 与多语言单测，阻塞缺陷限轮次自动打回</span>
      </div>
      <div class="hb-flow-step emerald">
        <span class="hb-flow-idx">07</span>
        <strong>拓扑一键合入与条件发版</strong>
        <span>终审按 dependsOn 顺序联动合入多仓 PR，按需打 Tag、跑 Actions 并沉淀记忆</span>
      </div>
    </div>
  </section>

  <section class="hb-quick-grid">
    <div class="hb-quick-card">
      <span class="hb-kicker">ZERO-BUILD INSTALL</span>
      <h3>30 秒从 Git URL 装入 Orca</h3>
      <p>主分支保持 100% 零外部 npm 运行时依赖，无需本地打包编译，直接在 Orca 插件设置中粘贴仓库地址即可启用：</p>
      <div class="hb-code-box">
        <div class="hb-code-label">Orca → Settings → Plugins → Add plugin → From a Git URL…</div>
        <code>https://github.com/frank6com/orca-harbor.git</code>
      </div>
    </div>
    <div class="hb-quick-card">
      <span class="hb-kicker">WORKFLOW AS CODE</span>
      <h3>随编排主仓分发的 <code>.harbor/</code> 规范</h3>
      <p>流水线拓扑、SOP 与防坑记忆随主仓 Git 共享；个人模型偏好与密钥独立保存在本机系统钥匙串中，协作者拉取主仓即开箱复用：</p>
      <pre class="hb-tree-box"><code>.harbor/
├── workspace.yaml          # 主子仓清单、公网采集源与 dependsOn 拓扑
├── pipeline.harbor.yaml    # 可调序流程编排与二维 DAG 定义
├── roles/ &amp; sops/          # 各角色提示词与编码/复核标准作业规范
└── memory/lessons.jsonl    # 自进化防坑规则库（按内容 Hash 自动去重）</code></pre>
    </div>
  </section>
</div>
