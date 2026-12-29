# Live CLI Model Probing & Serverless Mobile IM Approvals

Harbor runs **100% locally inside your Orca desktop app** — zero central relay server and zero cloud CI AI charges — orchestrating the AI coding tools and subscriptions already installed on your machine.

---

## 1. Native Per-Software Live Model Probing

In the **Setup** tab, Harbor detects installed local AI coding CLIs and queries each tool's **native model discovery interface** in real time so you never have to guess or manually type obscure model IDs:

- **Codex**: Probes real available Codex models and reasoning effort levels (`low` / `medium` / `high` / `xhigh`).
- **CodeBuddy / WorkBuddy**: Extracts supported CLI models and local user-configured models directly from `codebuddy`.
- **Antigravity**: Lists `agy` CLI models with a 1-click terminal sign-in shortcut when needed.
- **OpenCode / Claude Code / Gemini CLI / ZCode**: Displays live discovered models or indicates client-managed model selection cleanly.

Each pipeline role slot (`triage`, `coder`, `reviewer`, plus any custom slots defined on your canvas) binds independently to your preferred local CLI, model, and thinking depth, complete with a **Quota Rate-Limit Failover Agent**. Role mappings save locally per developer machine without polluting Git.

<div class="hb-shot-panel">

![Pipeline Role Slots & Live Probed CLI Models](/screenshots/06-role-models-presets.png)

<div class="hb-shot-caption">Bind each pipeline role slot to real models probed live from installed local CLIs, plus configure automatic Quota Failover.</div>
</div>

---

## 2. Serverless Mobile IM Remote Approval Cards

Away from your desk? Harbor requires **zero public IP, zero cloud webhook server, and zero tunnel (no ngrok/frp)**. Using outbound long-connection and long-polling protocols, Harbor pushes interactive triage and merge approval cards straight to your phone so a single tap dispatches your local desktop agents:

| Platform | Serverless Transport | Remote Capability |
| :--- | :--- | :--- |
| **Feishu / Lark** | **WebSocket Long-Connection** | Interactive mobile approval cards with 1-tap *Approve & Dispatch*, *Override Agent*, or *Reject* callbacks. |
| **DingTalk** | Webhook + **Stream Mode** | Instant mobile Markdown/ActionCard notifications, plus two-way button callbacks when Stream credentials are provided. |
| **Telegram** | Outbound `getUpdates` **Long-Polling** | Zero webhook setup — tap inline `[Approve]` / `[Reject]` buttons on your phone to unblock local runs immediately. |
| **Slack** | **Socket Mode** (`xapp-` + `xoxb-`) | Receives Block Kit interactive button actions over Slack's outbound WebSocket connection. |
| **WeCom** | Group Robot Webhook | Delivers structured gate notifications and merge summaries to enterprise chat groups. |

::: info Encrypted in OS Keyring
All IM credentials and issue tracker tokens (GitHub PAT, GitLab, Gitea, Jira, ZenTao) are stored exclusively inside your operating system's encrypted keyring via `orca.secrets`. If you are already signed in to `gh` (GitHub CLI), Harbor detects and reuses your local session automatically.
:::

<div class="hb-shot-panel">

![Serverless Mobile IM Remote Approval Wizard](/screenshots/07-mobile-im-wizard.png)

<div class="hb-shot-caption">Dedicated per-platform setup wizard for Feishu, DingTalk, Telegram, Slack, and WeCom with OS-keyring encryption and automatic gh CLI auth detection.</div>
</div>
