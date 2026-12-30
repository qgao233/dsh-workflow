# Workflow Instance 层设计确认稿

> 状态：设计确认稿（待实施）
>
> 前置说明：本文档描述「流程实例（Instance）」层的设计与实施方案，**实施顺序先于 [`02-review-gate-workflow-design.md`](./02-review-gate-workflow-design.md) 与 [`03-builtin-workflow-design.md`](./03-builtin-workflow-design.md)**。对话节点、审批节点、蓝图、预审/人确认、返工轮次等能力都要挂在这一层的实例运行态之下；本轮只输出文档，暂不改代码。

## 1. 背景：为什么需要 Instance 层

现状（当前已实现代码）：

- 工作流定义保存在 `workflows/<id>.json`；每次执行生成一条 run 记录 `runs/<runId>.json`，包含本次图快照与节点结果，可回放；
- 但**没有工作流实例（Instance）抽象**：
  - 手动运行在前端画布内逐节点驱动，节点结果写回 `node.data.lastRun`，同一画布不适合跑多个在途运行；
  - 定时任务锁是 per schedule id（`schedulesInFlight`），不是流程级；
  - 监听节点事件串行是 per 监听节点；
  - 没有 `instanceId`、没有"等待人工—恢复推进"的状态机；
  - 运行态与工作流定义/画布状态耦合，多个运行会互相覆盖展示或无法独立存在；
  - 定时任务保存的是当时 doc 快照，但没有实例级定义快照与在途实例列表。

即将实施的对话/审批工作流需要：**同一流程定义可同时发起多条实例**，每条实例独立拥有会话绑定、节点级蓝图、评审轮次、预审/人确认、资源值与反馈历史；因此先建立 Instance 层。

## 2. 定位与原则

**Instance（流程实例）= 一条工作流定义的一次具体运行。**

原则：

1. **定义与运行分离**：实例创建时冻结流程定义快照（`definitionSnapshot`）；之后修改画布/工作流不影响已创建实例。
2. **运行态按实例隔离**：所有节点运行态都挂在 `instance.nodeStates[nodeId]` 下，而不是全局或画布 store；同一流程可并存多条实例。
3. **统一触发入口**：手动发起、定时、监听、未来 webhook 都统一走「创建实例」；每次触发产生一条独立实例。
4. **持久化与可恢复**：实例状态写入磁盘；等待人工的实例可跨宿主重启恢复；自动步骤中断有明确失败/恢复策略。
5. **模型上统一，实施上兼容**：最终一切执行都以 Instance 为唯一执行单元；实施分两步——先建立 Instance 引擎并接入新流程（含对话/审批节点的流程必走实例），旧的纯自动工作流暂时保留现有同步 run 路径（或通过开关/按节点类型分流），后续再逐步统一迁移。
6. **幂等与串行**：对同一实例的状态变更按实例串行化；人工动作带 `requestId`/预期版本，重复或过期请求被拒绝并返回最新状态。

## 3. 数据模型

### 3.1 WorkflowInstance

```ts
type InstanceStatus =
  | 'running'          // 有自动步骤在执行，或等待引擎推进
  | 'waiting'          // 等待人工：会话工作 / 确认蓝图 / 确认评审 / 补充资源 等
  | 'succeeded'
  | 'failed'
  | 'cancelled'

type NodeInstanceStatus =
  | 'pending'
  | 'working'             // 对话节点：用户/Agent 正在会话中工作
  | 'in_review'           // 审批节点：Agent 预审完成，待人工确认
  | 'changes_requested'   // 被打回，等待返工
  | 'approved'
  | 'failed'
  | 'skipped'

type InstanceTrigger = 'manual' | 'schedule' | 'listen' | 'webhook'

type WorkflowInstance = {
  id: string                           // inst-<time36>-<rand>
  workflowId?: string                  // 来源工作流（内置流程可为内置 id）
  workflowName: string
  definitionSnapshot: WorkflowDocument // 创建时冻结的定义（含节点默认 presetId 等）
  trigger: InstanceTrigger
  sourceRef?: {
    scheduleId?: string
    listenerNodeId?: string
    event?: string
    requestId?: string
  }
  workspaceId: string | null           // 创建时固定（含会话节点的实例必须确定；之后不可在实例内切换）
  input?: unknown
  createdBy?: string                   // 现阶段本地用户；预留后续宿主身份
  createdAt: string
  updatedAt: string
  revision: number                     // 每次状态变更 +1（乐观并发/幂等用）
  status: InstanceStatus
  currentNodeIds: string[]             // 当前 frontier（并行分支时可有多个）
  nodeStates: Record<string, NodeInstanceState>
  events: InstanceEvent[]              // 审计/时间线（也可独立 events 文件）
}

type NodeInstanceState = {
  status: NodeInstanceStatus
  // —— 以下为对话/审批节点在 review-gate 阶段使用的扩展字段（Instance 层预留结构）——
  conversations?: Array<{
    sessionId: string
    title: string
    presetId: string                  // 会话实际记录的预设（基础预设或派生预设）
    source: 'created' | 'existing'
    workspaceId: string
    includeInSummary?: boolean
    presetApplied?: 'full' | 'base-only' // 已有会话未应用宿主组成覆盖时记 base-only（见 02 文档 14.12）
  }>
  activeConversationId?: string | null
  effectivePresetConfig?: Record<string, unknown> // 节点生效的预设默认项（defaults ⊕ presetOverrides）快照
  derivedPresetId?: string            // 若存在宿主组成覆盖时的派生预设 id（如 developer-mode~<hash>）
  blueprint?: ProjectBlueprint         // 对话节点节点级蓝图
  blueprintHistory?: ProjectBlueprint[] // 每次冻结/改版的蓝图历史快照（供历史版本展示）
  preReview?: ReviewResult             // 审批节点 Agent 预审
  confirmation?: {
    confirmedBy: 'user'
    confirmedAt: string
    verdict: 'pass' | 'revise'
    comment?: string
  }
  rounds?: ReviewRound[]
  resourceValues?: Record<string, string>
  resourceMissing?: string[]
  feedback?: string                    // 最近一次被打回的意见
  lastRunId?: string                   // 关联的自动节点执行记录
  error?: string
}

type InstanceEvent = {
  seq: number
  at: string
  type: string                         // instance/created, node/started, review/preReview, review/confirmed,
                                       // blueprint/confirmed, resource/provided, feedback/injected,
                                       // instance/succeeded, instance/failed, instance/cancelled ...
  nodeId?: string
  data?: Record<string, unknown>
}
```

