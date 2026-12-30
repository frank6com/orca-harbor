---
layout: home

hero:
  name: Harbor
  text: 多仓库 AI 研发闭环引擎
  tagline: 面向 Orca 桌面端的零云服务器插件，复用本机 CLI 套餐额度驱动从 Issue 初审、手机审批到多仓 PR 联动合入的完整闭环。
  image:
    src: /logo.svg
    alt: Harbor Logo
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/getting-started
    - theme: alt
      text: 流程编排
      link: /guide/pipeline-designer
    - theme: alt
      text: GitHub
      link: https://github.com/frank6com/orca-harbor

features:
  - icon: 🧭
    title: 主仓自动识别与随仓分发
    details: 打开编排主仓即自动探测子项目拓扑、Git 远端与既有 SOP，一键生成 .harbor/ 共享规范，协作者拉取主仓即可开箱复用。
    link: /guide/getting-started
    linkText: 查看快速上手
  - icon: 🔀
    title: 可调序编排器与二维 DAG 画布
    details: 告别写死流程，任意步骤支持上下调序、随处插删节点，与二维连线画布、YAML 配置及侧边栏工作台实时同步。
    link: /guide/pipeline-designer
    linkText: 查看流程编排
  - icon: 🛡️
    title: 公私双轨初审与关联 PR 拓扑合入
    details: 支持从独立公开仓收集 Issues 并物理拦截初审写操作；强制异构 Agent 交叉复核，按 dependsOn 拓扑顺序一键联动合入多仓 PR。
    link: /guide/closed-loop-workbench
    linkText: 查看闭环工作台
  - icon: ⚡
    title: 本机软件模型实时直拉
    details: 零云端 CI 额外账单、零硬编码模型猜测——直接从本机已安装的 Codex、CodeBuddy、Antigravity 等实时探测可用模型与思考深度。
    link: /guide/models-and-mobile-im
    linkText: 查看模型配置
  - icon: 📱
    title: 无公网长连接手机 IM 审批
    details: 内置飞书二进制帧长连接、钉钉 Stream、Telegram 长轮询与 Slack Socket Mode，无需公网 IP 即可在手机卡片远程拍板开工。
    link: /guide/models-and-mobile-im#无公网手机-im-远程审批
    linkText: 查看远程审批
  - icon: 🔒
    title: Git 原子抢单锁与自进化记忆
    details: 基于 refs/harbor/locks/* 防止多人本地重复认领同一 Issue，内置中英双语 BM25 历史检索并将复核打回经验沉淀为团队防坑记忆。
    link: /guide/multi-repo-memory-locks
    linkText: 查看多仓与记忆
---
