# 闭环工作台：从 Issue 初审到关联 PR 联动合入

初始化完成后，Harbor 侧边栏默认进入 **「闭环工作台」**。工作台顶部的步骤进度条并非写死模板，而是 **100% 实时映射自你当前 `.harbor/pipeline.harbor.yaml` 中的步骤顺序与执行器绑定**。

---

## 1. 待办 Issue 收件箱与两种启动模式

完全不消耗任何 GitHub Actions AI 额度——Harbor 在本机定时（或手动点击「同步」）拉取目标仓库的 Open Issues：

- **手动选单模式（默认，省额度可控）**：拉取到的未处理 Issues 展示在 `STEP 1 待处理 Issue 池` 中，由你挑选高价值单据点击 **「送交 AI 初审」**，无效噪音单可一键忽略，也可点击 **「+ 新建需求」** 直接发起跨仓开发任务。
- **自动巡航模式（Auto-Pilot）**：开启右上角 `自动巡航: 开` 后，新拉取到的 Open Issues 会自动先抢占 Git 分布式锁，再送入本地只读初审节点。

---

## 2. 只读防泄密 AI 初审与管理员方案复审卡点

当单据进入初审阶段时，Harbor 会通过 Orca 的 `agent.tool.before` 与 `terminal.send` 同步钩子，**物理拦截该初审会话的一切文件写入与危险写命令**，并在注入 BM25 历史相似单据与工程记忆后产出结构化初审报告：

- **初审三路自动分流**：
  - `proceed`（有价值推进）→ 进入 **管理员方案复审卡点**（同时推送桌面通知与手机 IM 互动审批卡片）；
  - `needs_info`（信息不足）→ 自动生成脱敏追问草稿回帖并挂起等待提单人补充；
  - `invalid`（无效/重复提议）→ 自动礼貌回帖并关闭单据。
- **闭源项目「内外双轨」防泄密隔离**：
  - **对内方案**：向管理员清晰列出涉及哪些私有子仓、疑似修改的源码路径与架构风险评估；
  - **对外脱敏草稿**：经过严格正则与路径词表清洗，彻底剥离本地绝对路径、私有仓库名、内部模块名与敏感凭据。

<div class="hb-shot-panel">

![闭环工作台与初审方案复审卡点](/screenshots/02-workbench-triage-gate.png)

<div class="hb-shot-caption">Issue #142 停留在管理员方案复审卡点：展示对内跨子仓改造方案与对外脱敏草稿，管理员可微调目标子仓、切换编码 Agent 并填写补充指导意见。</div>
</div>

---

## 3. 多子仓隔离 Worktree 编码与异构 Agent 交叉复核

管理员在侧边栏（或手机 IM 卡片）点击 **「批准并派发 Agent 开工」** 后：

1. **自动创建隔离子仓 Worktree**：Harbor 为所有勾选的目标子仓分别切出独立分支与 `.harbor/worktrees/issue-<N>/<subRepo>` 隔离工作树，绝不干扰你当前正在阅读或手写的主工作区分支。
2. **挂载主仓 SOP 与防坑记忆编码**：启动指定的编码 Agent（例如 `Codex`），自动注入本次管理员批示、挂载的 SOP 清单以及匹配这些子仓的历史防坑规则。
3. **套餐限流自动容灾接力（Quota Failover）**：若主力编码 Agent 中途遭遇订阅额度耗尽或 `429 Rate Limit`，Harbor 自动捕获限流信号并无缝切换至你配置的备用 Agent（例如 `Antigravity`）在原 Worktree 接力完成剩余工作。
4. **强制异构 Agent 交叉复核**：各子仓提交 PR 并按 `dependsOn` 组装为**跨仓关联 PR 事务组**后，Harbor 强制调度**另一个不同的 Agent**（例如由 `Antigravity` 或 `CodeBuddy` 审查 `Codex` 写的代码）独立检视全部 PR Diff 与测试结果：
   - 若发现 `blocker` 级缺陷且未超过最大自动重修轮次（默认 2 轮），自动携带审查意见打回给编码 Agent 修复；
   - 若连续打回超限，自动升级为人工仲裁卡点，杜绝两个 AI 死循环互搏烧干套餐额度；
   - 复核通过后，自动给出建议的 SemVer 发版级别（`none` / `patch` / `minor` / `major`）并进入终审合入卡点。

---

## 4. 关联 PR 拓扑一键联动合入、单仓兜底与条件发版

在 **管理员终审与合入卡点**，Harbor 已为你排好跨子仓上下游合入顺序（例如先合入最上游协议库 `shared-protocol #48` → 再合入服务端网关 `cloud-gateway #119` → 最后合入客户端 `desktop-client #204`）：

- **拓扑一键联动合入（推荐）**：预检所有关联 PR 的可合并状态与 CI 检查通过后，点击底部绿色 **「终审通过：一键联动合入 main」** 即可按拓扑依赖顺序依次完成全部关联 PR 合入。
- **单仓独立合入（最稳妥兜底方案）**：每个子仓 PR 右侧均保留独立的 **「单独合入」** 与 **「查看 PR」** 按钮，支持逐仓分步确认合入。
- **按终审结论条件触发 Tag 与 Actions**：合入前可直接选择本次是否自动打 SemVer Git Tag（实时预览各子仓即将生成的新版本号，如 `v2.4.0 → v2.5.0`），并勾选需要联动触发的 GitHub Actions 发布工作流（如 `deploy-prod.yml`、`release-dmg.yml`）。合入收尾后自动向公网 Issue 发送脱敏完结通知并归档本次工程记忆。

<div class="hb-shot-panel">

![跨仓关联 PR 事务组拓扑一键联动合入](/screenshots/03-atomic-pr-group-merge.png)

<div class="hb-shot-caption">Issue #138 经异构 Agent 独立复核通过后，支持按 shared-protocol → cloud-gateway → desktop-client 拓扑顺序一键联动合入（或逐仓单独合入），并实时预览 SemVer 标签与待触发 Actions。</div>
</div>