说明：

- `definitionSnapshot` 是整份流程文档深拷贝；后续编辑/另存不影响实例；
- `workspaceId` 在创建时固定：含对话/审批节点（需要会话）的实例必须在创建时确定工作区；纯自动节点可为空（沿用宿主默认）；
- `revision` 用于动作校验（请求附带期望 revision，落后则返回 409 + 最新状态）。

### 3.2 与现有 RunFile 的关系

- 保留 `runs/<runId>.json` 作为自动节点执行/调试记录；
- `RunFile` 预留可选字段 `instanceId?`、`nodeId?`，便于从实例追溯其自动步骤执行日志，也便于后续统一迁移；
- 旧有纯自动工作流的 run 记录继续可读/可回放；
- 未来可把一次性自动执行也视为「无人工节点的实例」，统一到一个执行模型。

## 4. 实例生命周期与状态机

### 4.1 实例级状态

```
创建实例（created, 冻结定义快照, 固定 workspaceId/input/trigger）
        │
        ▼
    running（引擎推进自动节点 / 初始化入口节点）
        │
        ├─ 进入需要人工的节点（chat / review 等待确认等） → waiting
        ├─ 所有路径完成且无失败 → succeeded
        ├─ 不可恢复的自动节点失败（onError=stop 且无后续）→ failed
        └─ 用户取消 / 超时终止 → cancelled
```

- `waiting` 是正常状态（可能持续较久），表示等待用户操作；
- 引擎每次被动作唤醒后重新计算 `currentNodeIds` 与 `status`。

### 4.2 节点级状态迁移（含 review-gate 预留）

```
对话节点 chat:
  pending → working（用户进入工作台开始会话）
          → (提交评审) → 引擎进入下游
          → changes_requested（被打回，反馈注入会话）
          → working（继续修改）→ (再次提交) → ...

审批节点 review:
  pending → (Agent 预审) → in_review → (人确认 pass) → approved → 下游
                                   └→ (人确认 revise) → 上游节点 changes_requested（round+1）

自动节点（agent/code/if/switch/loop/while 等）:
  pending → 引擎执行 → 完成后按边推进或 failed
```

## 5. 执行与推进引擎

建议新增宿主侧 `instance` 模块（不继续堆在 `src/index.ts` 单文件），职责：

1. **创建实例** `createInstance({ workflowId?, doc, input, trigger, sourceRef, workspaceId })`
   - 解析定义（workflowId → 保存的文档或内置示例；或直接传 doc）；
   - 深拷贝为 `definitionSnapshot`；
   - 初始化入口节点状态与 `currentNodeIds`；
   - 落盘并记录 `instance/created` 事件。
2. **推进** `advanceInstance(instanceId)`
   - 按当前节点类型分派：
     - 自动节点：调用现有图执行能力（可复用 `runDocumentGraph` 的节点执行逻辑或拆出节点级执行函数），执行结果写入节点状态并产出 `RunFile`（带 `instanceId`/`nodeId`）；
     - 条件/循环：按现有语义决定后继；
     - 对话节点：置 `working`/`waiting`，等待用户在该实例节点的会话工作台操作；
     - 审批节点：执行 Agent 预审（复用 `delegateToSubagent` 逻辑）→ 置 `in_review`，等待人确认；
   - 更新 `currentNodeIds`、`status`、`revision`、`updatedAt`，追加事件并落盘；
   - 无后继且所有可达路径结束 → `succeeded`。
