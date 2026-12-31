# Workflow Instance 层设计确认稿

> 状态：设计确认稿（待实施）
>
> 前置说明：本文档描述「流程实例（Instance）」层的设计与实施方案，**实施顺序先于 [`03-review-gate-workflow-design.md`](./03-review-gate-workflow-design.md) 与 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)**。对话节点、审批节点、蓝图、预审/人确认、返工轮次等能力都要挂在这一层的实例运行态之下；本轮只输出文档，暂不改代码。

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
  | 'idle'             // 未运行：刚创建或已重置，等待用户手动点击「运行」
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
  name: string                         // 用户可自定义的实例名称（不拼接 #id；默认「未命名」重名自动 _1/_2…）
  workflowId?: string                  // 来源工作流（内置流程可为内置 id）
  workflowName: string                 // 结构（工作流）名称，在实例列表与实例画布元数据行展示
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
    presetApplied?: 'full' | 'base-only' // 已有会话未应用宿主组成覆盖时记 base-only（见 03 文档 14.12）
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
  type: string                         // instance/created, instance/renamed, instance/structure_imported,
                                       // instance/data_imported, node/started, node/completed, node/failed,
                                       // review/pre_reviewed, review/confirmed, blueprint/confirmed,
                                       // resource/provided, feedback/injected, instance/succeeded,
                                       // instance/failed, instance/cancelled ...
  nodeId?: string
  data?: Record<string, unknown>
}
```

说明：

- `definitionSnapshot` 是整份流程文档深拷贝；后续编辑/另存不影响实例；
- `workspaceId` 在创建时固定：未显式指定时取插件自带的默认工作区（见 6.6）；含对话/审批节点（需要会话）的实例必须在创建时确定工作区；
- `revision` 用于动作校验（请求附带期望 revision，落后则返回 409 + 最新状态）。

### 3.2 与现有 RunFile 的关系

- 保留 `runs/<runId>.json` 作为自动节点执行/调试记录；
- `RunFile` 预留可选字段 `instanceId?`、`nodeId?`，便于从实例追溯其自动步骤执行日志，也便于后续统一迁移；
- 旧有纯自动工作流的 run 记录继续可读/可回放；
- 未来可把一次性自动执行也视为「无人工节点的实例」，统一到一个执行模型。

## 4. 实例生命周期与状态机

### 4.1 实例级状态

```
创建实例（idle 未运行：冻结定义快照, 固定 workspaceId/input/trigger）
        │  （手动创建 / 定时触发 / 监听触发都只创建 idle 实例）
        │  用户点击实例画布「运行」
        ▼
    running（引擎推进自动节点 / 初始化入口节点）
        │
        ├─ 进入需要人工的节点（chat / review 等待确认等） → waiting
        ├─ 所有路径完成且无失败 → succeeded
        ├─ 不可恢复的自动节点失败（onError=stop 且无后续）→ failed
        ├─ 用户取消 / 超时终止 → cancelled
        └─ 用户重置（非 running）→ idle（清用户手动输入数据与运行数据，保留名称/结构/工作区）
