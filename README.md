<div align="center">

<img src="./docs/images/banner.png" alt="DSH Workflow — DeepSeek Harness 可视化工作流" width="100%">

[English](./README.en.md) · [简体中文](./README.md)

### 为 DeepSeek Harness 提供可视化、可执行的工作流画布

用拖拽和连线组织触发器、子 Agent、ESM JS 脚本、条件分支、循环、定时与监听；流程定义、实例、自动化与运行记录在同一个面板里管理。

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](./LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178c6.svg)
![React Flow](https://img.shields.io/badge/React%20Flow-12-7c3aed.svg)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

</div>

![节点面板与工作流画布](./docs/images/node-palette.png)

<p align="center"><sub>在工作流画布中展开节点面板，拖拽或点击添加节点</sub></p>

## 项目简介

DSH Workflow 是面向 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的可视化工作流插件。它把子 Agent 调用、ESM JS 脚本、条件判断、循环控制以及定时与监听触发组织成一张可直接执行的流程图，并围绕它提供流程定义、实例、自动化与运行记录的完整管理界面。

装入 DSH 后，侧边栏会多出一个 **DSH 工作流** 入口，点击即可在中间栏打开插件面板。

## 面板结构

| 模块 | 作用 |
| --- | --- |
| **工作流** | 流程定义：列表 + 画布设计器，编辑节点图并保存、导入导出 |
| **实例** | 按流程定义创建的实例：创建、运行 / 重置 / 停止 / 删除、导入导出、状态与事件 |
| **自动化** | 按节点维度汇总各实例中的定时 / 监听节点，筛选与批量运行 / 停止 |
| **运行记录** | 每次运行的结果与节点明细，可归档、筛选、在画布回放 |
| **预设** | 预留入口，预设与模板库管理在后续阶段开放 |

顶栏有全局「工作区」选择器与使用文档入口；使用文档按当前实现说明执行模型、节点字段、连线规则与完整示例。

## 工作流（流程定义）

- **列表**：搜索（名称 / ID / 描述）、来源过滤（全部 / 用户 / 内置）、分页、多选批量删除；每项显示来源、节点与连线数量、创建与更新时间；点击列表项打开右侧预览（↑ / ↓ 切换），操作有进入画布、重命名、复制、删除。
- **画布**：点击「添加节点」展开节点面板（触发 / 处理 / 逻辑 / 注释分组），拖拽节点端口连线；字段直接在节点卡片上编辑，选中节点后右侧面板给出只读摘要；顶栏提供新建、保存、另存为、导入、导出、展开 / 折叠全部节点内容、试运行、创建实例，以及画布的全屏与适应视图控制。
- **内置示例**：仓库 `examples/*.json` 随包发布，在列表里标记为「内置示例」并只读——打开后修改并点保存会以「另存为」另存成一份新的用户工作流，不会写回包内文件。

### 节点类型

| 节点 | 用途 |
| --- | --- |
| **Trigger**（触发器） | 工作流入口，将触发内容传递给下游节点。 |
| **Schedule**（定时） | 使用 Cron 表达式定时运行整个工作流。 |
| **Listen**（监听） | 常驻 ESM JS 进程（宿主 Node 运行时），stdout 每一行触发一次工作流。 |
| **Agent**（子智能体） | 调用 DSH 子智能体，可继承当前模型或指定模型路由。 |
| **Chat**（对话） | 绑定工作区会话的节点工作台，支持多会话、节点级蓝图与阶段目录。 |
| **Review**（审批） | 质量门禁：Agent 预审 + 人确认，通过进入下游，打回注入反馈到上游对话节点。 |
| **Code**（脚本） | 以宿主 Node 运行时执行 ESM JS，读取上游输入（`DSH_INPUT`）并把 stdout 作为结果。 |
| **If** | 根据真值将流程分发到 `true` 或 `false`。 |
| **Switch** | 按值匹配 Case，未命中时进入 `default`。 |
| **Loop** | 遍历数组或重复 N 次，并收集每次循环结果。 |
| **While** | 条件成立时持续循环，并通过 `maxIters` 防止无限执行。 |
| **Output** | 使用 `{{result}}` 模板展示上游结果。 |
| **Note** | 在画布中添加说明，不参与执行。 |

### 节点摘要

选中节点后，右侧面板展示它的只读摘要：类型、状态、语言类型（ESM JS）、代码、超时与失败策略；字段配置直接在节点卡片上编辑。

![节点摘要面板](./docs/images/node-inspector.png)

### 脚本节点（ESM JS）

脚本节点在宿主上以 `node --input-type=module -e <code>` 执行，用的是宿主进程自带的 Node 运行时（`process.execPath`），不需要额外安装解释器。上游输出通过环境变量 `DSH_INPUT` 传入（非字符串输入会先 JSON 序列化），**stdout 去掉首尾空白后整段就是节点结果**：

```js
const raw = process.env.DSH_INPUT ?? ''          // 上游节点的输出
console.log(JSON.stringify({ length: raw.length }))
```

- 脚本按 ESM 模块执行：可以用 `import` 与顶层 `await`，不能用 CommonJS 的 `require`。
- 只有进程非 0 退出或超时才算失败；失败信息取 stderr（退出码为 0 时 stderr 不影响结果）。
- 超时由节点的 `timeout`（秒）控制，另有 600 秒硬上限；输出上限 10 MB。
- `language` 字段目前只接受 `esm-js`（默认值），执行入口不区分语言，一律按 ESM JS 执行。

脚本与子智能体节点还支持失败策略：超时、重试次数与间隔（0–5 次 / 0–10000 ms），以及失败时「停止分支」或「继续使用空值」。

## 实例

- **创建**：从实例列表点「创建实例」，或在工作流画布点「创建实例」；需要选择流程定义（取当前定义的快照）与执行工作区（创建后不可修改），可填实例名称（留空为「未命名」，重名自动追加 `_1`）与初始输入。同一流程定义可以创建多条实例；创建时冻结流程定义快照，之后修改流程定义不影响已有实例。
- **状态**：未运行（idle）、运行中、等待中、运行成功、失败、已取消。创建后处于「未运行」，必须进入实例画布手动点「运行」才开始执行——所有触发源（手动创建、定时、监听）都只创建未运行实例，不会自动执行。
- **实例画布**：展示节点状态、执行路径高亮与事件记录，节点内容可整体展开 / 折叠；顶部操作顺序为重置、运行、停止 / 删除，右侧面板给出选中节点的只读摘要；支持导入导出（流程定义 / 实例数据 / 两者）。
- **运行**：可直接重新运行（保留已输入的数据，重新生成运行结果）；运行中或等待中时拒绝。
- **重置**：重新读取对应流程定义的最新版本，清空手动输入与运行数据，恢复为未运行状态（保留实例名称与工作区）。
- **停止 / 取消**：仅运行中或等待中可用；会停止该实例并把它从定时 / 监听运行时中移出。**删除**：永久删除实例文件，不影响流程定义，运行中或等待中的实例不可删除。
- **导入导出**：流程定义导入要求实例未运行且无数据；实例数据导入要求流程定义指纹一致；也可整体导入覆盖流程定义与运行数据（实例名称与工作区保持不变）。
- **列表**：搜索（名称 / 流程定义 / 当前节点）、状态过滤、触发来源过滤（手动 / 定时 / 监听）、开始与结束日期、分页、多选；支持批量运行与批量删除，运行 / 停止 / 删除按钮按状态互斥显示，含定时 / 监听节点的实例有醒目标记。

## 对话节点、审批节点与评审门禁

- **节点**：画布「处理」组提供「对话」「审批」节点；可在同一流程中自由编排多个，并与脚本、子智能体、If/Switch、Loop/While、Output 混排。对话/审批节点会暂停自动执行并等待人工或会话操作。
- **预设**：节点可选 `developer-mode` 预设并覆盖预设声明为可覆盖的默认项（系统提示词、追加提示词、skills、tools、可用模板/端选项、默认资源、选择规则、阶段提示词）。宿主组成类覆盖会注册为 `developer-mode~<hash8>` 派生预设并在新建会话时应用；已有实例按创建时冻结的 `effectivePresetConfig` 运行。修改预设后新建会话才会生效。
- **阶段目录**：开发者模式预设内置 triage/prd/design/scaffold/tech/dev/qa/acceptance 阶段；节点通过 `stageKey` 引用，阶段提示词、产物契约、自检清单、证据要求与返工上限在 `预设与模板` 页面维护。
- **蓝图**：对话节点工作台通过 `confirm_project_blueprint` 工具写入蓝图：无确认证据为待确认，用户在工作台点击确认或对话中明确确认（`confirmation: { kind: 'user-reply', evidence }`）才冻结；修改需重新确认并生成新 revision，历史版本可供回溯。自定义蓝图默认关闭（`allowCustomTemplate=false`），在预设页修改需二次确认。
- **审批**：审批节点先由子智能体做预审（固定 JSON：verdict/summary/issues/missingResources/blueprintRevision），必须经过人确认（通过 / 打回）才驱动流程。打回会注入结构化反馈到上游对话会话（默认最近上游对话节点，可配置 `revertTargetNodeId`）；受 `maxRounds`（留空用阶段 `rework.maxRounds`）约束。评审轮次保存预审、人确认、蓝图 revision/快照、反馈与时间线。
- **资源要求**：结构化模式可配置 criteria 与 resources 清单；工作台按项填写（密钥只记录引用），审批节点默认以上游冻结蓝图的 resources 为要求清单；缺失项进入 `preReview.missingResources`。
- **工作台**：多会话列表（新建、绑定已有会话、切换当前、参与汇总/仅记录、移除）；绑定已有会话时校验工作区与预设（基础预设会话遇到节点宿主组成覆盖需选择新建会话应用覆盖，或明确继续使用原会话并记录 `presetApplied: 'base-only'`）。实例右侧面板展示生效预设快照、派生预设、节点输出与事件。
- **待处理提醒**：左侧「实例」导航徽标统计等待人工处理的审批（预审已完成待确认）、待确认蓝图、需返工/失败节点，每 30 秒刷新。
- **预设编辑器**：`预设与模板` 页面编辑模板库、端选项池、资源清单、阶段目录、默认项、公共约束与档位策略，保存到 `presets.json`；可一键恢复内置默认。
- **示例**：`examples/example-review-gate.json` 提供「触发 → 对话 → 审批 → 输出」的只读模板。

## 自动化

自动化页展示各流程实例中的定时 / 监听节点及其所属流程、实例与运行状态。

![自动化面板](./docs/images/scheduled-tasks.png)

- **数据来源**：遍历所有实例的冻结流程定义，枚举其中的定时 / 监听节点——同一流程定义的多条实例各自独立列出。
- **列表**：顶部段控件切换定时 / 监听，搜索节点 / 流程 / 实例，并按流程、实例、实例状态、节点状态、运行状态过滤；分页与多选；右侧工作台显示节点配置（定时：Cron、任务文字、时区；监听：最小触发间隔与进程状态）以及所属流程与实例的标识与时间，可直接打开实例、运行实例或停止实例；支持对涉及实例批量运行 / 停止。
- **定时节点**：Cron 表达式支持 6 段（秒 分 时 日 月 周，精确到秒）并兼容 5 段（分 时 日 月 周），写法支持 `*`、`N`、`a-b`、`*/n`、`a-b/n` 与逗号列表，按宿主本地时区匹配。
- **监听节点**：常驻一个 ESM JS 进程（宿主 Node 运行时），stdout 每一行是一个事件；以 `[ready]` 开头的行只记状态不触发；`minIntervalMs`（默认 500 ms）内的连发事件合并为最新一条，队列最多 5 条；事件串行执行，上一次没跑完不会开下一次。
- **常驻运行时**：当被运行的实例快照里含定时 / 监听节点时，实例保持运行态并启动这些节点的常驻运行时（定时器与监听子进程），持续生效直到人工「停止实例」；宿主重启会中断，遗留的运行中实例会被标记为失败。运行时注册表在进程内存中，面板按实际注册表显示「运行时已启动」或「实例运行中（节点未激活）」。

## 运行记录

- **记录内容**：每次运行的流程名称、状态、来源、开始时间、耗时、节点数与逐节点状态 / 输出 / 错误，以及最终输出；磁盘上保留 30 天 / 200 条。
- **来源与类型**：来源区分定时、监听、手动；运行记录还会区分「试运行」与「实例运行」。
- **列表**：搜索流程名称 / 运行 ID / 实例 ID，来源过滤、运行类型过滤、归档过滤（未归档 / 已归档 / 全部），分页、多选，支持批量归档、批量取消归档与批量删除；点击列表项在右侧查看详情（↑ / ↓ 切换）。
- **回放**：可以「在画布中回放」任意一次运行，按当时冻结的流程图还原节点状态与结果，回放不会覆盖正在编辑的画布。

## 执行工作区与运行会话

- 顶栏「工作区」选择器决定这次运行属于哪个工作区，选择结果保存在流程定义的 `executionWorkspaceId` 里，因此导出、导入和实例运行都使用同一个工作区（实例创建时固定，创建后不可修改）。
- 每个工作区对应一个 **DSH 工作流运行会话**（标题为「DSH 工作流运行会话 · <工作区名>」）：第一次在该工作区运行子智能体节点时自动创建，之后复用；如果被归档或不可恢复，下次会新建一个。
- 创建时会补一条一次性引导消息（侧边栏不渲染没有消息的会话，而运行会话不会再产生消息）。
- 子智能体节点作为该会话的子会话执行，因此继承该工作区的目录与沙箱可写边界（宿主的 `startActivation` 忽略 `cwd` 参数，这是指定目录的唯一来源）。

## 数据与存储

所有数据位于 `$DSH_HOME/dsh-workflow/`（`DSH_HOME` 未设置时为 `~/.dsh`）：

| 路径 | 内容 |
| --- | --- |
| `workflows/<id>.json` | 用户保存的流程定义 |
| `instances/<id>.json` | 流程实例（冻结的流程定义快照、节点状态、事件、输入） |
| `runs/<runId>.json` | 单次运行记录（图快照、逐节点结果、最终输出） |
| `settings.json` | 工作区与运行会话绑定、默认工作区 |
| `health.json` | 宿主能力快照：路由清单、脚本运行时会话、模型提供方、工作区、实例统计与一次真实 JS 自检 |
| `presets.json` | developer-mode 预设的用户覆盖（模板、端选项、阶段目录、默认项、allowCustomTemplate） |
| `requests.json` | 最近的路由判定记录（排查 403 用） |
| `listeners.json` / `schedules.json` / `runs.json` | 旧版工作流级触发源的兼容存档 |

## 快速开始

### 兼容性

本版本面向 **DSH 0.2.x**（`package.json` 的 `engines.dsh` 要求 `>=0.2.0-rc.2`），宿主侧依赖：

| 能力 | 使用方式 | 说明 |
| --- | --- | --- |
| 脚本节点 | 宿主 Node 运行时子进程（`node --input-type=module -e`） | 输入走环境变量 `DSH_INPUT`，stdout 即节点结果；不需要额外安装解释器 |
| 子智能体节点 | `ctx.subagents.startActivation` | 0.2.x 移除了旧的 `subagents.start()`，结果以 `delivery: 'caller'` 交回画布 |
| 模型下拉 | `ctx.llm.listProviders()` / `listModels()` | `listProviders()` 在 0.2.x 为同步返回 |
| 侧边栏入口与画布 | `main` + `sidebar.panellist` 插槽 | 不读取宿主侧边栏的 DOM 与类名 |

### 安装

从 npm、本地目录或 Git 仓库安装（包名 `@qgao233/dsh-workflow`）：

```sh
dsh plugin --profile <profile> add @qgao233/dsh-workflow
dsh plugin --profile <profile> add /path/to/dsh-workflow
dsh plugin --profile <profile> add git+https://github.com/qgao233/dsh-workflow.git
```

如果在 DeepSeek Harness 源码目录中运行 DSH，命令前加 `pnpm`，例如 `pnpm dsh plugin --profile <profile> add @qgao233/dsh-workflow`。安装完成后重启 Web UI（`dsh web`，源码运行对应 `pnpm dsh web`）。

### 排障

插件激活时把宿主能力快照写入 `$DSH_HOME/dsh-workflow/health.json`：`selfTest.ok` 表示一次真实的 **ESM JS** 执行是否成功（`selfTest.value.node` 是宿主 Node 版本），`services.script` 记录脚本运行时与硬超时上限，`revision` 是当前加载的插件构建。同样的内容也可通过 `GET /dsh-workflow/health` 获取，脚本节点报错时先看这里。

## 本地开发

```sh
npm install
npm run dev       # 启动独立 Vite 预览
npm run build     # TypeScript 检查 + 客户端打包 + Demo 构建
```

内置示例是 `examples/*.json`（工作流文档），改完直接生效，不需要重新生成代码；新增示例只需加一个 JSON 文件。`lib/` 为构建产物，随源码一起提交。

### 发布（维护者）

发布由 git tag 触发 GitHub Actions（`.github/workflows/release.yml`），通过 npm Trusted Publishing（OIDC）发布，仓库中不保存任何 npm token。

1. 把 `package.json` 的 `version` 更新为新版本（如 `0.1.1`），需要时同步 `src/index.ts` 的 `BUILD_REVISION`，`pnpm build` 后提交；
2. 打附注标签并推送：`git tag -a v0.1.1 -m "v0.1.1"` 与 `git push origin main v0.1.1`；
3. 工作流会校验 npm CLI 版本与 tag / `package.json` 版本一致，安装依赖并构建，然后执行 `npm publish`（OIDC，自动带 provenance），并创建同名 GitHub Release。

前置配置：在 npm 包页面 Settings → Trusted publishing 添加 GitHub Actions 信任发布者（Organization or user `qgao233`、Repository `dsh-workflow`、Workflow filename `release.yml`、Environment 留空、勾选 Allow npm publish）。信任配置挂在已存在的包上，因此首个版本需由维护者本地手动发布一次以创建包记录，之后才能配置并改用 OIDC。

## 许可证

本项目基于 [MIT License](./LICENSE) 开源。