3. **人工动作**（后续 review-gate 提供具体动作，Instance 层提供通用动作处理骨架）：
   - `submit-node`（对话节点提交评审）
   - `confirm-review`（审批节点人确认 pass/revise，需带预审结果与 comment）
   - `confirm-blueprint` / `provide-resources`
   - `cancel-instance`
   - `debug-run`（设计器试运行，不创建实例，保留现有行为）
4. **并发控制**：同一实例的所有变更通过实例级串行队列（内存 `Map<instanceId, Promise>`）；写文件使用临时文件 + rename 原子替换；
5. **崩溃恢复**：宿主启动时扫描 `instances/`：
   - 终态（succeeded/failed/cancelled）不处理；
   - `waiting` 实例保留等待，校验会话绑定/预设有效性；
   - `running` 中若存在执行中的自动步骤，标记为 `failed`（error 说明被中断）或按策略自动重试（默认标记失败，等待用户重跑/取消，避免重复副作用）。

## 6. 触发源集成与并发策略（已确认）

### 6.1 手动发起

- 顶栏「▶ 运行」改为**发起实例**：每次点击创建一个新实例并打开实例工作台/实例详情；同一流程可重复发起多条；
- 画布编辑保持纯净：不再把运行结果写回画布节点的 `lastRun` 作为正式运行态（试运行结果仅本地调试展示）；
- 保留「试运行/调试」能力（原画布内就地逐节点运行）：用于设计阶段快速验证，不创建实例（可选写一条 debug run 记录）。

### 6.2 定时触发

- 每次 cron 到点 → **创建一条新实例**（`trigger: 'schedule'`，`sourceRef.scheduleId`），实例冻结定义快照；
- 不再因为“同一定时任务上一次没跑完”而 skip 整个任务；**默认允许同一定时任务/同一流程并存多条实例**；
- 提供可选的并发上限配置（如每个 schedule 的 `maxConcurrent`），默认不限制；若配置了上限且已达上限，本次触发可记录跳过事件或创建为等待调度状态（细化时定）。

### 6.3 监听触发

- 每个触发事件 → 创建一条新实例（`trigger: 'listen'`，`sourceRef.listenerNodeId` + `event`）；
- 保留现有监听节点的事件合并/队列与日志策略（触发节奏不变）；
- 默认允许同一流程并存多条实例；可配置并发上限（可选，默认不限）。

### 6.4 未来触发源

- Webhook / 外部 API：统一调用创建实例接口（`trigger: 'webhook'`）。

### 6.5 工作区固定

- 实例创建时固定 `workspaceId`（来自流程文档/发起时顶栏选择）；实例内不可切换；
- 含对话/审批节点的流程在创建实例前必须能确定工作区（未选择时提示选择）。

## 7. 权限、保留与清理（已确认）

- **权限**：当前为本地单用户，实例默认全部可见；模型预留 `workspaceId`、`createdBy` 字段，后续接入宿主身份后可加过滤/权限；
- **保留策略**：
  - 活跃实例（running / waiting）**永不被清理**；
  - 终态实例（succeeded / failed / cancelled）默认沿用现有 runs 的思路：保留 30 天 / 最近 200 条（可在后续做成独立可配置项）；清理只针对终态实例及其审计事件；
  - 清理动作不应删除外部会话（DSH 会话由宿主管理）。

## 8. 存储布局建议

在 `$DSH_HOME/dsh-workflow/` 下新增：

```
instances/<instanceId>.json       # 实例文档（含 definitionSnapshot、nodeStates、events）
```

- 列表可通过扫描目录 + 摘要生成（与现有 runs/workflows 的模式一致），量变大后再加索引文件；
- 每个实例单文件写入 + 原子替换；避免全局大 JSON 的并发写覆盖；
- `events` 初期内嵌实例文件（长度可控），后续可拆分 `<instanceId>.events.jsonl`。

## 9. API 路由草图（新增，前缀沿用 `/dsh-workflow`）

```
POST /dsh-workflow/instances            创建实例
  body: { workflowId?: string, doc?: WorkflowDocument, input?: unknown,
          workspaceId?: string, trigger?: 'manual'|'webhook', requestId?: string }
  → { ok: true, instanceId, instance }

POST /dsh-workflow/instances/list       实例列表
  body: { workflowId?: string, status?: InstanceStatus[], trigger?: InstanceTrigger,
          limit?: number, cursor?: string, search?: string }
  → { instances: InstanceSummary[] }

POST /dsh-workflow/instances/detail     实例详情
  body: { instanceId: string }
  → { instance: WorkflowInstance }

POST /dsh-workflow/instances/action     人工/控制动作（实例层通用骨架）
  body: { instanceId: string, nodeId?: string, action: string,
          expectedRevision?: number, requestId?: string, payload?: unknown }
  → { ok: true, instance } | 409（版本冲突/状态不允许）

POST /dsh-workflow/instances/cancel     取消实例（或并入 action）
```