```

- `idle`（未运行）与 `waiting` 均属于非终态（活跃实例）：不参与清理、计入并发上限；
- **运行可重复**：除 `running`（正在执行）与 `waiting`（等待人工处理）外，`idle` / `succeeded` / `failed` / `cancelled` 都可以直接点击「运行」；不需要先重置；重新运行不会修改用户已输入的数据（`input` 与节点级用户输入字段保留），只重写本轮运行结果（节点 status/lastRunId/error 等）并追加事件；
- `waiting` 是正常状态（可能持续较久），表示等待用户操作；
- 重置回到 `idle`：清空用户手动输入的数据（`input` 与节点人工输入字段）及运行数据——`nodeStates` 全部回到 `pending`、`currentNodeIds=[]`、`events` 仅保留 `instance/created`、`input` 删除；保留实例 ID/名称/结构/工作区/来源/创建时间；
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

1. **创建实例** `createInstance({ workflowId?, doc, name?, input, trigger, sourceRef, workspaceId })`
   - 解析定义（workflowId → 保存的文档或内置示例；或直接传 doc）；
   - 解析实例名称：留空为「未命名」，全局重名自动追加 `_1`、`_2`…；
   - 深拷贝为 `definitionSnapshot`（剔除试运行 `lastRun`）；
   - 初始化为 `idle` 状态，节点全部 `pending`、`currentNodeIds=[]`；
   - 落盘并记录 `instance/created` 事件；**创建时不运行流程**。
2. **推进** `advanceInstance(instanceId)`（由 action `run` 触发，仅允许 `idle`）
   - 按当前节点类型分派：
     - 自动节点：调用现有图执行能力（可复用 `runDocumentGraph` 的节点执行逻辑或拆出节点级执行函数），执行结果写入节点状态并产出 `RunFile`（带 `instanceId`/`nodeId`）；
     - 条件/循环：按现有语义决定后继；
     - 对话节点：置 `working`/`waiting`，等待用户在该实例节点的会话工作台操作；
     - 审批节点：执行 Agent 预审（复用 `delegateToSubagent` 逻辑）→ 置 `in_review`，等待人确认；
   - 更新 `currentNodeIds`、`status`、`revision`、`updatedAt`，追加事件并落盘；
   - 无后继且所有可达路径结束 → `succeeded`。
3. **人工动作**（后续 review-gate 提供具体动作，Instance 层提供通用动作处理骨架）：
   - `run`（`running` / `waiting` 拒绝，其余状态（idle/succeeded/failed/cancelled）均可运行或重跑；进入 running 执行自动节点链路，最终 succeeded/failed/waiting；重跑保留用户输入，清除旧错误，追加事件）
   - `reset`（非 running：清空用户手动输入数据与运行数据回到 idle，保留名称/结构/工作区/来源/创建时间）
   - `rename`（payload.name 非空且 ≤120 字符，更新实例名称并记 `instance/renamed`）
   - `cancel` / `cancel-instance`（取消非终态实例；UI 仅对 `running` / `waiting` 显示）
   - `delete`（永久删除实例文件；仅允许 `idle`/`succeeded`/`failed`/`cancelled`，`running`/`waiting` 拒绝；不影响工作流结构与其他实例）
   - `submit-review` / `confirm-review` / `confirm-blueprint` / `provide-resources`（review-gate 阶段业务动作骨架，当前 501）
   - `import`（`/instances/import`：mode = `structure` / `data` / `bundle`，见 15.12）
   - `debug-run`（设计器试运行，不创建实例，保留现有行为）
4. **并发控制**：同一实例的所有变更通过实例级串行队列（内存 `Map<instanceId, Promise>`）；写文件使用临时文件 + rename 原子替换；
5. **崩溃恢复**：宿主启动时扫描 `instances/`：
   - 终态（succeeded/failed/cancelled）不处理；
   - `waiting` 实例保留等待，校验会话绑定/预设有效性；
   - `running` 中若存在执行中的自动步骤，标记为 `failed`（error 说明被中断）或按策略自动重试（默认标记失败，等待用户重跑/取消，避免重复副作用）。

## 6. 触发源集成与并发策略（已确认）

### 6.1 手动创建

- 顶栏「＋ 创建实例」：弹窗确认流程快照、自定义实例名称（可留空）、工作区、初始输入；点击「创建实例」只创建一条 `idle`（未运行）实例并打开实例画布；同一流程可重复创建多条；
- 实例画布顶部「▶ 运行」才真正开始执行该实例；除正在运行（running）与等待人工（waiting）外，任意状态（idle/succeeded/failed/cancelled）都可直接点击运行/重新运行，无需先重置；重跑保留用户已输入的数据；
- 画布编辑保持纯净：不再把运行结果写回画布节点的 `lastRun` 作为正式运行态（试运行结果仅本地调试展示）；
- 保留「试运行/调试」能力（原画布内就地逐节点运行）：用于设计阶段快速验证，不创建实例。

### 6.2 定时触发

- 每次 cron 到点 → **创建一条 `idle` 新实例**（`trigger: 'schedule'`，`sourceRef.scheduleId`），冻结定义快照；**不自动运行**，需用户在实例画布点击「运行」；
- 不再因为“同一定时任务上一次没跑完”而 skip 整个任务；**默认允许同一定时任务/同一流程并存多条实例**；
- 提供可选的并发上限配置（如每个 schedule 的 `maxConcurrent`），默认不限制；并发判定统计非终态实例（idle + waiting + running），达到上限时本次触发**不创建新实例**并记录跳过日志/事件（不排队）。

### 6.3 监听触发

- 每个触发事件 → 创建一条 `idle` 新实例（`trigger: 'listen'`，`sourceRef.listenerNodeId` + `event`）；**不自动运行**，需用户手动点击「运行」；
- 保留现有监听节点的事件合并/队列与日志策略（触发节奏不变）；
- 默认允许同一流程并存多条实例；可配置并发上限（可选，默认不限），统计非终态实例。

### 6.4 未来触发源

- Webhook / 外部 API：统一调用创建实例接口（`trigger: 'webhook'`）。

### 6.5 工作区选择与固定

- **全局工作区状态单一来源**：`canvasStore.executionWorkspaceId/Title`；AppShell 顶栏与设计器工具栏各有一个 `WorkspacePicker`（共享同一状态），发起实例弹窗内也可直接选择/切换；
- **打开/导入流程不重置选择**：`importDocument` 仅在当前未选择工作区时才采用文档中保存的 `executionWorkspaceId`，当前已有选择则保留（避免打开内置示例/旧工作流后全局工作区被清空）；
- **默认选中**：全局未选择（或原选择已失效）时自动优先选插件自带默认工作区（见 6.6），其次 `lastWorkspaceId`，最后第一个工作区；
- **发起实例**：弹窗工作区为可交互选择器，默认继承全局选择，可在弹窗内切换并同步回全局；提交时使用所选工作区；无可用工作区时阻止创建并给出明确提示；未显式传 `workspaceId` 的 API 调用回退到默认工作区；
- **试运行**：含 Agent 节点时自动 `ensureSelected()` 补齐默认/首个工作区；仍无可用工作区才提示；工具栏选择器就在操作按钮旁可切换；
- **实例内固定**：实例创建时固定 `workspaceId`（来自弹窗/全局选择或触发源），实例内不可切换；含对话/审批节点的流程在创建实例前必须能确定工作区。

### 6.6 插件自带默认工作区

参考 DS-Bot 自带团队工作区的做法，插件自动拥有并注册一个默认工作区：

- **目录**：`$DSH_HOME/dsh-workflow/workspace`（插件自有数据目录下，与 DS-Bot 的 `home/workspace` 对应）；
- **自动创建与注册**：`ensureDefaultWorkspace(ctx)` 自动 `mkdir -p` 并注册到宿主 `workspaceRegistry`：
  1. 若 `settings.defaultWorkspaceId` 指向的工作区仍存在则复用；
  2. 否则 `workspaceRegistry.resolveByPath(dir)` 查找已注册的同路径工作区；
  3. 否则 `workspaceRegistry.create(dir, 'DSH 工作流')` 创建并注册（初始标题「DSH 工作流」）；
  4. 将 id 写入 `$DSH_HOME/dsh-workflow/settings.json` 的 `defaultWorkspaceId`；
- **时机**：插件激活时异步调用；`/workspaces`、`/instances`、`/runner`、`/run-agent` 等需要时 await ensure；用户删除该工作区注册后，下次 ensure 会自动重新创建/注册；
- **对话侧栏可见**：通过 `workspaceRegistry.create` 注册后，该工作区直接出现在 DSH 对话侧栏的工作区列表中（不自动创建运行会话；运行会话仍沿用现有逻辑在首次使用 Agent 节点时创建）；
- **列表/接口增强**：`/workspaces` 响应增加 `defaultWorkspaceId`、`defaultWorkspaceDir`，每个工作区带 `isDefault: boolean`；WorkspacePicker 对默认工作区显示「默认」徽标；
- **默认回退**：AppShell 首次/无选择时优先选该默认工作区；实例未指定 workspaceId、runner/run-agent 未指定工作区时，工作区回退顺序为：默认工作区 → `lastWorkspaceId` → 第一个工作区。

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
workspace/                        # 插件自带默认工作区目录（自动创建并注册到宿主）
```

