# 多仓拓扑、分布式锁与发布上架

切换到侧边栏第二个页签 **「子仓与记忆」**，你可以在此查看并调整多子仓合入拓扑顺序、检索与管理团队自进化工程记忆、管理 Git 分布式抢单锁；本页最后也详细说明了如何将插件分发给团队或正式上架 **Orca 官方插件市场**。

## 主子仓全景矩阵与在线编辑 `dependsOn` 合入拓扑

Harbor 在此页实时汇总编排主仓、独立 Issue 采集仓及所有子项目仓库的当前分支、最新 Git Tag、活跃隔离 Worktree 数、未提交脏文件数与待合入 PR 数：

- **同屏浏览器与终端直达**：每张卡片底部的 `Issues`、`PRs`、`Actions`、`Tags` 按钮点击后会直接在 **Orca 内置同屏浏览器 Tab** 打开对应仓库页面；点 `终端` 直接打开并聚焦该子仓终端。
- **在线编辑子仓合入先后顺序（`dependsOn`）与默认发版工作流**：
  - 展开任意子仓卡片底部的 **`编辑合入拓扑依赖 (dependsOn) 与默认发版工作流`** 折叠面板：
    1. **勾选前置依赖子仓**：例如在 `cloud-gateway` 卡片中勾选 `shared-protocol`，在 `desktop-client` 中勾选 `shared-protocol` 和 `cloud-gateway`——后续任何跨仓关联 PR 组在终审一键合入时，都会**严格先合入被依赖的上游仓，再合入下游仓**；
    2. **填写职责说明**：补充如 `核心鉴权网关与 OAuth 服务`，可大幅提升 AI 初审自动识别归属子仓的准确度；
    3. **填写默认发版工作流**：填入如 `release.yml, deploy-prod.yml`，终审合入卡点会自动预勾选这些 GitHub Actions；
    4. 点击 **`保存子仓拓扑配置`** 即自动写回 `.harbor/workspace.yaml`。

![多仓全景状态矩阵与快捷直达按钮](/screenshots/04-multi-repo-matrix.png)

> 统一展示编排主仓、公网反馈采集仓与全部子项目仓库的实时健康度，并支持一键在 Orca 内置浏览器直达对应页面或展开调整 `dependsOn` 依赖拓扑。

## BM25 历史检索与自进化工程记忆库

在多仓列表下方，内置了零外部向量库依赖的 **中英双语 BM25 检索引擎** 与 **自进化工程记忆库（`.harbor/memory/lessons.jsonl`）**：

1. **手动与自动历史病灶检索**：在搜索框输入中英文关键词即可按相关度检索历史已闭环 Issue 的根因摘要与跨子仓契约文件（`*.proto`、`openapi.yaml`、共享 `types.ts`）；新单初审时也会自动检索并注入最相关的前 3 条历史记录。
2. **防坑记忆是怎么自动积累与生效的**：
   - 每当异构复核 Agent 查出 `blocker` 打回代码，或你在审批卡点输入了超过 8 个字的技术审查意见时，Harbor 会自动生成一条包含 **`✗ 禁止的错误反模式`** 与 **`✓ 必须遵守的正确规范`** 的记忆条目（按内容 Hash 自动合并近似条目并累计 `×N` 命中次数，采用文件尾部追加写入以避免多人 Git 合并冲突）；
   - 人工批示生成的条目默认为琥珀色 **`待确认草稿`**，你在卡片上点 **`确认收录`** 后即变为 **`已生效规则`**（也可随时展开 **`+ 手动新增团队防坑记忆`** 录入新规，指定作用子仓如 `shared-protocol, cloud-gateway` 或全局 `*`）；
   - 后续任何编码或复核 Agent 处理对应子仓时，匹配的已生效规则都会作为强制护栏注入到任务书中。

## 无服务端 Git 原子分布式抢单锁（`refs/harbor/locks/*`）

