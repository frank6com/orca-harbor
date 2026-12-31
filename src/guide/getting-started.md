# 快速上手与范例演练

**Harbor (`frank6com.harbor`)** 面向 **Multi-Repo（一个编排主仓统管若干服务端、协议库与客户端子仓库）** 的工程组织方式设计。本页结合贯穿全站的 **`AcmeCloudSuite` 四子仓实战范例**，带你从目录准备、首次引导建档、本机模型绑定一直走到跑通第一条跨仓需求。

## 范例工程目录是怎么组织的

在使用 Harbor 时，推荐在本地准备一个**编排主仓目录**作为顶层文件夹，将各业务子仓库放在其子目录中，并用 [Orca](https://orca.dev) **直接打开这个顶层主仓目录**：

```text
AcmeCloudSuite/                 # 顶层编排主仓（用 Orca 打开此文件夹！）
├── sops/                       # 团队原有的跨仓开发规范、接口契约与 SOP 文档
├── shared-protocol/            # 子仓 1（最上游：公共 Protobuf / TS 类型库，无前置依赖）
├── cloud-gateway/              # 子仓 2（服务端网关，dependsOn: shared-protocol）
├── desktop-client/             # 子仓 3（桌面客户端，dependsOn: shared-protocol, cloud-gateway）
└── mobile-companion/           # 子仓 4（移动客户端，dependsOn: cloud-gateway）
```

::: tip 为什么要挂接顶层编排主仓
当 AI 编码或初审任务在顶层主仓上下文启动时，它既能同时读取顶层 `sops/` 规范与各子仓的接口定义，又能在 `.harbor/worktrees/issue-<N>/` 下为涉及的多个子仓同时切出隔离分支联动修改，彻底解决单仓对话看不见上下游契约的痛点。
:::

## 第一步：在 Orca 中安装并启用 Harbor

1. 打开 **Orca → Settings → Plugins**（确认顶部插件总开关已开启）。
2. 点击 **Add plugin → From a Git URL…**，粘贴仓库地址：
   ```text
   https://github.com/frank6com/orca-harbor.git
   ```
   （或直接在终端执行 `orca plugin install frank6com/orca-harbor`）。
3. 在弹出的权限确认框中批准插件所需的本地工作区读写、Agent 启动与系统钥匙串权限。
4. 点击 Orca 右侧边栏的 **Harbor 船锚图标** 打开插件面板。

## 第二步：打开主仓完成一次性引导初始化

当你在 Orca 左侧打开或切换到尚未初始化的 `AcmeCloudSuite` 目录时，Harbor 会自动扫描目录结构并展示 **引导初始化向导**（不会篡改任何既有文件）：

1. **核对项目名称与识别到的资产**：顶部徽章会列出自动发现的主仓 Git 远端、已有 `sops/*.md` 及 Skills 数量。
2. **选择需求 Issue 采集源（二选一）**：
   - **使用当前主仓 Issues**：适合开源项目，或团队内部都在主仓提单的项目。
   - **独立公网收集仓 / 外部源（闭源项目推荐）**：例如 `AcmeCloudSuite` 的 4 个源码仓都是私有的，但对外公开了一个 `acme-org/acme-public-feedback` 仓库专门收用户反馈。选此模式并填入公开仓路径后，Harbor 会自动开启**公私双轨防泄密沙箱**——对外回帖自动剥离私有子仓名、本地路径与凭据。
3. **勾选纳入编排的子仓库**：默认全选扫描到的 4 个子仓库，并自动解析 `dependsOn` 前置依赖（未扫描到的子仓也可展开「手动补充其他子仓库」按 `目录=owner/repo` 格式填入）。
4. 点击底部绿色 **「初始化 AcmeCloudSuite 工作流」** 按钮。

![主仓自动探测引导初始化向导](/screenshots/01-auto-onboarding.png)

> 范例界面：自动识别出 `AcmeCloudSuite` 主仓、既有 SOP / Skills 与 4 个子项目仓库，并启用独立公网反馈仓 `acme-org/acme-public-feedback` 双轨防泄密模式。

### 初始化生成的 `.harbor/` 放了什么

点击初始化后，主仓下会生成 `.harbor/` 目录（其中运行态目录已自动写入 `.gitignore`）：

| 路径 | 是否提交 Git | 作用说明 |
| :--- | :--- | :--- |
| `.harbor/workspace.yaml` | **是（团队共享）** | 记录主仓、Issue 采集源、子仓清单及 `dependsOn` 上下游合入拓扑。 |
| `.harbor/pipeline.harbor.yaml` | **是（团队共享）** | 工作流编排文件，双击可在 **Harbor Flow** 全屏编排器中可视化编辑。 |
| `.harbor/roles/*.md` | **是（团队共享）** | 初审 (`triage`)、编码 (`coder`)、复核 (`reviewer`) 的角色系统提示词。 |
| `.harbor/sops/*.md` | **是（团队共享）** | 挂载给编码与复核 Agent 的标准作业规范（自动关联主仓原有 SOP）。 |
| `.harbor/memory/lessons.jsonl` | **是（团队共享）** | 随复核打回与人工批复持续积累、按内容 Hash 去重的团队防坑记忆库。 |
| `.harbor/worktrees/` & `runs/` | **否（本地忽略）** | 每张在途单据的子仓隔离 Git Worktree 与单次 CLI 推理日志产物。 |

::: info 团队协作者拉取主仓后如何开箱即用
你把 `.harbor/` 提交并推送到主仓后，其他同事克隆主仓并在 Orca 中打开，Harbor 会直接加载整套流水线与 SOP。如果同事本地还没克隆某几个子仓，切到 **「子仓与记忆」** 页签点击顶部 **「一键拉齐并注册」** 即可自动完成所有子仓克隆与挂载。
:::

## 第三步：花 1 分钟配好你本机的模型与认证

每位开发者自己电脑上装的 AI 工具不同（比如你用 Codex + CodeBuddy，同事用 Claude + Antigravity），因此**模型映射与密钥保存在你本机**，切到侧边栏第三个页签 **「配置与编排」** 完成 3 项确认即可：

1. **代码托管认证**：如果你电脑终端已经执行过 `gh auth login` 登录 GitHub，面板会显示绿色 **「已检测到本机 GitHub CLI 登录态」**，直接复用，无需再填 Token；若是私有 GitLab / Gitea 或未装 `gh`，展开下方令牌框粘贴一次 PAT（加密存入系统钥匙串）。
2. **给三个角色槽位绑定本机 CLI 与模型**：
   - `只读初审槽位 (triage)`：选响应快的工具（如 `CodeBuddy`）；
   - `主力编码槽位 (coder)`：选主力编码工具与高推理档位（如 `Codex` + `深度思考 high`）；
   - `异构复核槽位 (reviewer)`：**务必选一个与编码不同的工具**（如 `Antigravity` 或 `CodeBuddy`），让不同模型交叉挑刺；
   - `套餐限流自动容灾接力`：选一个备用工具，当主力编码中途遭遇 `429` 限流时自动接力。
3. **（可选）调整运行策略或开启手机审批**：同页可直接调整自动轮询间隔、完结 Worktree 自动清理时长，或填入飞书 / 钉钉 / Telegram 机器人凭据开启手机卡片远程拍板。

## 第四步：5 分钟跑通你的第一条跨仓需求

切回侧边栏第一个页签 **「闭环工作台」**，你可以通过两种方式启动第一单：

- **方式 A（拉取远端真实 Issue）**：点击顶部数据源卡片的 **「同步」**，从待办池挑选一条 Issue 点击 **「送交 AI 初审」**。
- **方式 B（本地直接新建需求试跑）**：点击 `STEP 1` 右上角的 **「+ 新建需求」**，填入标题（例如：`升级鉴权令牌刷新协议并在 shared-protocol 与 cloud-gateway 同步适配`），若想同步在 GitHub 建真单可勾选「同时在 GitHub 创建真实 Issue」，点击 **「提交并开始 AI 初审」**。

启动后，单据会按你当前流水线依次推进：
1. **自动初审完成 → 停在「方案复审卡点」**：核对勾选的目标子仓与对外脱敏草稿，补充一句技术要求后点 **「批准并派发 Agent 开工」**；
2. **隔离 Worktree 编码 → 自动或手动推进建 PR**：Agent 在 `.harbor/worktrees/issue-<N>/` 编码完成后自动（或点击 **「确认编码完成 → 提 PR 并进复核」**）创建跨子仓关联 PR 并交由另一款 Agent 独立复核；
3. **异构复核通过 → 停在「终审合入卡点」**：点开卡片内的 **「跨子仓代码 Diff 预览」** 核对无误后，选择是否打 SemVer Tag，点击 **「终审通过：一键联动合入 main」** 完成按依赖顺序合入与关单收尾。

## 新手常见问题排查

::: details 为什么打开文件夹后 Harbor 提示「当前焦点位于系统用户主目录 (~)」？
说明 Orca 当前聚焦在你的系统家目录而不是具体项目。点击面板上列出的「已打开的可用项目」按钮，或在 Orca 左侧文件树点击你的编排主仓目录，面板就会立即切换并自动扫描。
:::

::: details 为什么初审卡片右上角显示「本地拓扑快审」而不是「CLI 实测推理」？
Harbor 在后台通过无头只读模式调用你为 `triage` 槽位绑定的 CLI（如 `codex exec --sandbox read-only`、`codebuddy -p`、`claude -p`）。如果对应 CLI 尚未在终端完成登录、不在系统 PATH 中，或返回超时，引擎会自动降级为本地子仓拓扑启发式分析以保证流程不中断。可在「配置与编排」中点击 `终端登录` 或换绑已就绪的 CLI。
:::

::: details 提示 Issue 已被队友锁定（Locked by xxx）或我自己重装后锁没释放怎么办？
切换到 **「子仓与记忆」** 页签拉到底部「Git 原子分布式抢单锁」卡片，若锁已超过租约时长（默认 120 分钟），点击 **「回收过期锁」** 即可清理远端 `refs/harbor/locks/*` 引用并重新认领。
:::