- `settings.json` 新增可选字段 `defaultWorkspaceId?: string`（默认工作区的宿主注册 id）；

- 列表可通过扫描目录 + 摘要生成（与现有 runs/workflows 的模式一致），量变大后再加索引文件；
- 每个实例单文件写入 + 原子替换；避免全局大 JSON 的并发写覆盖；
- `events` 初期内嵌实例文件（长度可控），后续可拆分 `<instanceId>.events.jsonl`。

## 9. API 路由草图（新增，前缀沿用 `/dsh-workflow`）

```
POST /dsh-workflow/instances            创建实例（仅创建 idle 未运行实例，不自动运行）
  body: { workflowId?: string, doc?: WorkflowDocument, name?: string, input?: unknown,
          workspaceId?: string, trigger?: 'manual'|'webhook', requestId?: string }
  → { ok: true, instanceId, instance }

POST /dsh-workflow/instances/list       实例列表
  body: { workflowId?: string, status?: InstanceStatus[], trigger?: InstanceTrigger,
          limit?: number, cursor?: string, search?: string }
  → { instances: InstanceSummary[] }

POST /dsh-workflow/instances/detail     实例详情
  body: { instanceId: string }
  → { instance: WorkflowInstance, structureFingerprint: string }

POST /dsh-workflow/instances/import     导入到当前实例（覆盖）
  body: { instanceId: string, mode: 'structure'|'data'|'bundle', payload: unknown, expectedRevision?: number }
  → { ok: true, instance, structureFingerprint } | 400/409（格式无效或结构不一致/非空实例导入结构等）

POST /dsh-workflow/instances/action     人工/控制动作（实例层通用骨架）
  body: { instanceId: string, nodeId?: string, action: string,
          expectedRevision?: number, requestId?: string, payload?: unknown }
  → { ok: true, instance } | 409（版本冲突/状态不允许）
  支持 action：run（idle/succeeded/failed/cancelled 均可执行/重跑，保留用户输入）、
              reset（清用户手动输入与运行数据回 idle）、rename（payload.name）、
              cancel / cancel-instance（非终态）、delete（永久删除，仅非 running/waiting）、
              submit-review/confirm-review/confirm-blueprint/provide-resources（业务骨架 501）

POST /dsh-workflow/instances/cancel     取消实例（并入 action cancel）
```

说明：
- 导入/导出格式见 15.12（工作流结构 / 实例数据 / 结构和数据）；导出在客户端根据 `instance` + `structureFingerprint` 生成 JSON；
- 后续 review-gate 的 `submit-review`、`confirm-review`、`confirm-blueprint`、`provide-resources` 均走 `instances/action`（action 名称扩展）；
- `debug-run` 继续使用现有前端/后端运行路径，不创建实例；
- `/instances` 未传 `workspaceId` 时回退到默认工作区（见 6.6）；
- `/workspaces` 响应增加 `defaultWorkspaceId`、`defaultWorkspaceDir` 与 `workspaces[].isDefault`；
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
- **App Shell 顶栏**：产品名、全局工作区选择器（默认选中插件自带默认工作区；下方工作区列表失败/为空时显示错误与重试提示）、帮助入口（打开现有 HelpDoc）；
- **默认落地页**：首次打开进入「实例」列表；之后记住上次所处页面（本地持久化：一级页面 + workflowId/instanceId），刷新后恢复；
- 实例列表为空时给出空状态与行动按钮（去工作流选择/发起实例）。

### 10.3 工作流（设计）视图

- **工作流列表页**：已保存工作流（最近更新排序）+ 内置示例（标记「内置」只读）；支持搜索（名称/ID/描述）、来源过滤（全部/用户/内置）、新建、导入、重命名、删除、另存为/复制；表格列展示：工作流名称、来源（用户/内置）、节点数/连线数、描述、创建时间、更新时间、操作（最后一列）；`/workflows` 返回对应字段：`createdAt?`、`updatedAt?`、`nodeCount`、`edgeCount`；点击行进入设计器；
- **工作流设计器页**（现有画布重构）：
  - 头部：返回按钮文案「← 工作流列表」、工作流名、**工作区选择器**（与 AppShell 顶栏共享同一状态）、新建、保存、另存为、导入、导出；**移除「退出 DSH 工作流」按钮**；
  - 右侧运行操作：**创建实例**（醒目主按钮样式，使用加号方框新建图标，不再是播放图标）与 **▶ 试运行**（次级强调边框样式，使用▶播放图标）；
  - **试运行**：点击后进入试运行/调试模式：沿用原画布内逐节点执行，不创建实例、不写 `runs/`；含 Agent 节点且无工作区时先自动补齐默认/首个工作区，仍无可用工作区才提示；画布顶部显示持续可见的「调试结果/试运行中」横幅与“退出调试”，结果仅本地展示；
  - 节点面板 / 工作流库（抽屉）/ Inspector 保留，Inspector 仅做节点静态配置（含对话/审批节点的预设默认项覆盖等）；
  - **自动适应视口（fitView）**：打开工作流（列表打开/工作流库加载/新建/导入）、回放切换/返回编辑时自动调用 `fitView`，使所有节点在视口内刚好完整可见（padding 0.12、maxZoom 1）；节点拖动/编辑不触发重新适配；
  - 打开/导入工作流不重置当前已选工作区；
  - 画布内正式运行移除；旧 run 回放统一放「自动化 → 旧运行记录」（兼容期保留旧画布只读回放入口），新实例不写回设计器 store；
  - 定时/监听入口从设计器顶栏移除，统一放「自动化」页。