说明：
- 后续 review-gate 的 `submit-review`、`confirm-review`、`confirm-blueprint`、`provide-resources` 均走 `instances/action`（action 名称扩展）；
- `debug-run` 继续使用现有前端/后端运行路径，不创建实例；
- 已有的 `/workflow*`、`/runs`、`/schedules`、`/listeners` 等路由保留，触发类路由按阶段改造为创建实例。

## 10. UI 重构

Instance 层带来的不是“加个标签页”，而是需要把现有单页画布编辑器重构为可同时承载「设计流程」「管理多条实例」「在实例内协作/审批」的应用壳。

### 10.1 设计目标与原则

- **设计与运行彻底分离**：设计器只编辑流程定义；实例页承载全部运行态；运行态不再写回画布节点/canvas store（试运行调试态除外）。
- **单一入口 + 面板内导航**：仍由 DSH 侧边栏的一个「DSH 工作流」入口打开主面板；主面板内部使用左侧导航组织多页面，窄面板时折叠为图标导航。
- **实例为中心**：实例列表/实例详情是日常主要工作区；设计器通过工作流列表进入。
- **状态解耦**：画布定义 store、实例查询/状态、视图导航状态分离，组件按页面与工作台拆分。

### 10.2 信息架构与导航

```
┌──────────────────────────────────────────────────────────────┐
│ App Shell：产品名 | 全局工作区选择 | 帮助 |（后续：通知/用户）  │
├──────────┬───────────────────────────────────────────────────┤
│ 左侧导航  │ 主内容区                                            │
│          │                                                   │
│ 工作流    │  工作流列表 / 工作流设计器（画布）                  │
│ 实例      │  实例列表 / 实例详情（流程图 + 节点工作台 + 时间线）  │
│ 自动化    │  定时任务 / 监听 / 旧运行记录                        │
│ 预设      │  预设与模板管理（后期 Phase 3）                    │
└──────────┴───────────────────────────────────────────────────┘
```

- **左侧导航**（一级页面）：工作流 / 实例 / 自动化 / 预设（后期）；窄面板（如宽度不足）自动折叠为图标 + tooltip，可手动展开/收起；
- **App Shell 顶栏**：产品名、全局工作区选择器（默认工作区，发起实例/创建会话时使用）、帮助入口（打开现有 HelpDoc）；
- **默认落地页**：首次打开进入「实例」列表；之后记住上次所处页面（本地持久化：一级页面 + workflowId/instanceId），刷新后恢复；
- 实例列表为空时给出空状态与行动按钮（去工作流选择/发起实例）。

### 10.3 工作流（设计）视图

- **工作流列表页**：已保存工作流（最近更新排序）+ 内置示例（标记「内置」只读）；支持搜索、新建、导入、打开、重命名、删除、另存为/复制；点击行进入设计器；
- **工作流设计器页**（现有画布重构）：
  - 顶栏只保留定义操作：工作流名、保存、另存为、导入、导出、**▶ 发起实例**（主操作）、返回列表；原有「退出 DSH 工作流」保留；
  - **试运行**：作为主操作旁的次级按钮（或在更多操作菜单），点击后进入试运行/调试模式：沿用原画布内逐节点执行，不创建实例、不写 `runs/`；画布顶部显示持续可见的「调试结果/试运行中」横幅与“退出调试”，结果仅本地展示；
  - 节点面板 / 工作流库（抽屉）/ Inspector 保留，Inspector 仅做节点静态配置（含对话/审批节点的预设默认项覆盖等）；
  - 移除画布内正式运行与 `viewingRun` 回放缓冲（旧 run 回放统一放「自动化 → 旧运行记录」或实例时间线）；
  - 定时/监听入口从设计器顶栏移除，统一放「自动化」页。

### 10.4 发起实例流程

- 入口：工作流设计器/列表页的「▶ 发起实例」；
- 弹窗/侧边抽屉确认内容：
  - 流程（当前定义快照名称，不可在此修改定义）；
  - 工作区（含对话/审批节点的流程必选，默认取全局工作区选择；实例创建后固定）；
  - 初始输入（可选，文本/JSON）；
  - 确认按钮「创建实例」；
- 创建成功后自动跳转到该实例详情页，并提供「再发起一个」快捷入口；支持连续创建多条独立实例。

### 10.5 实例列表页

