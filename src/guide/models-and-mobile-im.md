# 模型、运行策略与手机远程审批

Harbor 采用 **100% 本地桌面端执行架构**：不依赖任何中心云服务器，也不消耗 GitHub Actions 分钟数跑 AI 任务。所有与本机算力、轮询策略及手机远程通知相关的选项，均集中在侧边栏第三个页签 **「配置与编排」** 中。

## 本机软件原生模型实时探测与槽位绑定

Harbor 会自动扫描你电脑上已安装的 AI 编程 CLI 工具，并通过各软件的**原生模型查询接口**实时提取你当前登录账号真实可用的模型列表与思考深度（Thinking Effort），无需盲猜或手填模型 ID：

- **Codex**：实时探测本机 Codex CLI 可用模型及推理深度档位（`low` / `medium` / `high` / `xhigh`）。
- **CodeBuddy / WorkBuddy**：实时解析本机 `codebuddy` CLI 支持的模型清单与用户自定义模型项。
- **Antigravity（反重力）**：探测 `agy` CLI 可用模型，若尚未在终端登录则提供一键 **`终端登录同步专属列表`** 按钮。
- **OpenCode / Claude Code / Gemini CLI / ZCode**：按各软件原生能力展示实时模型下拉列表，或提示直接跟随客户端内部已选模型。

![流水线角色槽位与本机实时模型绑定](/screenshots/06-role-models-presets.png)

> 为 `triage`、`coder`、`reviewer`（以及你在 Harbor Flow 中新建的任何自定义角色槽位）分别指派本机 CLI、模型与思考深度，修改即自动保存在本机。

### 推荐的异构模型搭配原则

1. **编码 (`coder`) 与复核 (`reviewer`) 务必选用不同软件**：如果你把两者选成了同一款工具和模型，面板会自动弹出黄色提醒——使用两套不同架构的模型（例如 `Codex` 写代码 + `CodeBuddy` 或 `Antigravity` 审代码）能有效避免单一模型“自己审不出自己盲区”的问题。
2. **开启套餐限流自动容灾接力（Quota Failover）**：在角色列表底部选择一款备用 Agent。当主力编码 CLI 在长任务中途遇到 `429 Rate Limit` 或订阅配额耗尽时，Harbor 会自动在同一个隔离 Worktree 中拉起备用 Agent 接力收尾。

## 运行策略、抢单锁与隔离工作区设置

无需翻找 Orca 宿主深层设置菜单，直接在「配置与编排」页签的 **「运行策略、抢单锁与隔离工作区设置」** 卡片中即可在线调整以下核心参数（即改即生效）：

| 配置项 | 可选值与默认值 | 实际作用说明 |
| :--- | :--- | :--- |
| **Issue 自动轮询周期** | `关闭定时 (0s)` / `1m` / **`2m (默认)`** / `5m` / `15m` | 控制后台自动拉取目标采集仓 Open Issues 与刷新 PR CI 状态的频率；设为 `0s` 则仅在你点「同步」时拉取。 |
| **复核阻塞自动打回上限** | `1 ~ 5 轮`（**默认 `2 轮`**） | 异构复核发现 `blocker` 缺陷时自动退回编码 Agent 返工的最大次数，修改后会同步写回当前 `.harbor/pipeline.harbor.yaml` 的循环守卫。 |
| **完结 Worktree 自动回收** | `立即清理 (0h)` / `6h` / **`24h (默认)`** / `72h` | Issue 合入完结或关闭后，`.harbor/worktrees/issue-<N>/` 隔离目录保留多久后自动执行 `git worktree remove` 释放磁盘空间。磁盘紧凑可设为 `0h` 合入即清。 |
| **分布式抢单锁租约时长** | `60m` / **`120m (默认)`** / `240m` | 本机认领任务后，后台每 15 分钟自动续租一次；若电脑休眠断网超过该租约时长未续租，队友才可回收该锁接管任务。 |
| **启用无服务端 Git 抢单锁** | **默认开启** | 单人独立开发若不需要多机防撞车，可在此关闭 `refs/harbor/locks/*` 远端锁推送以加快启动速度。 |

卡片上方还提供 **`查看 workspace.yaml ↗`** 与 **`编辑编码 SOP ↗`** 快捷入口，一键在 Orca 编辑器中打开主仓配置文件。

## 无公网长连接手机 IM 远程卡片审批

当你在外出门或不在电脑前时，只要家里的 Mac/PC 开着 Orca，Harbor **不需要任何公网 IP、云服务器或内网穿透（ngrok / frp）**——全部采用**客户端主动出站长连接 / 长轮询**把审批卡推到手机上，手机点一下「批准」就能立刻唤醒电脑上的 Agent 开工：

![无公网手机 IM 远程审批配置与认证状态](/screenshots/07-mobile-im-wizard.png)

> 分平台配置向导与系统钥匙串加密状态徽章；保存后可点击「发送测试审批卡」立即在手机端验证双向连通性。

### 各 IM 平台具体接入步骤

- **飞书 / Lark（推荐，原生 `<10ms` 二进制帧双向互动卡片）**：
  1. 登录 [飞书开放平台](https://open.feishu.cn/) 创建「企业自建应用」，开启「机器人」能力；
  2. 进入 **事件与回调 → 回调配置**，订阅方式选择 **「使用长连接接收回调」**（无需填任何请求网址 URL），添加卡片回传交互事件并发布版本；
  3. 把机器人拉进你的研发通知群，将 `App ID`、`App Secret` 和群 `Chat ID`（`oc_xxx`）填入 Harbor，点击 **「保存飞书配置」** → 点 **「发送测试审批卡」** 即可在手机飞书收到可交互按钮卡片。
- **Telegram（最简零门槛，出站 `getUpdates` 长轮询）**：
  1. 在 Telegram 找 `@BotFather` 发送 `/newbot` 拿到 `Bot Token`；
  2. 给你的新机器人发一条消息，填入你的 `Chat ID` 与 `Bot Token` 保存即可——手机收到的审批消息下方直接带有 `[Approve & Dispatch]` / `[Reject]` 内联按钮。
- **钉钉 DingTalk（群 Webhook + 可选开放平台 Stream 模式）**：
  - 仅填群自定义机器人的 `Webhook URL`（安全设置建议勾选加签或关键词 `Harbor`）即可收到手机图文提醒；若同时填入钉钉开放平台应用的 `Stream Client ID / Secret`，即可双向接收手机卡片点击回调。
- **Slack（Socket Mode 长连接）**：
  - 在 Slack App 后台开启 **Socket Mode** 生成 `xapp-` App-Level Token，配合 `xoxb-` Bot Token 与目标 `Channel ID` 保存即可。
- **企业微信 WeCom（群机器人通知）**：
  - 在企微群添加群机器人复制 `Webhook URL` 填入即可，每当单据到达人工卡点或完成拓扑合入时自动推送 Markdown 摘要。

::: info 凭据安全存储说明
所有 IM 密钥与代码托管平台 Token 均通过 `orca.secrets` 加密存储在操作系统原生钥匙串（macOS Keychain / Windows Credential Locker）中，面板只显示「已配置」状态徽章，**绝不会写入项目 `.harbor/` 或随 Git 泄露**。
:::