### 10.4 创建实例流程

- 入口：工作流设计器顶栏「＋ 创建实例」或实例列表页「＋ 创建实例」；
- 弹窗确认内容：
  - 流程（当前定义快照名称，不可在此修改定义；从实例列表创建时可选择工作流/内置示例）；
  - **实例名称（可选）**：用户可自定义；留空时默认「未命名」，与已有实例重名时自动追加 `_1`、`_2`…；
  - **工作区（可交互 WorkspacePicker）**：默认继承全局选择（初始为插件自带默认工作区），可在弹窗内直接切换并同步回全局；创建后固定、实例画布中不可修改；无可用工作区时阻止创建并提示；
  - 初始输入（可选，文本/JSON）；
  - 提示：创建后实例为 `idle`（未运行）状态，需进入实例画布点击「运行」才开始执行；
- **创建实例不运行流程**：手动创建、定时/监听触发都只创建 `idle` 实例；
- 创建成功后自动跳转到该实例画布；支持连续创建多条独立实例。

### 10.5 实例列表页

- 顶部：搜索框（实例名称/结构名称/当前节点）、状态过滤（含未运行 idle）、触发来源过滤、时间范围过滤、「＋ 创建实例」；
- 列表展示（`InstanceSummary`）：**实例名称（`name`，主列）**、**结构名称（`workflowName`）**、状态、触发来源（手动/定时/监听/webhook）、当前节点、创建时间；不再把 ID 拼接在名称后；
- 排序：创建时间倒序；分页（游标 `nextCursor` 加载更多）；
- 最后一列为「操作」列：提供「运行」按钮（running/waiting 禁用；其余状态可直接运行/重跑，保留用户输入）；仅对 `running` / `waiting` 实例显示「取消」（`running` 禁用）；`idle`/`succeeded`/`failed`/`cancelled` 实例显示「删除」（确认后永久删除，不影响工作流结构）；行点击仍可打开实例画布；
- 状态可视化：状态 chip（idle 未运行 / running / waiting / succeeded / failed / cancelled）；
- 加载/错误/空状态完整。

### 10.6 实例画布（原实例详情页）

定位：工作流画布保存结构定义（表结构），实例画布保存该实例运行/导入的数据（表数据）；结构来自冻结 `definitionSnapshot`，**只读**。布局与工作流画布一致，右侧保留实例数据/节点工作台面板；**删除专注模式与刷新按钮**。

```
┌ 工具栏（同设计器样式）：← 实例列表 | 实例名称(可编辑) | 工作区(只读) | 导入▾ | 导出▾ | ▶运行 | 重置 | 取消 ┐
├ 元数据行：结构名称 | 实例 ID | 来源 | 创建时间 | 更新时间 | 状态 ┤
├──────────────────────────────────────────────────┤
│ 只读流程视图（React Flow，占满主区）                  │
│ - 未选中节点：不显示右侧面板（与工作流画布一致）        │
│ - 点击节点：右侧绝对定位弹出只读节点 Inspector 面板     │
│ - 点击空白：关闭右侧面板；不可拖拽/连线/编辑           │
└──────────────────────────────────────────────────┘
```

- **顶部工具栏（与工作流画布一致）**：
  - 返回按钮「← 实例列表」；
  - **实例名称**：可编辑输入框（blur/Enter 提交 rename，空值报错并回退；≤120 字符），不再拼接 `#短码`；
  - **工作区**：只读展示（创建后不可修改）；
  - **无「新建」「创建实例」按钮**；无显式「保存」/「另存为」：实例名称修改、运行、导入、重置等操作即时自动落盘；
  - **导入 ▾ / 导出 ▾**：各自三项——工作流结构 / 实例数据 / 结构和数据（语义见 15.12）；导入覆盖前必须弹确认；
  - **▶ 运行**：醒目主按钮（同试运行样式，▶ 播放图标）；除 `running`（正在执行）与 `waiting`（等待人工）外均可点击运行/重新运行，不再要求先重置；重跑仅重写运行结果/追加事件，不动用户已经输入的数据；运行请求期间显示「运行中…」；
  - **重置**：确认后调用 `reset`，清空**用户手动输入的数据**（初始 `input` 与节点人工输入字段）与运行数据，回到刚创建时的状态；**保留当前已编辑的实例名称**、结构、工作区、来源与创建时间；运行中/请求进行中禁用；
  - 仅当实例为 `running` / `waiting` 时显示「取消实例」（running 禁用）；其余状态（idle/succeeded/failed/cancelled）显示「删除实例」，确认后永久删除并返回实例列表（不影响工作流结构）。
