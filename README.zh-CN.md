# ⚓ Harbor (`frank6com.harbor`)

[English](./README.md) | 简体中文

**Harbor** 是一款面向 [Orca](https://orca.dev) 桌面端的 **100% 纯开源免费、无中心云服务器依赖** 的**多仓库（Multi-Repo）可视化异构 Agent 研发流编排插件**。

专为「一个编排主仓统管多个云端/SDK/客户端子项目仓库」的复杂工程场景打造，告别传统碎片化聊天开发，将你的本地订阅额度（**Codex、Codebuddy/Workbuddy、Antigravity 反重力、Claude Code、Gemini CLI** 等）组织为一套高自由度的工业级研发闭环：

**外部 Issue 定时采集 → 本地只读防泄密初审 → 桌面/手机 IM 远程卡片审批 → 多子仓隔离 Worktree 编码 → 异构独立 Agent 交叉复核 → 关联 PR 事务组拓扑一键联动合入 → 条件触发 Tag 发布与 Action → 自进化工程记忆沉淀**。

---

## ✨ 核心特性

1. **动态可调序流程编排器 + 二维可视化连线画布（`CustomEditor`）**
   - 在 Orca 中打开 `.harbor/pipeline.harbor.yaml` 默认进入**顺序流程编排器**：除起点外每一步均可自由 `↑ 上移` / `↓ 下移` 调换执行顺序、任意两步之间一键 `+ 插入新环节`（分析/编码/补测/复核/人工卡点）或移除桥接，并可随时切至全汉化二维节点连线画布；所有修改与右侧「闭环工作台」步骤条及执行引擎 1:1 实时联动，无任何写死顺序。
2. **主仓自动探测引导初始化 & 本机软件原生模型实时直拉**
   - 打开编排主仓即自动识别子仓拓扑（`workspace.manifest.yaml`、`.gitmodules`、嵌套 Git 子仓、`sops/*.md`、`skills/`）自动填表引导生成 `.harbor/`；同时直接调用本机已安装软件（`Codex`、`CodeBuddy / WorkBuddy`、`Antigravity`、`OpenCode` 等）原生接口实时提取可用模型清单，零旧模型硬编码。
3. **闭源项目「公网收集仓 ↔ 私有子代码仓」双轨防泄密隔离**
   - 零 GitHub Actions 用量消耗：本地定时拉取独立公网收集仓的 Issues，通过 `agent.tool.before` 钩子物理锁定初审会话只读权限，并输出**双轨初审报告**（对内展示私有子仓与源码定位方案，对外脱敏自动剔除本地路径、私有仓名与密钥）。
4. **无服务端 Git 原子分布式抢单锁（`refs/harbor/locks/*`）**
   - 无需部署任何云服务即可防止多人本地同时认领同一条 Issue 重复烧额度：利用私有编排主仓的 Git 底层引用原子推送（`mktree` + `commit-tree` + 非强制 `git push` / `--force-with-lease` 心跳租约），毫秒级互斥且完全不污染代码分支与提交历史。
5. **无公网长连接手机 IM 远程卡片审批**
   - 原生支持 **飞书 WebSocket 长连接**、**钉钉 Stream 模式**、**Slack Socket Mode**、**Telegram Long-Polling** 与 **企业微信通知**——零云服务器、零内网穿透即可向手机推送交互审批卡片，手机点击「批准并指派给 Codex/Codebuddy」直接远程唤醒本机开工。
6. **异构 Agent 交叉复核、套餐限流容灾 & 关联 PR 一键联动合入**
   - 强制编码与复核采用不同 Agent 交叉制衡，内置最大自动打回轮次防死循环与套餐限流（Rate Limit）备用 Agent 自动接力；支持按子仓 `dependsOn` 依赖拓扑预检 CI 并**一键联动合入全部关联 PR**（同时保留**单仓独立终审合入**兜底），合入后按终审策略自动打 SemVer Tag、触发 GitHub Actions 并向公网 Issue 脱敏回帖关单。
7. **中英双语 BM25 轻量 RAG & 自进化工程记忆库**
   - 零外部向量库依赖，支持中英文双语分词的本地 BM25 历史相似 Issue/PR 归因检索与跨子仓接口契约快照（`OpenAPI` / `Protobuf` / 共享 `types.ts`）；每次复核打回或人工批复自动提炼防坑规则沉淀至 `.harbor/memory/lessons.jsonl` 与 `Auto-ADR`，项目越迭代越聪明。
8. **全景统计侧边栏与原生多语言（i18n）**
   - 实时展示研发漏斗、主仓与各子仓分支/最新 Tag/活跃 Worktree/脏文件/CI 状态矩阵、各 Agent 一次复核通过率统计，支持一键在 **Orca 内置同屏浏览器 Tab** 直达各仓 GitHub Issues / PRs / Actions / Tags 页面；界面原生支持简体中文与英文自动切换。

---

## 🚀 安装与开发校验

### 在 Orca 中直接从 Git 仓库安装
1. 打开 **Orca → Settings → Plugins**（确保已开启插件系统）。
2. 点击 **Add plugin → From a Git URL…**，填入：
   ```text
   https://github.com/frank6com/orca-harbor.git
   ```
3. 审阅并批准插件权限后，点击右侧边栏的 **Harbor 船锚图标** 即可开始使用！

### 本地开发、测试与检查
```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev watch . --check
```

---

## 📄 开源协议

[MIT](./LICENSE) © [frank6com](https://github.com/frank6com)
