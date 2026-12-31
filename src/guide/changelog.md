# 更新日志

Harbor 当前处于 **`0.x` 快速迭代打磨阶段**，从 `v0.1.0` 基础协议底座持续演进至 `v0.11.0`。

## v0.11.0 <Badge type="tip" text="当前版本" />

**Harbor Flow 平行双视图重构、内聚分流/提示词体验、运行策略面板与实战手册升级**

- **Harbor Flow 平行视图切换与成组防错位编排（`editor/main.ts`）**：移除容易被误解为先后步骤的 `1. / 2.` 编号，改为带矢量图标的平行 **`列表视图 · 步骤编排`** 与 **`画布视图 · 分支连线`**；在列表视图中将底层 `condition_router` 内聚进「只读初审」与「异构复核」卡片内部（可直接开关 `needs_info` / `invalid` 自动分流及 `blocker` 最大打回轮次，上下移动步骤时自动成组迁移，杜绝路由错位）。
- **单步补充提示词、Role/SOP 预览跳转与角色槽位收口**：在每个 Agent 步骤内新增补充专属提示词输入框（`customPrompt`）、Role 文件内容摘要预览与一键 **`打开文件编辑 ↗`**（`harbor.openWorkspaceFile`），并将单机固定 CLI 硬编码收折进高级覆盖项，统一团队角色槽位心智。
- **侧边栏运行策略设置卡、子仓拓扑在线编辑与可编辑脱敏草稿（`src/panel/main.ts`）**：在「配置与编排」页新增轮询周期、打回上限、Worktree 自动回收时长与抢单锁租约在线设置卡（`harbor.updateEnginePrefs`）；在「子仓与记忆」页支持在线勾选编辑各子仓 `dependsOn` 合入依赖拓扑与默认发版工作流（`harbor.updateSubRepoConfig`）；在初审审批卡点支持直接修改对外脱敏回帖草稿并透明展示 `CLI 实测推理 / 本地拓扑快审` 执行来源徽章。
- **官方插件市场就绪与全站实战手册重写**：在 `orca-plugin.json` 补齐官方收录要求的 `"publisher": "frank6com"` 字段，并将全站文档重写为基于 `AcmeCloudSuite` 范例的分步操作与上架手册。

## v0.10.0

**防丢焦交互重绘、面板内跨仓 Diff 预览与升级测试集**

- **输入态零丢焦 DOM 控制器（`dom-focus.ts`）**：当用户在表单或审批意见框打字（含中文输入法 IME 组词阶段）时，自动暂缓后台轮询推送的重绘，并在操作后精准还原焦点与光标选区（`selectionStart` / `selectionEnd`）。
- **面板内联跨子仓代码 Diff 预览抽屉（`diff-drawer.ts`）**：借鉴 `vibe-kanban`，终审合入前无需跳出 IDE 即可在任务卡内直接展开检视各子仓变更文件清单与精简统一 Diff 代码块。
- **跨单并行文件冲突预警（Conflict Guard UI）与记忆命中徽章（`×N`）**：当两个并行任务触碰同一子仓的同一文件时自动置顶高亮提醒合入顺序，并在工程记忆卡片展示同类防坑规则累计命中合并次数。

## v0.9.0

**零依赖飞书二进制帧协议栈、断线自愈与多行 YAML**

- **原生飞书 `pbbp2.Frame` 二进制 Protobuf 编解码器（`feishu-frame.ts`）**：对标 `larksuite/node-sdk`，在不引入任何外部 npm 依赖的前提下原生解析飞书 WebSocket `ArrayBuffer` 二进制帧，支持 `ping/pong` 与 `<10ms` 二进制 ACK 回包（附带手机卡片操作成功 Toast 反馈，满足飞书 3 秒回调窗口）。
- **带抖动的指数退避自动重连（`1s → 30s`）**：飞书 WebSocket、钉钉 Stream 与 Slack Socket Mode 在电脑休眠唤醒或网络闪断后均支持自动重连自愈。
- **YAML 多行块文本（`|` / `>`）支持**：`yaml-lite.ts` 原生支持手写多行字面量（`|` / `|-`）与折叠（`>` / `>-`）Prompt 配置。

## v0.8.0

**按工作区分桶隔离、Worktree 生命周期守卫与 `beads` 记忆去重**

- **多项目运行态分桶隔离（`harbor.runtime.v2`）**：按编排主仓 `rootPath` 独立分桶隔离待办池、在途任务与审批卡点（保留全局角色模型偏好并无损迁移 `v1` 数据），多项目切换零串单。
- **Worktree 全生命周期与跨单冲突守卫（`worktree-manager.ts`）**：借鉴 `openorchestrator`，切出子仓隔离 Worktree 时自动复制未入库的 `.env` / `.env.local` 环境文件；支持可配置的完结保留时长自动回收（`worktreeRetentionHours`，默认 24 小时，设为 `0` 则合入/关单立即清理）；实时检测多单并行修改同一文件的交集冲突。
- **Git-CAS 锁后台心跳续租与 `beads` 风格抗冲突记忆**：每 15 分钟自动执行 `--force-with-lease` 为活跃任务锁续租；`.harbor/memory/lessons.jsonl` 升级为内容 Hash ID + 文件尾部追加 + 双语近似规则自动合并计数（`hitCount` 加权 BM25 召回）。
- **Worktree 路径沙箱与子 Shell 拆解护栏**：拦截向隔离 Worktree 目录以外的主分支写入文件，并递归拆解 `bash -c "..."` 组合命令防止绕过主干保护。

## v0.7.0

**真实 CLI 初审/异构复核引擎与全平台 REST PR 闭环**

- **后台 Headless 只读 CLI 推理与 Token 感知 Diff 压缩（`cli-runner.ts`）**：借鉴 `Codium-ai/pr-agent`，驱动本机 CLI 在只读模式下产出结构化 JSON 初审与异构 PR 复核报告，自动剔除 `pnpm-lock.yaml` / `Cargo.lock` / `*.min.js` 等噪音 Diff，并识别 `pnpm` / `bun` / `yarn` / `npm` / `cargo test` / `go test` / `pytest` 多语言测试套件。
- **全平台 REST API 建 PR 与未提交改动自动兜底（`adapters.ts`）**：推送前自动检测并提交遗留未 Commit 变更；支持无 `gh` CLI 环境下的 GitHub PAT、GitLab 与 Gitea 纯 REST API 创建/查询 PR、打标签与关单；单仓独立合入集齐全部子仓后同样自动流转至发版打 Tag 与收尾节点。

## v0.1.0 ~ v0.6.0

**核心底座里程碑**

- **`v0.6.0`**：主仓自动探测引导初始化向导、动态镜像流水线的闭环工作台、本机角色模型选择器与分平台 IM 配置向导。
- **`v0.5.0`**：支持任意步骤上下调序、任意间隙插删节点的顺序流程编排器、二维可视化 DAG 连线画布与三向无冲突 YAML 同步。
- **`v0.4.0`**：各本地 CLI 软件原生实时模型提取器、无公网手机 IM 审批桥接与动态 DAG 执行引擎。
- **`v0.3.0`**：多平台 Issue/PR 适配器、公私双轨防泄密脱敏器、中英双语 BM25 历史 RAG 与 `agent.tool.before` 安全护栏。
- **`v0.2.0`**：多仓拓扑自动扫描发现、`.harbor/` 规范生成与无服务端 `refs/harbor/locks/*` Git 底层原子抢单锁。
- **`v0.1.0`**：Orca Plugin v2 零依赖清单、类型化 RPC 协议与多语言词典底座。