- **元数据行（工具栏下方）**：结构名称（`workflowName`）、完整实例 ID、触发来源及引用、创建时间、更新时间、状态 chip；
- **只读流程视图**：节点/边来自 `instance.definitionSnapshot`，状态来自 `instance.nodeStates`；复用画布/节点展示组件但禁用拖拽/连线/删除/Inspector 编辑；显示当前可达路径、节点状态（待处理/进行中/待评审/待确认/需返工/已通过/失败/跳过）；点击节点在右侧打开只读节点 Inspector；**打开实例画布/切换实例/导入改变结构布局时自动 `fitView` 使所有节点刚好纳入视口**（节点状态刷新/选中切换/右侧面板开关不重新适配）；
- **右侧节点 Inspector 面板（显示逻辑与工作流画布一致）**：
  - **显隐逻辑**：未选中节点时不渲染右侧面板，流程图占满主区；点击节点时在右侧以与设计器相同的绝对定位浮层形式（同 `.wf-inspector` 宽度/样式）弹出只读节点面板；点击画布空白处关闭；
  - **内容按节点类型（kind）决定**（先和工作流 Inspector 一致，审批/对话只是其中两种节点类型）：
    - 通用：头部节点类型与节点状态；`Label`、`Notes`；各节点类型对应的配置字段（只读）：trigger 任务文字、schedule 任务文字/Cron/时区、agent 模型/系统提示词/超时/失败行为、if 条件、switch 表达式/Case、output 模板、loop/while 模式/次数/表达式/上限/collect、listen 最小间隔/监听脚本/并发上限、code 超时/失败行为/代码，非 note 节点还展示重试次数/间隔；
    - 运行结果：节点实例状态、关联 `lastRunId`、从 `/run-detail` 取该节点的输出 Output/日志 Logs/错误 Error/重试历史；节点事件（若有）；
    - **仅 `chat` 节点**展示：会话、蓝图、反馈数据（无数据时显示空状态）；
    - **仅 `review` 节点**展示：预审结果、人确认、资源要求、评审轮次（及存在的提示词/最大返工轮数/打回目标只读字段）；
    - 其他自动节点（trigger/schedule/listen/agent/code/if/switch/loop/while/output/note）**不显示**任何对话/审批占位区块；
  - **会话交互策略**（仅 chat/review 节点）：保留「会话卡片列表 + 摘要/状态 + 在 DSH 中打开」规划，预留后续嵌入宿主会话组件扩展位；
- **无专注模式**：专注概念删除；窄面板下仅保留响应式处理；
- **无刷新按钮**：进入页面/操作（运行、重置、改名、导入、取消）后自动更新数据；
- **事件**：仍存于 `InstanceEvent`（创建、重命名、结构/数据导入、运行、推进、蓝图确认、预审、人确认、打回注入、资源提供、终态等）；节点事件在对应节点 Inspector 中展示。

### 10.7 自动化页（定时 / 监听）

- 升级为左侧导航的一级页面「自动化」，下分子页签：**定时任务 / 监听 / 旧运行记录**；
- 现有 ScheduleBoard（定时任务板）与监听板从画布浮层迁移到此页面，交互保持（运行一次/结束/恢复/删除/查看日志等）；
- 定时/监听触发只创建 `idle`（未运行）实例，需用户进入实例画布点击「运行」；定时任务板的「创建实例」按钮同样只创建实例（旧「运行一次」语义移除）；
- 并发上限配置输入框（`maxConcurrent`）可后续在定时任务编辑/监听节点配置处补充（数据结构见第 15 节）；
- **旧运行记录**：现有 `runs/` 历史（含旧手动/定时/监听 run 及旧的手动回放）在此处保留只读查看/回放入口，兼容迁移期历史数据。

### 10.8 预设页（后期 Phase 3）

- 左侧导航「预设」：预设与模板管理（完整模板 + 端选项池 + 完整资源清单、`defaults`/`overridable` 声明编辑、自定义开关、派生预设管理等），对应 02/03 后续阶段。

### 10.9 状态与组件重构

| 现有 | 改造后 |
| --- | --- |
| `store/canvas.ts`（定义 + 运行态 + 回放缓冲） | **设计器 store**（仅定义/编辑/选中/试运行调试态，工作区选择 `executionWorkspaceId/Title` 作为全局单一来源）；**实例 store/查询层**（实例列表/详情/动作/刷新）；**工作区列表 store**（`store/workspaces.ts`：options/loading/error、默认工作区自动选择、`ensureSelected()`）；**导航状态**（一级页面、当前 workflowId/instanceId、选中节点，持久化上次页面） |
| `components/Canvas.tsx` | 拆为 `WorkflowDesignerView`（设计器容器）与可复用的 `WorkflowGraph`（模式 `'design'` / `'instance-readonly'`，注入节点状态）；原运行驱动逻辑移到“试运行”模块 |
| `components/Toolbar.tsx` | 拆分：`DesignerTopbar`（定义操作 + 发起实例 + 试运行 + 保存导出 + 工作区选择器）；工作区选择器在 AppShell 顶栏与设计器工具栏双入口共享同一状态，发起实例弹窗内也可切换；实例页头独立 |
| `NodePalette` / `WorkflowLibrary` / `Inspector` | 保留；`WorkflowLibrary` 可作为工作流列表页或设计器抽屉；Inspector 仅设计态；节点工作台另建 |
| `ScheduleBoard` | 从画布浮层升级为「自动化」页面（定时/监听/旧运行记录子页签） |
| 新增组件 | `AppShell`（左导航/顶栏）、`WorkflowListView`、`WorkflowDesignerView`、`WorkflowGraph`、`LaunchInstanceDialog`、`InstanceListView`、`InstanceDetailView`、`InstanceHeader`、`InstanceGraphView`、`InstanceContextPanel`、`InstanceNodeWorkbench`（会话/蓝图/预审确认/资源子面板）、`InstanceTimeline`、全局确认/提示/Toast 组件 |
| 数据获取 | 实例数据全部走 `/dsh-workflow/instances/*`；动作后重新拉取详情/列表；MVP 进入页面/点刷新按钮刷新（后续可加轮询）；不写入 canvas store |

### 10.10 兼容与迁移 UI

- 正式运行统一走「发起实例」；原画布内运行保留为「试运行」，带调试横幅、不建实例不写 run；
- 旧 `runs/` 记录在「自动化 → 旧运行记录」保留只读查看/回放，不丢失历史；
- 现有工作流/示例在工作流列表正常打开；新内置流程（04 文档）以实例方式发起；
- 实例详情只读视图与设计画布共享节点/图形组件，避免两套视觉漂移。

