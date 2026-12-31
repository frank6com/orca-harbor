# Local Models, Runtime Prefs & Mobile IM

Harbor runs **100% locally inside your Orca desktop app** — zero central relay server and zero GitHub Actions AI charges. All local model mappings, runtime lifecycle policies, and mobile IM bridges live in the **Setup** tab.

## Live Local CLI Model Probing & Role Slots

Harbor scans installed AI coding CLIs on your machine and queries each tool's native model discovery interface in real time:

- **Codex**: Probes real available Codex models and reasoning effort tiers (`low` / `medium` / `high` / `xhigh`).
- **CodeBuddy / WorkBuddy**: Extracts supported CLI models and local user-configured models from `codebuddy`.
- **Antigravity**: Lists `agy` CLI models with a 1-click **`CLI Login`** terminal shortcut when needed.
- **OpenCode / Claude Code / Gemini CLI / ZCode**: Displays live discovered models or follows client-selected defaults cleanly.

![Pipeline Role Slots & Live Probed CLI Models](/screenshots/06-role-models-presets.png)

> Bind `triage`, `coder`, `reviewer`, and any custom Harbor Flow slots independently to local CLIs, models, and thinking depth, plus configure a Quota Failover Agent.

## Polling, Locks & Worktree Lifecycle Settings

Adjust core runtime behavior directly inside the **Polling, Locks & Worktree Lifecycle** card without hunting through host settings:

| Setting | Options & Default | Effect |
| :--- | :--- | :--- |
| **Issue Poll Interval** | `Manual (0s)` / `1m` / **`2m (Default)`** / `5m` / `15m` | Controls background open-issue polling and PR CI refresh cadence. |
| **Max Auto Repair Loops** | `1 ~ 5 rounds` (**Default `2`**) | Caps automated `blocker` rework loops and syncs directly to `.harbor/pipeline.harbor.yaml`. |
| **Worktree Cleanup TTL** | `Immediate (0h)` / `6h` / **`24h (Default)`** / `72h` | Automatically prunes `.harbor/worktrees/issue-*` directories after merge or closure. |
| **Git Lock Lease TTL** | `60m` / **`120m (Default)`** / `240m` | Lease window (renewed every 15m while active) before teammates can reclaim an offline machine's lock. |
| **Git-CAS Distributed Locks** | **Enabled by default** | Toggles atomic `refs/harbor/locks/*` claim pushes on the orchestration root remote. |

## Serverless Mobile IM Remote Approvals

Harbor requires **zero public IP, zero cloud webhook server, and zero ngrok/frp tunnel**. Using outbound WebSocket and long-polling connections, Harbor pushes interactive approval cards to your phone:

![Serverless Mobile IM Remote Approval Wizard](/screenshots/07-mobile-im-wizard.png)

> Per-platform setup wizard with OS-keyring encryption badges and 1-click **Send Test Card** verification.

- **Feishu / Lark**: Create an Enterprise Custom App → enable Bot → under *Events & Callbacks*, choose **Long-Connection WebSocket Mode**, subscribe to card action callbacks, and save `App ID`, `App Secret`, and `Chat ID` (`oc_xxx`). Harbor replies with `<10ms` binary `pbbp2.Frame` ACKs.
- **Telegram**: Create a bot via `@BotFather`, send it a message, and save `Bot Token` + `Chat ID` — Harbor uses outbound `getUpdates` long-polling with inline `[Approve]` / `[Reject]` buttons.
- **DingTalk**: Save a Group Robot `Webhook URL` for instant mobile cards, plus optional `Stream Client ID / Secret` for two-way interactive button callbacks.
- **Slack**: Enable **Socket Mode** (`xapp-` App Token + `xoxb-` Bot Token + `Channel ID`).
- **WeCom**: Save a Group Robot `Webhook URL` for instant Markdown gate notifications.