- 顶部：搜索框、流程过滤、状态过滤、触发来源过滤、时间范围过滤、「发起实例」；
- 列表展示（`InstanceSummary`）：实例标题（流程名 #短码）、流程名、状态、触发来源（手动/定时/监听/webhook）、当前节点、创建时间、更新时间；
- 排序：创建时间倒序；分页（游标 `nextCursor` 加载更多）；
- 操作：行点击打开详情；行内/菜单支持取消（非终态实例）；
- 状态可视化：状态 chip（running / waiting / succeeded / failed / cancelled），等待中的实例突出显示原因（当前节点/待确认/待提供资源）；
- 加载/错误/空状态完整。

### 10.6 实例详情页

布局：实例头 + 左侧主区/右侧上下文面板（窄面板自动折叠右侧面板，支持专注模式）。

```
┌ 实例头：标题 #短码 | 状态 | 触发源 | 时间 | 取消 | 返回列表 ┐
├────────────────────────────────┬───────────────────────┤
│ 只读流程视图（React Flow）        │ 右侧上下文面板          │
│ - 节点状态徽标/当前节点高亮        │ 默认：实例概览 + 时间线 │
│ - 点击节点进入节点工作台           │ 选中节点：节点工作台     │
│ - 不可拖拽/连线/编辑               │ （可折叠/专注模式）     │
└────────────────────────────────┴───────────────────────┘
```

- **实例头**：标题、状态、工作区、触发源及来源引用（如 schedule/listener 名）、创建/更新时间、取消按钮（非终态）、返回列表；
- **只读流程视图**：节点/边来自 `instance.definitionSnapshot`，状态来自 `instance.nodeStates`；复用画布/节点展示组件但禁用拖拽/连线/删除/Inspector 编辑；显示当前可达路径、节点状态（待处理/进行中/待评审/待确认/需返工/已通过/失败/跳过）；点击节点在右侧打开该节点的实例节点工作台；
- **右侧上下文面板**：
  - 未选中节点时：实例概览（当前 frontier、等待原因、蓝图/资源/评审摘要）+ 事件时间线；
  - 选中节点时：节点工作台（按节点类型切换，内容在 02 阶段填满）：
    - 对话节点：会话卡片列表（新建/选择已有/切换、预设显示与已覆盖标记、参与汇总勾选、摘要/状态、**在 DSH 中打开**）、蓝图卡片（草稿/待确认/冻结、确认/改版）、提交评审按钮、当前状态与反馈；
    - 审批节点：上游产出摘要/蓝图快照、Agent 预审结果（verdict/issues）、人确认操作区（通过/打回 + 意见）、资源要求获取表单与进度、评审轮次历史；
    - 通用：节点错误信息、事件列表、按能力的重试/取消入口；
  - **会话交互策略**：若宿主暂不能嵌入会话 UI，节点工作台以「会话卡片列表 + 摘要/状态 + 在 DSH 中打开」承载，聊天本体仍在 DSH 会话；预留后续嵌入宿主会话组件的扩展位；
- **专注模式**：隐藏/折叠左侧流程图，只保留节点工作台并展示当前节点面包屑（如 `对话节点 A › 审批节点 B`）以适配窄面板与深度操作；
- **事件时间线**：按 `InstanceEvent` 展示创建、推进、蓝图确认、预审、人确认、打回注入、资源提供、终态等事件（时间、节点、摘要）。

### 10.7 自动化页（定时 / 监听）

- 升级为左侧导航的一级页面「自动化」，下分子页签：**定时任务 / 监听 / 旧运行记录**；
- 现有 ScheduleBoard（定时任务板）与监听板从画布浮层迁移到此页面，交互保持（运行一次/结束/恢复/删除/查看日志等）；
- 新实例模式下，每个 schedule/listener 的触发结果展示为对应实例链接（点击跳转实例详情）；
- 并发上限配置输入框（`maxConcurrent`）可后续在定时任务编辑/监听节点配置处补充（数据结构见第 15 节）；
- **旧运行记录**：现有 `runs/` 历史（含旧手动/定时/监听 run 及旧的手动回放）在此处保留只读查看/回放入口，兼容迁移期历史数据。

### 10.8 预设页（后期 Phase 3）

- 左侧导航「预设」：预设与模板管理（完整模板 + 端选项池 + 完整资源清单、`defaults`/`overridable` 声明编辑、自定义开关、派生预设管理等），对应 02/03 后续阶段。

### 10.9 状态与组件重构