### 10.11 响应式与可用性

- 面板较窄时：左侧导航折叠为图标；实例画布右侧数据/工作台面板与流程视图响应式堆叠（无专注模式）；
- 所有加载/错误/空状态有明确文案；动作按钮在进行中禁用并显示进度；关键动作（取消实例、删除等）需确认；
- 保持现有主题 token 体系（全部颜色/字体跟随宿主），新增页面与组件复用同一套 `--wf-*` token 与基础样式规范。

## 11. 兼容与迁移策略

1. **现有纯自动工作流**（无 chat/review 节点）：
   - 第一阶段保留现有同步 `runDocumentGraph` / 前端手动执行路径与 schedule/listen 行为（或按开关切换），不破坏已有功能与历史；
   - 新 Instance 引擎先承接新流程类型（review-gate 文档中的对话/审批节点），随后逐步把旧自动流程接入为「自动推进的实例」（创建后直接运行至终态），最后下线旧路径。
2. **现有 run 记录**：保持读取/回放兼容；新实例的自动节点执行记录可选写 run 并带 `instanceId`/`nodeId`；
3. **内置示例**：现有内置示例继续按旧路径可运行/可试跑；新的内置流程（见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)）以实例方式发起；
4. **数据目录**：继续在 `$DSH_HOME/dsh-workflow/` 下；旧数据（workflows/runs/schedules/listeners/settings）无需迁移。

## 12. 与 review-gate 文档的关系