当团队多名成员都在本地跑 Harbor 拉取同一个 Issue 池时，Harbor 利用编排主仓的 **Git 底层自定义引用空间** 实现零云服务器互斥锁：

1. **不污染任何代码分支**：通过 `git hash-object` → `git mktree` → `git commit-tree` 直接在 Git 对象库生成锁元数据（记录认领人 `user@host`、当前阶段与租约到期时间戳），不产生任何工作区文件或分支提交。
2. **服务端原子互斥（CAS）**：执行非强制 `git push origin <sha>:refs/harbor/locks/<issue-key>`，同一毫秒只有第一台推送成功的电脑能抢到锁，其他同事电脑会自动跳过该单。
3. **自动续租与过期回收**：本机运行期间每 15 分钟通过 `--force-with-lease` 自动续租，关单或合入后自动删除远端锁引用；若有同事电脑断网休眠导致锁过期，点击卡片右上角 **`回收过期锁`** 即可一键清理接管。

![BM25 历史检索、自进化工程记忆与 Git 原子抢单锁](/screenshots/05-rag-evolving-memory.png)

> 中英双语 BM25 检索、`.harbor/memory/lessons.jsonl` 防坑规则库、各本地 CLI 一次复核通过率统计以及 `refs/harbor/locks/*` 抢单锁状态。

## 生产分发与上架 Orca 官方插件市场指南

当你自己或定制二开后准备投入团队生产，或希望公开发布给全球 Orca 用户时，共有两种官方支持的分发渠道：

### 渠道一：Git 仓库直装生产（零审核等待，立即可用）

无需经过官方商城收录即可直接用于团队生产：
- 在 **Orca → Settings → Plugins → Add plugin → From a Git URL…** 填入仓库地址（或执行 `orca plugin install frank6com/orca-harbor`）。
- Orca 会自动寻找该仓库最新的 `vX.Y.Z` 语义化版本 Tag（如 `v0.11.0`），锁定精确 Commit SHA 与全文件 `contentHash`，经用户确认权限指纹后运行；后续你推送新版本 Tag，用户在插件页点击 **Update** 即可升级。

### 渠道二：上架 Orca 官方社区插件中心（`orca.dev/plugins`）

如果你希望所有用户在 Orca 内置插件市场直接搜索插件名一键安装，Orca 官方（`https://orca.dev/plugins/add`）采用**全自动校验收录机制**（无需提工单，也无需向官方仓库手工提 PR）：

1. **校验清单规范**：确保公开 GitHub 仓库根目录包含 `orca-plugin.json`（`manifestVersion: 2`）、`"publisher"` 字段与你的 GitHub 用户名/组织名完全一致（例如 `"publisher": "frank6com"`）、包含开源 `LICENSE` 文件、无二进制可执行文件且无付费墙，本地执行以下命令确认零报错：
   ```bash
   orca plugin validate .
   orca plugin check .
   ```
2. **为 GitHub 仓库打上 `orca-plugin` Topic**：
   在 GitHub 仓库主页右侧点击 **About 齿轮 → Topics** 添加 `orca-plugin`，或在终端执行：
   ```bash
   gh repo edit frank6com/orca-harbor --add-topic orca-plugin
   ```
3. **推送 `vX.Y.Z` 版本 Tag 触发收录**：
   Orca 官方目录只抓取新推送的 `vX.Y.Z` 版本标签（普通分支 push 不会触发版本变更，且已收录版本号不可覆盖移动）：
   ```bash
   git tag v0.11.0 && git push origin v0.11.0
   ```
4. **查看收录状态与商城高清封面（可选）**：
   推送后可在 `https://orca.dev/plugins/<owner>/<repo>` 查看自动校验与上架状态（第三方开源插件统一展示在官方 **Community** 目录；涉及本地工作区与终端调度的插件会自动标注 `Full access` 权限说明）。若希望商城卡片展示自定义封面，还可在 `orca-plugin.json` 中配置一张 `16:10`（`≥ 800×500`）的 `cover` 与最多 6 张（`≥ 1280×800`）的 `screenshots`。