| 现有 | 改造后 |
| --- | --- |
| `store/canvas.ts`（定义 + 运行态 + 回放缓冲） | **设计器 store**（仅定义/编辑/选中/试运行调试态）；**实例 store/查询层**（实例列表/详情/动作/刷新）；**导航状态**（一级页面、当前 workflowId/instanceId、选中节点，持久化上次页面） |
| `components/Canvas.tsx` | 拆为 `WorkflowDesignerView`（设计器容器）与可复用的 `WorkflowGraph`（模式 `'design'` / `'instance-readonly'`，注入节点状态）；原运行驱动逻辑移到“试运行”模块 |
| `components/Toolbar.tsx` | 拆分：`DesignerTopbar`（定义操作 + 发起实例 + 试运行 + 保存导出）与实例页头；全局工作区选择移到 App Shell / 发起实例弹窗 |
| `NodePalette` / `WorkflowLibrary` / `Inspector` | 保留；`WorkflowLibrary` 可作为工作流列表页或设计器抽屉；Inspector 仅设计态；节点工作台另建 |
| `ScheduleBoard` | 从画布浮层升级为「自动化」页面（定时/监听/旧运行记录子页签） |
| 新增组件 | `AppShell`（左导航/顶栏）、`WorkflowListView`、`WorkflowDesignerView`、`WorkflowGraph`、`LaunchInstanceDialog`、`InstanceListView`、`InstanceDetailView`、`InstanceHeader`、`InstanceGraphView`、`InstanceContextPanel`、`InstanceNodeWorkbench`（会话/蓝图/预审确认/资源子面板）、`InstanceTimeline`、全局确认/提示/Toast 组件 |
| 数据获取 | 实例数据全部走 `/dsh-workflow/instances/*`；动作后重新拉取详情/列表；MVP 进入页面/点刷新按钮刷新（后续可加轮询）；不写入 canvas store |

### 10.10 兼容与迁移 UI

- 正式运行统一走「发起实例」；原画布内运行保留为「试运行」，带调试横幅、不建实例不写 run；
- 旧 `runs/` 记录在「自动化 → 旧运行记录」保留只读查看/回放，不丢失历史；
- 现有工作流/示例在工作流列表正常打开；新内置流程（03 文档）以实例方式发起；
- 实例详情只读视图与设计画布共享节点/图形组件，避免两套视觉漂移。

### 10.11 响应式与可用性

- 面板较窄时：左侧导航折叠为图标；实例详情右侧面板自动收起/抽屉化，流程视图与工作台可切换专注模式；
- 所有加载/错误/空状态有明确文案；动作按钮在进行中禁用并显示进度；关键动作（取消实例、删除等）需确认；
- 保持现有主题 token 体系（全部颜色/字体跟随宿主），新增页面与组件复用同一套 `--wf-*` token 与基础样式规范。

## 11. 兼容与迁移策略

1. **现有纯自动工作流**（无 chat/review 节点）：
   - 第一阶段保留现有同步 `runDocumentGraph` / 前端手动执行路径与 schedule/listen 行为（或按开关切换），不破坏已有功能与历史；
   - 新 Instance 引擎先承接新流程类型（review-gate 文档中的对话/审批节点），随后逐步把旧自动流程接入为「自动推进的实例」（创建后直接运行至终态），最后下线旧路径。
2. **现有 run 记录**：保持读取/回放兼容；新实例的自动节点执行记录可选写 run 并带 `instanceId`/`nodeId`；
3. **内置示例**：现有内置示例继续按旧路径可运行/可试跑；新的内置流程（见 [`03-builtin-workflow-design.md`](./03-builtin-workflow-design.md)）以实例方式发起；
4. **数据目录**：继续在 `$DSH_HOME/dsh-workflow/` 下；旧数据（workflows/runs/schedules/listeners/settings）无需迁移。

## 12. 与 review-gate 文档的关系

[`02-review-gate-workflow-design.md`](./02-review-gate-workflow-design.md) 描述对话节点、审批节点、预设、蓝图、预审/人确认、资源要求等通用业务能力，[`03-builtin-workflow-design.md`](./03-builtin-workflow-design.md) 描述基于这些能力的内置流程；**这些能力全部构建在本文档的 Instance 层之上**：

- 其原 `runtimeByNode[nodeId]` 运行态改为 `instance.nodeStates[nodeId]`（按 `instanceId` 隔离）；
- 每个实例拥有独立的会话绑定、节点级蓝图、评审轮次、预审/确认与资源值；
- 请求路由走 `/dsh-workflow/instances/*`（含 `instances/action`）；
- 其实施阶段排期在本文档全部阶段之后（Instance 层先落地）。

## 13. 实施阶段建议（Instance 层）

### Phase I-0：模型、存储与 UI 基础重构

- 新增 Instance / NodeInstanceState / InstanceEvent 类型与序列化；
- 实现实例存储（创建/读取/列表/原子写/实例级串行队列）；
- 健康检查/诊断补充实例目录状态；
- UI：AppShell + 左侧导航骨架（工作流/实例/自动化/预设占位）、视图导航状态（持久化上次页面）、设计器 store 仅保留定义与试运行；工作流列表页/设计器拆分（现有功能不回归）、试运行调试横幅。

### Phase I-1：实例引擎与手动发起（MVP UI）

