# 本机模型与手机审批

Harbor 采用 **100% 本地桌面端执行架构**：不架设中心中转服务器，也不消耗云端 CI 分钟数执行 AI 任务，而是直接调度本机已安装并登录的 AI 编程工具套餐额度。

## 本机软件模型实时探测

在侧边栏切换到 **「配置与编排」** 页签，Harbor 会自动扫描电脑上已安装的 AI 编程 CLI，并通过各软件的**原生模型查询接口**实时拉取当前账号真实可用的模型清单与思考深度（Thinking Effort）：

- **Codex**：实时读取本机 Codex CLI 可用模型与推理档位（`low` / `medium` / `high` / `xhigh`）。
- **CodeBuddy / WorkBuddy**：实时解析本机 `codebuddy` CLI 支持的模型清单与本地已配置的模型项。
- **Antigravity（反重力）**：探测 `agy` CLI 官方模型系列，未登录 CLI 时提供一键终端登录入口。
- **OpenCode / Claude Code / Gemini CLI / ZCode**：按软件原生能力展示实时探测模型下拉框，或提示跟随客户端内置模型设置。

你可以为流水线中的每一个**角色槽位**（如只读初审 `triage`、主力编码 `coder`、异构复核 `reviewer` 及自定义槽位）独立绑定本地软件、模型与思考深度，并配置 **套餐限流自动容灾接力（Quota Failover Agent）**。所有角色映射仅保存在本机，不写入主仓 Git。

![流水线角色槽位与本机实时模型绑定](/screenshots/06-role-models-presets.png)

> 每个角色槽位均从本机已安装 CLI 实时读取可用模型列表与思考深度，并支持配置套餐限流自动容灾接力 Agent。

## 无公网手机 IM 远程审批

当管理员不在电脑前时，Harbor **无需公网 IP、云服务器或内网穿透（ngrok / frp）**，全部通过**客户端主动出站长连接 / 长轮询协议**将初审方案卡与终审合入卡实时推送至手机，点击按钮即可远程唤醒电脑上的 Agent 开工：

| IM 平台 | 连接模式（零公网回调） | 远程交互能力 |
| :--- | :--- | :--- |
| **飞书 / Lark** | 企业自建应用 **WebSocket 长连接** | 手机推送交互式审批卡片，点击「批准开工 / 切换编码 Agent / 驳回关单」毫秒级二进制帧回包确认。 |
| **钉钉 DingTalk** | 群机器人 Webhook + **Stream 模式** | 填 Webhook 即可接收图文通知；配置 Stream Client ID / Secret 即可双向接收互动卡片按钮回调。 |
| **Telegram** | Bot API `getUpdates` **出站长轮询** | 零回调配置，手机点击消息下方的 Inline Keyboard `[Approve]` / `[Reject]` 按钮直接放行本机任务。 |
| **Slack** | **Socket Mode** (`xapp-` + `xoxb-`) | 通过 Slack 官方 WebSocket 接收 Block Kit 审批卡片按钮点击事件。 |
| **企业微信 WeCom** | 群机器人 Webhook | 流水线到达人工卡点或合入发版时自动推送结构化 Markdown 摘要提醒。 |

::: info 系统钥匙串加密保护
所有 IM 凭据与代码托管平台令牌（GitHub PAT / GitLab / Gitea / Jira / 禅道 Token）均通过 Orca 的 `orca.secrets` 接口加密存储在操作系统原生钥匙串中，界面仅显示已配置状态徽章。若本机已登录 `gh` CLI，Harbor 会自动检测并直接复用登录态。
:::

![无公网手机 IM 远程审批配置与认证状态](/screenshots/07-mobile-im-wizard.png)

> 分平台向导表单（飞书 / 钉钉 / Telegram / Slack / 企微），密钥加密存入系统钥匙串，并自动识别本机 GitHub CLI (`gh`) 登录态。
