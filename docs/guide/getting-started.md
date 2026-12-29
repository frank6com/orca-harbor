# 快速上手与主仓自动引导初始化

**Harbor (`frank6com.harbor`)** 专为 **Multi-Repo（一个编排主仓统管若干服务端、共享协议库与客户端子仓库）** 的工程组织方式设计。整个插件采用 **零运行时 npm 依赖** 架构，无需本地编译即可从 Git 地址直接装入 [Orca](https://orca.dev) 桌面端。

---

## 1. 在 Orca 中一键安装插件

1. 打开 **Orca → Settings → Plugins**（确认插件系统处于开启状态）。
2. 点击 **Add plugin → From a Git URL…**，填入仓库地址：
   ```text
   https://github.com/frank6com/orca-harbor.git
   ```
3. 审阅并批准插件声明的本地工作区、Agent 调度与系统钥匙串权限。
4. 点击 Orca 右侧边栏的 **Harbor 船锚图标** 打开插件面板。

---

## 2. 打开编排主仓：自动拓扑识别与引导建档

当你在 Orca 中打开或聚焦任意尚未配置 `.harbor/` 的编排主仓文件夹时，Harbor 会立即扫描当前目录结构并自动填表引导初始化，不会覆盖或破坏任何现有工程文件：

- **自动识别主仓元信息**：提取主仓 Git 远端地址、默认分支、版本号以及已有的 `workspace.manifest.yaml`、`.gitmodules`。
- **无损复用既有研发资产**：自动发现主仓下已编写的 `sops/*.md`、`.agents/skills/*`、`AGENTS.md` 等规范文件并建立引用关联。
- **双模式 Issue 采集源**：
  - **主仓 Issues 模式**：适合开源项目或内部全员可见的主仓。
  - **独立公网收集仓 / 外部源模式（闭源项目推荐）**：从专门对外公开的反馈仓库（或私有化 GitLab / Gitea / Jira / 禅道）拉取需求，并自动开启**双轨防泄密脱敏沙箱**。
- **子仓库列表与上下游依赖预览**：自动勾选扫描到的全部子项目仓库并展示 `dependsOn` 依赖关系，也可按需增减。

<div class="hb-shot-panel">

![主仓自动探测引导初始化向导](/screenshots/01-auto-onboarding.png)

<div class="hb-shot-caption">Harbor 自动识别编排主仓、已有 SOP / Skills 及 4 个子项目仓库，支持一键开启闭源项目专用的独立公网收集仓防泄密模式。</div>
</div>

---

## 3. 生成的 `.harbor/` 随仓共享规范

点击底部绿色 **「初始化工作流」** 按钮后，Harbor 会在编排主仓下生成标准化的 `.harbor/` 目录：

```text
<编排主仓根目录>/
├── .harbor/
│   ├── workspace.yaml          # 主仓、Issue 采集源、子仓清单及 dependsOn 拓扑定义
│   ├── pipeline.harbor.yaml    # 可视化工作流 DAG 定义（支持顺序编排器与二维画布打开）
│   ├── roles/                  # 初审 (triage)、编码 (coder)、复核 (reviewer) 等角色提示词
│   ├── sops/                   # 编码与复核挂载的标准作业规范（自动关联主仓既有 SOP）
│   ├── memory/
│   │   └── lessons.jsonl       # 随 Git 演进共享的项目防坑规则与自进化工程记忆库
│   └── worktrees/              # 本地运行时各 Issue 的隔离子仓 Worktree（已自动加入 .gitignore）
```

::: tip 团队开箱即用分发
由于工作流拓扑、SOP 与防坑记忆均以纯文本保存在编排主仓 `.harbor/` 中，而每位开发者的 **个人 CLI 模型偏好与 API / IM 密钥** 独立加密存储在各自电脑的 Orca 本地存储与系统钥匙串中——**其他协作者拉取主仓后打开 Orca，无需重复配置即可自动加载完全一致的研发闭环**；若有子仓尚未克隆到本地，面板顶部还会提供 **「一键拉齐并注册子仓」** 按钮自动完成克隆与挂载。
:::