- 实现 `createInstance`、`advanceInstance`、`cancel` 等基础动作；
- 复用现有自动节点执行能力，支持自动节点链路的推进与终态判定；
- 顶栏「▶ 发起实例」→ 发起实例弹窗 → 实例详情；保留「试运行」调试；
- UI：实例列表页（搜索/过滤/分页/取消）、实例详情页（实例头、只读流程视图、概览、事件时间线）、兼容旧 run 回放入口基础；
- API 路由 `/instances`、`/instances/list`、`/instances/detail`、`/instances/action`。

### Phase I-2：触发源与运行保障（含自动化页）

- 定时任务每次触发创建实例（含可选并发上限配置、默认不限）；
- 监听事件每次触发创建实例（保留事件合并/队列策略）；
- 崩溃恢复策略、终态保留/清理（30 天 / 200 条，活跃不清理）；
- 幂等（requestId/expectedRevision）、409 冲突处理；
- UI：自动化页（定时任务 / 监听 / 旧运行记录）从画布浮层迁移；触发结果链接到实例；错误/限流/并发提示；旧 run 只读回放；
- 旧自动工作流兼容开关/迁移准备。

### Phase I-3：为 review-gate 预留扩展点（工作台框架）

- 节点状态扩展字段（conversations/blueprint/preReview/confirmation/rounds/resourceValues/feedback）；
- `instances/action` 动作分发骨架（submit/confirm/provide 等）；
- UI：实例详情右侧上下文面板/节点工作台框架（会话卡片列表占位、蓝图/预审/确认/资源子面板占位、专注模式）、事件类型约定与展示组件。

### 后续：review-gate 阶段

按 [`02-review-gate-workflow-design.md`](./02-review-gate-workflow-design.md) 的 Phase 0/1/2/3 实施，之后再按 [`03-builtin-workflow-design.md`](./03-builtin-workflow-design.md) 的 Phase B-0～B-2 实施内置流程；两者均排在 Instance 层 I-0～I-3 之后。

## 14. 已确认决策

1. **实施顺序与定位**：Instance 层作为独立前置层先实施；`02-review-gate-workflow-design.md` 的通用业务能力与 `03-builtin-workflow-design.md` 的内置流程均挂在其上。
2. **统一方向 + 分步实施**：模型以 Instance 为唯一执行单元设计；实施上先承接含对话/审批节点的流程，旧纯自动工作流暂保留现有同步 run 路径（可开关/按类型分流），后续统一迁移。
3. **定时/监听并发**：每次触发创建独立实例，默认允许同一任务/同一流程并存多条实例；提供可选的并发上限配置（默认不限制）。监听保留现有事件合并/队列策略。
4. **手动运行**：顶栏「▶ 运行」改为创建并打开新实例；原画布内就地运行保留为「试运行/调试」。
5. **权限可见性**：本地单用户默认全可见；预留 `workspaceId`、`createdBy` 字段。
6. **保留清理**：活跃实例不清理；终态实例默认保留 30 天 / 200 条（可后续独立配置）。
7. **工作区**：实例创建时固定 `workspaceId`，实例内不可切换；含对话/审批节点的实例创建前必须确定工作区。
8. **定义快照**：实例创建时冻结整份定义快照；后续编辑不影响已创建实例。
9. **UI 信息架构**：单一侧边栏入口 + 面板内左侧导航（工作流/实例/自动化/预设）；默认落地页为实例列表并记住上次页面；实例详情采用「只读流程图 + 右侧可折叠上下文面板/节点工作台」并可切换专注模式；会话交互采用「会话卡片列表 + 摘要/状态 + 在 DSH 中打开」（预留嵌入扩展）；定时/监听升级为独立「自动化」页（含旧运行记录）；「试运行」为次级按钮 + 调试横幅；运行态不写回设计器 store。

## 15. 实施前细化决策（已确认）

1. **实例 ID 与展示标题**
   - ID 格式：`inst-<base36 时间戳>-<6 位随机>`（与现有 run id 风格一致，可排序、唯一）；
   - 展示标题：`<流程名> #<id 尾 6 位>`，列表另显示创建时间/状态；不单独做用户自定义实例名（后续可加）。

2. **实例列表分页、搜索与过滤**
   - `instances/list` 请求字段：`workflowId?`、`status?`（单个或数组）、`trigger?`、`search?`（匹配实例 title/短号码、workflowName、当前节点 label）、`from?`/`to?`（ISO 时间，按 createdAt 过滤）、`limit`（默认 50，最大 200）、`cursor?`（不透明游标）；
   - 排序：`createdAt` 降序、`id` 降序；响应：`{ instances: InstanceSummary[], nextCursor?: string }`；
   - `InstanceSummary` 字段：`id`、`title`、`workflowId?`、`workflowName`、`status`、`trigger`、`sourceRef?`、`currentNodeIds`、`createdAt`、`updatedAt`、`revision`。