[`03-review-gate-workflow-design.md`](./03-review-gate-workflow-design.md) 描述对话节点、审批节点、预设、蓝图、预审/人确认、资源要求等通用业务能力，[`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md) 描述基于这些能力的内置流程；**这些能力全部构建在本文档的 Instance 层之上**：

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

按 [`03-review-gate-workflow-design.md`](./03-review-gate-workflow-design.md) 的 Phase 0/1/2/3 实施，之后再按 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md) 的 Phase B-0～B-2 实施内置流程；两者均排在 Instance 层 I-0～I-3 之后。

## 14. 已确认决策

1. **实施顺序与定位**：Instance 层作为独立前置层先实施；`03-review-gate-workflow-design.md` 的通用业务能力与 `04-builtin-workflow-design.md` 的内置流程均挂在其上。
2. **统一方向 + 分步实施**：模型以 Instance 为唯一执行单元设计；实施上先承接含对话/审批节点的流程，旧纯自动工作流暂保留现有同步 run 路径（可开关/按类型分流），后续统一迁移。
3. **定时/监听并发**：每次触发创建独立实例，默认允许同一任务/同一流程并存多条实例；提供可选的并发上限配置（默认不限制）。监听保留现有事件合并/队列策略。
4. **手动运行**：设计器顶栏「▶ 试运行」（醒目主按钮 + ▶ 图标）保留就地调试；「＋ 创建实例」只创建 `idle`（未运行）实例并打开实例画布；实例画布「▶ 运行」才开始执行。
5. **权限可见性**：本地单用户默认全可见；预留 `workspaceId`、`createdBy` 字段。
6. **保留清理**：活跃实例不清理；终态实例默认保留 30 天 / 200 条（可后续独立配置）。
7. **工作区**：实例创建时固定 `workspaceId`，实例内不可切换；含对话/审批节点的实例创建前必须确定工作区。
8. **定义快照**：实例创建时冻结整份定义快照；后续编辑不影响已创建实例。
9. **UI 信息架构**：单一侧边栏入口 + 面板内左侧导航（工作流/实例/自动化/预设）；默认落地页为实例列表并记住上次页面；实例画布采用「只读流程图 + 右侧实例数据/节点工作台」，无专注模式；会话交互采用「会话卡片列表 + 摘要/状态 + 在 DSH 中打开」（预留嵌入扩展）；定时/监听升级为独立「自动化」页（含旧运行记录）；「试运行」为醒目主按钮 + ▶ 图标 + 调试横幅；运行态不写回设计器 store。
10. **工作区选择与默认工作区**：保留全局工作区选择（AppShell 顶栏 + 设计器工具栏双入口共享状态，创建实例弹窗内可交互切换）；插件自带默认工作区 `$DSH_HOME/dsh-workflow/workspace`，自动创建并注册到宿主 `workspaceRegistry`（标题「DSH 工作流」），出现在 DSH 对话侧栏；AppShell/实例/runner 默认使用该工作区；打开/导入流程不重置已选工作区；试运行缺少工作区时自动补齐默认/首个工作区；无可用工作区时阻断创建实例并提示。
11. **工作流/实例语义分离与实例画布**：工作流画布保存结构（类比表结构），实例画布保存实例数据（类比表数据，结构只读）；实例新增 `name`（默认「未命名」，重名自动 `_1`/`_2`…，ID 移至元数据行）、状态新增 `idle`（未运行）；手动创建与定时/监听触发均仅创建 idle 实例，用户在实例画布点击「运行」才执行；运行可在 idle/succeeded/failed/cancelled 下反复执行且保留用户输入；重置清空用户手动输入数据（含 `input`）与运行数据回 idle，保留当前名称/结构/工作区；实例画布头部与设计器一致（可改名、工作区只读、无新建/创建实例/保存/另存为），提供导入/导出三选（结构/数据/结构和数据，导入需确认覆盖）、运行、重置；删除退出按钮、专注模式与刷新按钮；创建实例为醒目主按钮+加号方框图标，试运行保留▶图标并使用次级强调样式。

## 15. 实施前细化决策（已确认）

1. **实例 ID 与展示标题**
   - ID 格式：`inst-<base36 时间戳>-<6 位随机>`（与现有 run id 风格一致，可排序、唯一）；
   - 展示标题：`<流程名> #<id 尾 6 位>`，列表另显示创建时间/状态；不单独做用户自定义实例名（后续可加）。

2. **实例列表分页、搜索与过滤**
   - `instances/list` 请求字段：`workflowId?`、`status?`（单个或数组）、`trigger?`、`search?`（匹配实例 title/短号码、workflowName、当前节点 label）、`from?`/`to?`（ISO 时间，按 createdAt 过滤）、`limit`（默认 50，最大 200）、`cursor?`（不透明游标）；
   - 排序：`createdAt` 降序、`id` 降序；响应：`{ instances: InstanceSummary[], nextCursor?: string }`；
   - `InstanceSummary` 字段：`id`、`title`、`workflowId?`、`workflowName`、`status`、`trigger`、`sourceRef?`、`currentNodeIds`、`currentNodeLabels`（当前节点 label，供列表显示/搜索）、`createdAt`、`updatedAt`、`revision`。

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

11. **工作区选择修复与默认工作区实现细节**
    - **服务端默认工作区**：`defaultWorkspaceDir() = $DSH_HOME/dsh-workflow/workspace`；`ensureDefaultWorkspace(ctx)` 带 in-flight 去重：`settings.defaultWorkspaceId → registry.get` 快速复用并保目录存在；否则 `registry.resolveByPath(dir)`；否则 `registry.create(dir, 'DSH 工作流')`；写入 `settings.defaultWorkspaceId`（无 lastWorkspaceId 时一并写入）；
    - **触发时机**：`apply` 激活时 `void ensureDefaultWorkspace(ctx)`；`/workspaces` 的 `runnerReport` 内部 await ensure；`/instances` 未显式传 workspaceId 时 await ensure 并取其 id；`/runner`、`/run-agent`、scheduled run-agent 未指定工作区时先 ensure；
    - **接口/回退**：`/workspaces` 返回 `defaultWorkspaceId`、`defaultWorkspaceDir`、`workspaces[].isDefault`；`resolveWorkspace` fallback 顺序：默认工作区 → `lastWorkspaceId` → 第一项；
    - **客户端共享状态**：新增 `store/workspaces.ts`（请求 `/workspaces`、维护 options/error/loading/defaultWorkspaceId/lastWorkspaceId；`syncSelection` 仅在当前未选或选择已失效时改选默认/上次/第一个；`ensureSelected()` 供弹窗和试运行调用）；
    - **选择入口**：AppShell 顶栏 + 设计器工具栏 `WorkspacePicker` 双入口绑定同一 `canvasStore.executionWorkspaceId/Title`；弹窗内置 WorkspacePicker；WorkspacePicker 对 `isDefault` 显示「默认」徽标；
    - **不重置规则**：`importDocument` 保留当前已选工作区，仅当前为 null 时才采用文档的 `executionWorkspaceId/Title`；
    - **试运行/发起实例**：试运行遇 Agent 节点先 `ensureSelected()`；弹窗提交若 `ensureSelected()` 仍返回 null 报错并阻止；
    - **对话侧栏**：默认工作区通过宿主 `workspaceRegistry.create` 注册后直接出现在 DSH 对话侧栏工作区列表；不自动创建运行会话（首次使用 Agent 节点时由既有 `ensureRunner` 创建并绑定）。

12. **结构/实例语义分离、未运行状态与实例画布细化**
    - **实例名称**：`WorkflowInstance.name`；创建时留空为「未命名」，与已有实例重名自动追加 `_1`、`_2`…（`uniqueInstanceName`/`nextInstanceName`）；旧实例读取时若无 `name` 回填为 `workflowName`（空则「未命名」）；名称不再拼接 `#尾码`；`InstanceSummary` 用 `name` + `workflowName` 分开展示；rename 要求非空、≤120 字符；
    - **状态 `idle`**：新建与重置后的状态（未运行）；`isActiveStatus` = idle/running/waiting（非终态，计入并发上限与活跃统计、永不清理）；`run` 在 running/waiting 时拒绝，其余状态均可运行；reset 在 running 时拒绝；
    - **创建与触发**：`POST /instances` 仅创建 `idle` 实例并写入 `instance/created`；定时 `driveSchedules`、监听 `drainListener`、定时任务板手动触发均改为 `createInstanceRecord` 只创建 idle 实例，不再自动 `runDocumentGraph`；并发上限统计改为非终态（idle+waiting+running）；定时任务板按钮改为「创建实例」；
    - **动作**：`instances/action` 新增 `run`（idle/succeeded/failed/cancelled 均可运行或重跑；进入 `advanceInstanceLocked`，保留用户输入与节点人工输入字段，清除旧 error、重写运行结果并追加事件）、`reset`（nodeStates 全部 pending、currentNodeIds=[]、events 仅保留 `instance/created`、删除 `input`，保留 id/name/结构/workspace/来源/createdAt）、`rename`（记 `instance/renamed`）；`cancel` 保留；
    - **详情接口**：`instances/detail` 返回 `{ instance, structureFingerprint }`；`structureFingerprint = sha256(canonical({nodes:[{id,kind,data}], edges:[{source,target,sourceHandle,targetHandle}]}))`（忽略位置/样式，剔除 `lastRun`）；
    - **导入导出格式**：
      - 工作流结构：直接为 `WorkflowDocument` JSON（即 `.workflow.json`）；
      - 实例数据：`{ format:'dsh-workflow-instance-data', version:1, structureFingerprint, workflowName, data:{ status, currentNodeIds, nodeStates, events, input? } }`（.workflow-instance-data.json）；
      - 结构和数据：`{ format:'dsh-workflow-instance-bundle', version:1, structureFingerprint, structure: WorkflowDocument, data:{ ... } }`（.workflow-instance.json）；
      - 导出由客户端根据 `instance` + `structureFingerprint` 生成下载；
    - **导入路由 `POST /instances/import`**：`mode: 'structure'|'data'|'bundle'`，覆盖当前实例前由前端弹确认；`structure` 仅允许未运行且节点全 pending 的空白实例（否则 409 提示先重置），替换 `definitionSnapshot`/`workflowName`、重建 pending 节点、追加 `instance/structure_imported`；`data` 校验 `structureFingerprint` 与当前实例一致（不一致 409），校验 status（禁止 running）/nodeStates/events 后覆盖运行数据（按当前结构补齐缺失节点为 pending）并追加 `instance/data_imported`，保留名称/工作区/结构/ID/创建时间；`bundle` 校验结构指纹与数据后同时替换结构与运行数据（保留名称/工作区/ID/创建时间）；
    - **实例画布 UI**：与设计器同工具栏结构（`← 实例列表`、可编辑名称、只读工作区 pill、导入▾/导出▾三选、▶运行、重置、取消），下方元数据行展示结构名称/完整实例 ID/来源/创建/更新/状态；工作流画布：返回按钮文案「← 工作流列表」、移除「退出 DSH 工作流」、试运行改为醒目主按钮并带▶图标、创建实例改名并换用加号方框图标；实例页移除专注模式与刷新按钮。

13. **实例画布右侧节点 Inspector 面板（与工作流画布对齐）**
    - **显隐与布局**：未选中节点时不渲染右侧面板（流程图占满主区）；选中节点时以与工作流画布完全一致的绝对定位浮层 `.wf-inspector` 呈现（相同宽度/圆角/阴影/滚动）；点击画布空白关闭；不再常驻侧栏概览/时间线；
    - **按节点 kind 显示内容**：新增 `InstanceNodeInspector`，字段分区对齐工作流 Inspector（只读）：Label、kind 配置字段（trigger/schedule/agent/if/switch/output/loop/while/listen/code/note 等各自字段，非 note 含重试次数/间隔）、Notes；运行结果来自 `nodeStates[nodeId]` 与按 `lastRunId` 拉取的 `/run-detail` 节点记录（输出/日志/错误/重试历史/节点事件）；
    - **评审/对话特化仅限对应节点类型**：`chat` 节点才展示会话/蓝图/反馈区块；`review` 节点才展示预审结果/人确认/资源要求/评审轮次（及存在时的评审提示词/最大返工轮数/打回目标只读字段）；其他自动节点不出现任何对话/审批占位内容；
    - **节点事件**：按 `events.filter(e => e.nodeId === node.id)` 展示在该节点 Inspector 的「节点事件」区，有事件时才显示。

14. **画布自动适应视口（fitView）**
    - 新增共享组件 `FitViewOnChange`（基于 `useReactFlow` + `useNodesInitialized`）：节点测量完成后在双 rAF 帧中调用 `fitView({ padding: 0.12, maxZoom: 1, duration: 0 })`，确保新节点布局已同步后再计算视口；
    - 工作流设计器：`canvasStore` 新增 `fitViewNonce`，在 `importDocument`（打开/导入工作流）、`newWorkflow`、`showRun`/`exitRunView`（旧运行回放切换）时递增；Canvas 监听 nonce 变化自动适配；拖拽/节点编辑/试运行不触发；
    - 实例画布：`InstanceGraphView` 以 `instance.id + 节点 id/position 布局签名` 作为 nonce，切换实例或导入改变结构（如 bundle/structure 导入、重置后结构布局变化）时自动适配；节点状态变化、选中高亮、参数变化不触发；
    - 初始挂载仍保留 ReactFlow `fitView` 属性作为首帧适配，结合 `FitViewOnChange` 保证节点测量完成后的最终适配。

15. **运行/重置语义修正（运行不依赖重置；重置清用户输入）**
    - **运行可重复**：`run` 仅拒绝 `running`（正在执行）与 `waiting`（等待人工），`idle` / `succeeded` / `failed` / `cancelled` 均可直接运行/重新运行，不需要先重置；UI 运行按钮除 running/waiting/busy 外保持可点，提示文案区分开始运行与重新运行；
    - **运行不动用户输入**：重跑时保留 `instance.input`、名称/结构/工作区，以及 `nodeStates` 中节点级用户输入字段（`advanceInstanceLocked` 以 `{...prev, ...}` 合并）；只重写本轮运行结果（`status`/`lastRunId`/`error`），执行成功的节点会清除旧 `error`，未执行节点清除旧 `error`/`lastRunId` 并置 `skipped`；事件追加不丢失历史；
    - **重置清用户手动输入与运行数据**：`reset` 除 `nodeStates` 回 `pending`、`currentNodeIds=[]`、`events` 仅保留 `instance/created` 外，删除 `instance.input`（初始输入）与节点人工输入字段，保留实例 ID/名称/结构/工作区/来源/创建时间；UI 确认文案/按钮 tooltip 同步更新。

16. **「取消」与「删除」语义区分**
    - **取消（cancel）**：生命周期控制，仅对 `running` / `waiting`（后续评审等待人工）实例显示；标记 `cancelled` 并记录事件，不删除实例文件；`running` 按钮暂禁用（同步执行中不可中断）；
    - **删除（delete）**：真正的永久删除操作（`deleteInstanceRecord` 直接 `rmSync` 删除 `instances/<id>.json`），仅允许 `idle` / `succeeded` / `failed` / `cancelled`（`running` / `waiting` 返回 409）；不影响工作流结构、run 历史或其他实例；
    - **UI**：实例列表行与实例画布头部根据状态互斥显示——`running`/`waiting` 显示取消；其余状态显示删除（需二次确认；画布内删除成功后返回实例列表）；
    - **路由**：`instances/action` 新增 `action: 'delete'`，返回 `{ ok: true, deleted: true, instanceId }`。