3. **`InstanceEvent` 事件类型与载荷**
   - 公共外层：`{ seq: number(从 1 递增), at: string, type: string, nodeId?: string, data?: Record<string, unknown> }`；
   - 事件类型与精简载荷：
     - `instance/created`：`{ trigger, sourceRef?, workflowId?, workflowName }`
     - `node/started`：`{ kind }`
     - `node/completed`：`{ kind, status, durationMs?, runId? }`
     - `node/failed`：`{ kind, error }`
     - `chat/submitted`：`{ summarySessionIds: string[] }`
     - `review/pre_reviewed`：`{ verdict, summary, issueCount, blueprintRevision? }`（完整 `preReview` 存 `nodeStates[nodeId]`）
     - `review/confirmed`：`{ verdict, confirmedBy, comment? }`
     - `feedback/injected`：`{ reviewNodeId, targetNodeId, round, summary? }`
     - `blueprint/confirmed`：`{ revision, templateId?, source, action: 'confirm' | 'revise' }`
     - `resource/provided`：`{ keys: string[] }`
     - `instance/succeeded` / `instance/failed`（`{ error }`）/ `instance/cancelled`（`{ by?, reason? }`）
     - `instance/status_changed`（可选，记录大状态变化 `{ from, to }`）
   - 事件文本/敏感值不写入事件（密钥只写 key，不写 value）。

4. **实例级锁与文件原子写**
   - 进程内 per-instance mutex：`Map<instanceId, Promise<void>>` 串联队列，所有修改经过 `withInstanceLock(instanceId, fn)`；锁覆盖整个动作/推进一步（包含外部自动调用），同一实例动作串行，不同实例互不阻塞；
   - 写入：先写入同目录临时文件 `instances/.tmp-<instanceId>-<rand>.json`，再 `renameSync` 原子替换为 `instances/<instanceId>.json`；每次状态变更后落盘；
   - 默认假设单宿主进程（DSH 单进程）；后续若需多进程再加文件锁。

5. **崩溃恢复时 `running` 实例的默认处理**
   - 默认**不自动重试**，避免重复副作用；启动扫描时将非终态且存在未完成自动步骤的 `running` 实例标记为 `failed`；
   - 记录事件 `instance/failed`，错误文案：`宿主重启导致执行中断，请重新发起实例`；节点状态置 `failed`；
   - `waiting` 实例保持 `waiting` 等待人工，并校验会话绑定/预设仍有效。

6. **定时/监听并发上限配置**
   - 存放：schedule 记录增加可选字段 `maxConcurrent?: number`；监听节点 data 增加可选字段 `maxConcurrent?: string`（数字字符串）；
   - 缺省/空 = 不限制；并发判定：统计目标 scheduleId 或 `(workflowId, listenerNodeId)` 下处于非终态（running/waiting）的实例数，超过上限时**不创建新实例**并记日志/事件（schedule 记录到调度日志；listener 写入监听日志说明被限流跳过），不排队；
   - UI：MVP 先支持 API/数据结构与默认不限，配置输入框后续在定时任务板/监听 Inspector 中补充。

7. **终态清理任务**
   - 常量默认：`INSTANCE_RETENTION_DAYS = 30`、`INSTANCE_RETENTION_RECORDS = 200`（对齐现有 runs 保留策略，后续可做配置项）；
   - 触发时机：宿主启动时 + 实例创建/进入终态时调用 `pruneInstances()`；
   - 规则：活跃实例（running/waiting）永不清理、也不计入 200 条；仅对终态（succeeded/failed/cancelled）按“超过 30 天或超出最近 200 条”删除实例文件（含内嵌事件）；不删除 DSH 会话。

8. **实例详情节点视图与画布节点的复用**
   - 实例运行态不写回设计器 store；实例详情使用**只读实例视图**：节点/边来自 `instance.definitionSnapshot`，状态来自 `instance.nodeStates`；
   - 复用画布/节点展示组件，通过 props 注入只读运行时数据（禁用拖拽/连线/删除，点击节点进入实例节点工作台而非 Inspector 编辑）；设计态与实例态各自注入数据源，避免两套视觉组件漂移。

9. **「试运行/调试」入口与 debug run**
   - 顶栏主操作改为「▶ 发起实例」；「试运行」放在次级入口（运行按钮旁或更多操作菜单）；
   - 试运行沿用现有画布内逐节点执行，**不创建实例、不写入 `runs/` 正式记录**，结果仅在画布本地节点上展示，用于设计期快速验证；正式运行一律通过发起实例并产生实例记录。

10. **`RunFile` 兼容**
    - `RunFile` 新增可选字段 `instanceId?`、`nodeId?`；不迁移旧 run 文件；
    - 所有读取/回放路径对缺失字段保持兼容（旧记录字段为 `undefined`）；`listRuns` 增加可选过滤 `instanceId?`、`nodeId?`；
    - 实例触发的自动节点执行写入 run 时同时带 `instanceId`/`nodeId`，并可从实例 `nodeStates[nodeId].lastRunId` 追溯。
