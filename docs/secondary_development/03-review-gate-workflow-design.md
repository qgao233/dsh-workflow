# 对话工作流 + 评审门禁节点 设计确认稿

> 状态：已实施（Phase 0–3 通用能力；基于通用能力的内置流程另见 04 文档）
>
> 依赖与实施顺序：本文档描述的对话节点、审批节点、蓝图、预审/人确认、资源要求等**通用能力**均构建在 **Instance 层**之上。**先实施 [`01-workflow-instance-design.md`](./01-workflow-instance-design.md) 的 Instance 层（Phase I-0～I-3），再实施本文档的业务阶段。** 基于这套通用逻辑构建的内置流程另见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)（排在本档之后）。
>
> 目标：在 `dsh-workflow` 插件基础上，把「工作流」改造成以真实工作区会话为工作单元、由评审节点把关质量的 Agent 协作流水线（通用能力部分）。

## 1. 需求理解与交付范围

这不是传统的「人工审批流」（审批人、待办、会签、表单建单），而是以真实工作区会话为工作单元、由评审节点把关质量的 Agent 协作流水线。

**运行载体**：同一流程可发起多条 Instance（实例），每条实例独立持有定义快照、会话绑定、节点级蓝图、评审轮次、预审/人确认与资源值；实例层详见 [`01-workflow-instance-design.md`](./01-workflow-instance-design.md)。

**本文档交付的是通用能力（新增逻辑）：**

- 新增节点类型：对话节点（chat）、审批节点（review），以及围绕它们的执行/评审/返工/蓝图/资源要求/预设与工具等通用机制；
- 支持任意多个节点自由编排；
- **会话/节点可选择运行在哪个预设下**（预设决定提示词、skill、工具），默认 `developer-mode`。

**基于上述通用逻辑构建的内置流程（交付物二）单独成文**，见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)。

其余核心特征：

- 对话节点内的多个对话、审批节点内的多个对话，都由已选工作区承载对应会话；
- 对话节点不静态配置框架，系统模板/蓝图在对话中由用户与 Agent 沟通产生；
- 审批节点 UI 配置参考现有 Agent 节点的字面量，并可选引用结构化 criteria/resources 配置表单；结论采用 **Agent 预审 + 人确认**；
- 评审合理 → 通过进入下游；不合理 → 打回上游节点（默认直接上游对话节点，可在审批节点手动指定更早的目标），指出哪里不对/需要调整，形成返工循环直到通过；
- 资源类审批节点支持“要求获取”逻辑：要求上游/用户提供配置信息，提供齐全即满足通过条件。

### 与传统审批流的区别

| 维度 | 传统审批流 | 本设计 |
| --- | --- | --- |
| 执行主体 | 人工审批任务 | 真实工作区会话（人 + Agent） |
| 节点数量 | 固定审批链路 | 任意数量对话/审批节点自由编排 |
| 审批节点作用 | 人工同意/驳回、流转 | 质量门禁：Agent 预审 + 人确认，可核对/索取配置资源 |
| 驳回语义 | 退回、终止或重新提交 | 带具体意见回灌上游节点返工 |
| 核心数据 | 表单、待办、审批记录 | 节点会话绑定、节点级蓝图、预审/确认记录、返工轮次、资源要求 |

## 2. 总体分层

```
┌──────────────────────────────────────────────────────────────┐
│ 流程编排层：多节点自由编排 / 节点实例状态 / 评审门禁 / 打回循环  │
├──────────────────────────────────────────────────────────────┤
│ 节点工作台层：任意多个对话节点（多会话+蓝图）/ 审批节点（评审） │
├──────────────────────────────────────────────────────────────┤
│ 会话层：DSH 工作区承载的会话 + 可选择的预设 + 预设注册的插件工具 │
└──────────────────────────────────────────────────────────────┘
```

### 会话层

- 所有会话由工作流顶栏选中的「执行工作区」承载，继承工作区目录与沙箱边界；
- 每个会话需要选择一个预设（`agentPreset`）：预设决定该会话的系统提示词、skill 与工具集；
- 节点/会话可在可用预设中选择（默认 `developer-mode`）；
- 预设需要提供本流程所需的插件工具（如蓝图写入工具 `confirm_project_blueprint`）；若所选预设缺少这些工具，在节点执行/确认环节提示或降级处理；
- 预设约束需要在**新建会话**和**选择已有会话**两条路径上都做校验。

## 3. 多节点编排与节点运行态

### 3.1 任意数量的节点实例

- 设计器允许用户自由放置/连接多个 `chat`、`review` 节点，也可与现有 `agent` / `code` / `if` / `switch` / `loop` / `while` 等节点混合编排；
- 典型形态（不限于）：

```
chat A → review B ─pass→ chat C → review D ─pass→ ...
            └─revise→ chat A

chat E → review F
chat G → review H → review I
```

- 每个审批节点对应自己的评审范围与上游输入；多个审批节点可以串联、并联，各自独立判定。

### 3.2 按实例 + 节点存储的运行态

运行态挂在 Instance 层之上，按 `instanceId` 隔离、实例内按 `nodeId` 索引（同一流程可并存多条实例，互不影响）：

```ts
instance.nodeStates[nodeId] = {
  status: 'pending' | 'working' | 'in_review' | 'changes_requested' | 'approved' | 'failed' | 'skipped'
  conversations?: Array<{
    sessionId: string
    title: string
    source: 'created' | 'existing'
    workspaceId: string
    presetId: string                 // 该会话运行时选定的预设
    includeInSummary?: boolean
  }>
  activeConversationId?: string | null
  blueprint?: ProjectBlueprint       // 对话节点持有，节点内多个对话共用
  preReview?: ReviewResult
  confirmation?: ReviewConfirmation
  rounds?: ReviewRound[]             // 该节点参与/产生的评审轮次
  resourceValues?: Record<string, string>
  feedback?: string
}
```

- 上述字段是 [`01-workflow-instance-design.md`](./01-workflow-instance-design.md) 中 `NodeInstanceState` 的 review-gate 业务扩展；实例创建时冻结 `definitionSnapshot`，编辑流程不影响已有实例；
- 蓝图是**节点级**的：一个对话节点的多个对话共用同一份蓝图；不同对话节点默认各自独立蓝图；
- 下游对话节点默认不自动继承上游蓝图；需要时可在对话中由用户/Agent 确认沿用（把上游蓝图作为初稿载入并走确认流程）；
- 多对话节点提交评审/产出时，**可选择哪些会话参与汇总**（每个会话有参与开关，最终只汇总勾选的会话产出）。

### 3.3 流程推进与分支

- 正向边沿用现有图执行语义（串行、条件分支 if/switch、循环等）；
- 审批节点的 `pass` 沿正向边继续；
- 审批节点的 `revise` 走内置反馈回路（见第 8 节），不要求用户手画反向边。

## 4. 模板与蓝图（核心设计）

### 4.1 术语

- **模板（ProjectTemplate）**：开发者模式预设中预置的整套系统方案，描述系统包含哪些端、每个端使用什么框架/工具链，以及完整的部署资源清单。
- **端选项池（EndOption）**：预设中预置的单端选项（如前端的 React/Vue、后端的 Fastify/Spring 等），可用于组合成一套方案。
- **蓝图（ProjectBlueprint）**：一次具体对话中实际选定的方案结果（端 + 框架 + 完整资源清单 + 版本/确认信息）。它**不是节点静态配置**，而是对话过程产生的运行时产物，存放在对话节点的节点级运行态中。

### 4.2 模板形式：完整模板与端选项池都支持

最终都归一到一份完整的 `ProjectBlueprint`：

1. **完整模板**：直接选定一套预设好的端组合（例如「全栈 Web：React + Fastify + PostgreSQL + Docker」）；
2. **端选项池组合**：由 Agent 与用户沟通后，从预设的端选项池中按需拼装各端，合并生成完整蓝图。

两者候选范围都来自「开发者模式」预设（或所选预设），保证可控、可校验。

### 4.3 场景/模板不影响工具集与预设

- 对话节点的场景（`scene`）、模板/端/框架选择、蓝图内容**不改变会话的预设与工具集**；
- 节点/会话的预设由用户选择（默认 `developer-mode`），预设固定提供该预设的提示词/skill/工具；
- 模板/蓝图只描述系统构成（端、框架、资源清单）并作为上下文提供给对话、评审节点，不参与工具配置或预设切换。

### 4.4 自定义能力：保留但默认关闭且只读

- 蓝图模型保留 `source: 'custom'` 与自定义端/框架的能力，供未来扩展；
- 由预设开关控制（如 `allowCustomTemplate`），**当前默认关闭**；
- 开关关闭时：自定义相关入口**设为只读**，不允许在对话/UI/工具写入中创建或修改预设之外的自定义方案；插件工具只接受预设模板或端选项池范围内的组合；
- 开启开关的扩展预留：开启后允许自定义蓝图（标记 `source: 'custom'`），审批节点需额外确认。

### 4.5 部署资源清单：模板级完整清单

- 部署资源清单在**模板层定义完整清单**，不是按端提示或审批节点手工填写；
- 每个完整模板自带完整的 `resources[]`（例如环境、平台、代码仓库、CI、域名、数据库、密钥引用等）；
- 端选项池中每个端选项也声明该端对应的资源条目，仅用于组合时**合并生成**组合方案的完整资源清单；
- 最终蓝图 `blueprint.resources` 总是一份完整清单。

### 4.6 数据模型草案

```ts
// 预设的一部分：完整模板
type ProjectTemplate = {
  id: string
  name: string
  description?: string
  version: number
  ends: Array<{
    id: string                 // 'web' | 'api' | 'db' | 'infra' | ...
    role: 'frontend' | 'backend' | 'database' | 'mobile' | 'infra' | 'other'
    framework: string          // 'React + Vite + TypeScript'
    language?: string
    toolchain?: string[]
    promptHints?: string[]
  }>
  /** 该模板完整的部署资源清单 */
  resources: BlueprintResourceDef[]
}

// 预设的一部分：端选项池
type EndOption = {
  id: string                   // 'web-react' | 'api-fastify' | ...
  role: 'frontend' | 'backend' | 'database' | 'mobile' | 'infra' | 'other'
  framework: string
  language?: string
  toolchain?: string[]
  promptHints?: string[]
  /** 选中该端时需要合并进完整清单的资源条目 */
  resources: BlueprintResourceDef[]
}

type BlueprintResourceDef = {
  key: string                  // 'hosting' | 'domain' | 'databaseUrl' | 'ci' | ...
  label: string
  required?: boolean
  description?: string
}

type ProjectBlueprint = {
  templateId?: string          // 来自完整模板时
  templateVersion?: number
  source: 'template' | 'composed' | 'custom'
  ends: Array<{
    id: string
    role: string
    framework: string
    language?: string
    toolchain?: string[]
  }>
  /** 完整部署资源清单（由模板或端选项合并得到） */
  resources: Array<BlueprintResourceDef & {
    value?: string             // 审批阶段收集/核对的实际值（密钥仅存引用）
    fulfilled?: boolean
    notes?: string
  }>
  revision: number             // 每次变更确认后 +1
  status: 'draft' | 'pending_confirmation' | 'frozen'
  confirmedBy?: 'user'
  confirmedAt?: string
  messageRef?: string          // 对应会话中的确认消息/工具调用记录
  changeNote?: string
}
```

## 5. 对话节点（chat）

配置字段（`WorkflowNodeData` 扩展）：

```ts
kind: 'chat'
scene: 'software-engineering'        // 场景选择
presetId?: string                    // 会话运行的预设；默认 'developer-mode'
presetOverrides?: Record<string, unknown> // 覆盖所选预设的可覆盖默认项（见 5.1）
stageKey?: string                    // 可选：引用所选预设阶段目录的阶段 key（如开发者模式的 prd/dev；见 04 文档）
conversations: Array<{
  sessionId: string
  title: string
  source: 'created' | 'existing'
  workspaceId: string
  presetId: string                   // 该会话实际记录的预设
  includeInSummary?: boolean         // 是否参与节点汇总/提交评审
}>
activeConversationId: string | null
```

说明：

- **节点不配置 framework / 模板**；模板信息来自对话产生的节点级蓝图；
- 节点打开后显示会话工作台：会话列表、新建会话、从已有对话中选择、切换当前会话；
- 新建会话：在已选工作区创建，并套用节点选择的预设（默认「开发者模式」）；也可在创建/选择时切换预设；
- 选择已有会话：校验其属于同一工作区，并读取其预设；若与节点预设不一致，提示或按所选会话的预设运行；
- 节点内多个对话共用一份节点级蓝图；
- 节点向下游交付/提交评审时，**可选择哪些会话参与汇总**；未勾选参与汇总的会话仅作为讨论记录保留。

### 5.1 预设默认项覆盖（presetOverrides，对话/审批节点通用）

对话节点和审批节点在选择预设（如 `developer-mode`）后，均可配置该预设中声明为「可覆盖（overridable）」的默认项；配置后覆盖预设默认值，仅影响本节点。**预设中的提示词、skills、tools 等默认项也都可以被覆盖**（前提是预设在 `overridable` 中声明它们可覆盖）。

- **预设声明**：预设定义除默认内容外，同时声明 `defaults`（默认项值）与 `overridable` 元数据（可覆盖字段列表、标签、类型/控件）；只有声明为可覆盖的字段才会在节点属性面板出现。

```ts
// 预设侧：可覆盖默认项声明（示例）
type PresetDefaults = {
  systemPrompt?: string                 // 系统提示词（覆盖式）
  promptAppend?: string                 // 追加提示词
  skills?: string[]                     // skills 列表（替换/子集）
  tools?: string[]                      // tools 列表（在预设允许范围内覆盖）
  defaultTemplateIds?: string[]         // 默认/可用模板集合
  endOptionIds?: string[]               // 可用端选项池范围
  defaultResources?: BlueprintResourceDef[] // 默认资源要求（追加或替换预设默认）
  selectionRules?: string               // 蓝图选择/确认规则文本
  // 其他由预设声明为可覆盖的默认项...
}

type PresetDefinition = {
  id: string
  // 预设默认内容：systemPrompt / skills / tools / templates / endOptions / rules ...
  defaults: PresetDefaults
  overridable: Array<{
    key: keyof PresetDefaults
    label: string
    control: 'text' | 'textarea' | 'multiselect' | 'skill-list' | 'tool-list' | 'resource-list' | ...
    description?: string
    /** 允许的取值范围（如 skills/tools 只能从预设内置清单选择/移除） */
    allowedValues?: string[]
  }>
}
```

- **节点配置（覆盖）**：对话节点/审批节点选中预设后，Inspector 展示「预设默认项」配置区，按预设 `defaults` 预填；用户修改的字段写入节点 `presetOverrides`（未改的字段不写，保持继承默认）；支持逐项「恢复默认」（删除对应覆盖键）；
- **合并规则**：运行时计算有效配置 `effective = merge(preset.defaults, node.presetOverrides)`，用于：创建/初始化会话（含系统提示词、skills、tools）、上下文注入、蓝图写入工具校验（模板/端选项/规则）、资源要求、评审提示词构造等；
- **校验限制**：只接受预设 `overridable` 中声明的键；未知字段或类型不符在节点保存/运行时报错并提示；`allowCustomTemplate` 等安全/只读开关不可被节点覆盖；`skills`/`tools` 覆盖只能从预设声明的可用清单中选择/移除（`allowedValues`），不能引入预设之外的工具/技能，也不能借此切换到其他预设；
- **宿主预设组成类覆盖（systemPrompt / skills / tools）的落地**：这些默认项属于宿主预设组成（`@deepseek-ai/dsh-agent-preset`），不能只靠会话上下文注入实现。方案是**派生预设**：以节点所选预设为基底，将 `effectivePresetConfig` 中的提示词/skills/tools 合并生成一个节点专属的派生预设（如 `developer-mode~<hash>`），在创建会话时作为 `agentPreset` 使用（需在实现前验证宿主 `agentPresets` 注册/派生 API 的运行时可用性，见待细化项）；无宿主组成类覆盖时直接使用原预设 id；
- **生效范围与审计**：覆盖值保存在工作流定义的节点配置中（随 `definitionSnapshot` 进入实例）；实例在节点运行态中记录生效的 `effectivePresetConfig` 与（若有）派生预设 id 快照，便于审计/回放；修改节点覆盖不影响已创建实例（定义快照隔离）；
- **已有会话选择**：选择已有会话时校验其预设；若节点存在提示词/skills/tools 等宿主组成类覆盖，已有会话只有在其预设与派生预设匹配时才能直接使用，否则提示「当前会话预设与节点覆盖不一致，需新建会话以应用覆盖，或继续使用原会话（不应用宿主组成覆盖）」；插件侧注入类默认项（模板库/规则等）可在下一次注入时按新有效配置生效；
- **UI 标记**：被覆盖的项在配置区和实例节点信息中标注「已覆盖」，可查看预设默认值与原值对比。

## 6. 审批节点（review）

### 6.1 配置字段：参考 Agent 节点的字面量 + 可选结构化表单

审批节点 UI 以现有 Agent 节点为蓝本（Label / 模型 / system prompt / 运行超时 / 失败时行为 / 失败重试）：

```ts
kind: 'review'
presetId?: string                    // 审批节点会话运行的预设；默认 'developer-mode'
presetOverrides?: Record<string, unknown> // 覆盖所选预设的可覆盖默认项（同 5.1，对话/审批节点通用）
stageKey?: string                    // 可选：引用所选预设阶段目录的阶段 key（如开发者模式的 qa/prd gate；见 04 文档）

// 会话：支持多个对话（与对话节点一致）
conversations: Array<{ sessionId: string; title: string; source: 'created' | 'existing'; workspaceId: string; presetId: string }>
activeConversationId: string | null

// —— 参考 Agent 节点的字面量配置 ——
model?: string                       // "provider|model"，留空继承默认
prompt?: string                      // 审批提示词/评审规则（自然语言）+ 固定 JSON 输出协议
timeout?: string                     // 运行超时（秒，留空=不限制）
onError?: string                     // 'stop' | 'continue'
retries?: string                     // 失败重试次数（0~5）
retryDelayMs?: string                // 重试间隔（毫秒，0~10000）

// —— 可选：引用结构化 criteria / resources 配置表单（默认关闭）——
useStructuredConfig?: boolean
criteria?: {
  correctness?: boolean
  tests?: boolean
  deployability?: boolean
  blueprintConformance?: boolean     // 产出是否符合已确认蓝图（端/框架/范围）
}
resources?: BlueprintResourceDef[]   // 本审批节点要求上游/用户提供的配置信息清单（见 6.4）

// —— 回退目标 ——
revertTargetNodeId?: string | null   // 留空 = 直接上游对话节点；可手动指定更早的上游节点
```

说明：审批节点与对话节点共用同一套预设默认项覆盖机制（`presetOverrides`、`defaults`/`overridable`、有效配置合并与派生预设、校验与审计规则见 5.1 节）。

### 6.2 评审方式：Agent 预审 + 人确认

1. 审批节点首先走模型/子代理做**预审**（与现有 Agent 节点相同的调用路径），输出结构化预审结果（`verdict` / `issues` / `missingResources` 等）；
2. 预审结果展示在审批节点工作台/审批会话中，由**人确认最终结论**（可采纳预审结论，也可修正 issues/结论后确认）；
3. 只有经过人确认的结论才驱动流程（`pass` 继续，`revise` 打回）；
4. 预审结果与人确认记录分别保存（`preReview` / `confirmation`），便于审计与回放；
5. 审批节点的多个会话同样由已选工作区承载，预设按节点配置（默认开发者模式）。

### 6.3 评审结果结构（提示词输出协议）

预审提示词要求输出固定 JSON，由插件解析、校验（宿主 fork 的 subagent 能力不含 `outputSchema`，因此采用提示词约束 + 插件校验）：

```ts
{
  verdict: 'pass' | 'revise',
  summary: string,
  issues: Array<{
    severity: 'blocker' | 'major' | 'minor',
    category: string,
    detail: string,
    suggestion?: string,
  }>,
  missingResources?: string[],
  blueprintRevision?: number,
}
```

- 解析/校验失败按评审失败处理（受 `onError` / 重试策略约束）；
- 最终 `pass/revise` 以人确认后的结论为准，并记录确认人/时间/意见。

### 6.4 资源要求获取逻辑（要求清单）

部分审批节点承担“资源/配置核查”职责：**为了通过当前审批节点，上游/用户必须给出所需配置信息；只要用户能提供齐全，该审批即可通过**。设计如下：

- 要求清单来源：
  - `useStructuredConfig` 开启时，读取 `resources`（本审批节点要求的配置项，如环境变量、主机信息、域名、数据库、CI 配置等）；
  - 也可引用上游蓝图 `blueprint.resources`（模板级完整清单）作为默认要求或核对基准；
- 获取渠道：
  - 审批节点工作台展示要求表单，由用户直接填写/粘贴；
  - 或在审批节点会话中对话说明，由 Agent 提取并调用插件工具/接口写入（结构化保存）；
  - 密钥只存引用或脱敏值，不存明文；
- 判定逻辑：
  - Agent 预审检查每项 required 是否已提供/满足，缺失项列入 `missingResources`/`issues`；
  - 所有必填项齐全后，预审结论可为 `pass`，再经人确认通过；
  - 未提供齐全时，可提示用户补充（停留在当前审批节点）或按 `revise` 打回上游；
- 已提供的值保存在节点运行态的 `resourceValues` 中（供下游和审计使用）。

## 7. 蓝图产生、确认与变更

### 7.1 产生方式（对话中产生，非节点配置）

1. 对话节点/审批节点的会话启动时，所选预设（默认「开发者模式」）已注入：可用模板目录、端选项池、选择规则，以及插件工具 `confirm_project_blueprint`；
2. Agent 与用户沟通需求后，提出推荐方案（选择完整模板或组合端选项），并展示端、框架、完整资源清单摘要；
3. Agent 调用插件工具 `confirm_project_blueprint(blueprint)` 写入结构化蓝图：
   - 插件按预设模板/端选项校验枚举与组合合法性；
   - 校验自定义开关（关闭时拒绝预设范围外的方案）；
   - 生成 `draft`/`pending_confirmation` 记录；
4. **用户必须明确确认**（在节点工作台点击确认，或在对话中回复确认后由 Agent 调用工具）后蓝图才冻结（`status: 'frozen'`，记录 `confirmedBy/confirmedAt/messageRef`）；
5. 未确认前不驱动下游、不用于审批。

### 7.2 冻结后仍可修改

- 冻结后用户后续仍可提出修改（通过对话或工具再次提交）；
- 修改必须重新经过用户确认，确认后生成新的 `revision`（旧记录保留）；
- 审批节点与下游节点始终使用**最新已确认（frozen）版本**的蓝图快照；
- 评审/运行历史中保存每轮的蓝图 revision，便于回溯“当时按哪个方案评审”。

### 7.3 多对话共享与跨节点继承

- 一个对话节点内的多个对话**共用同一份节点级蓝图**；
- 不同对话节点默认蓝图各自独立；
- 下游对话节点如需沿用上游蓝图：在对话中由用户/Agent 确认沿用（以上游蓝图作为初稿载入并走确认流程），不自动静默继承。

## 8. 打回（revise）回路设计

1. 上游节点完成工作（或用户主动提交评审）→ 沿正向边进入审批节点；
2. 审批节点收集输入：
   - 上游节点产出/摘要（多会话节点只汇总勾选参与汇总的会话）；
   - 上游节点的场景与当前冻结蓝图（`ends`、`resources`、`revision`）；
   - 审批提示词字面量 +（如开启）结构化 criteria/resources；
3. 审批节点执行 Agent 预审 → 展示预审结果 → **人确认**最终结论；
4. 确认 `pass` → 沿正向边进入下游节点，并附带资源核对结果；
5. 确认 `revise` →
   - **确定回退目标**：
     - 若配置了 `revertTargetNodeId`，回退到指定的更早上游节点；
     - 否则默认回退到**直接上游的对话节点**；
   - 将结构化意见转成面向目标的反馈 prompt（哪里不对、需要调整什么、与蓝图不符之处、缺失哪些资源）；
   - 注入目标节点当前会话（作为新一轮消息），目标节点进入 `changes_requested` 状态；
   - 记录 `round + 1`、评审时间线（feedback、时间戳、评审会话、blueprint revision、回退目标）；
   - 目标修改后再次提交评审；
   - 需要调整蓝图时，按第 7.2 节重新确认蓝图新 revision；
   - 超过 `maxRounds` 或人工终止时停止。

运行记录中应保存每轮信息：

```ts
{
  round: number,
  reviewNodeId: string,
  targetNodeId: string,
  inputArtifact: unknown,
  blueprintRevision: number,
  blueprintSnapshot: ProjectBlueprint,
  preReview: ReviewResult,          // Agent 预审结果
  confirmation: {                   // 人确认记录
    confirmedBy: 'user',
    confirmedAt: string,
    verdict: 'pass' | 'revise',
    comment?: string,
  },
  feedback: string,
  sessions: string[],
  timestamp: string,
}
```

## 9. 预设选择与「开发者模式」预设

### 9.1 通用：会话可选择预设

- 节点/会话可选择运行在哪个预设下（`presetId`）；`presetId` 缺省为 `developer-mode`；
- 预设决定该会话的系统提示词、skill、工具；切换预设需校验宿主中存在该预设；
- 流程正常运作所需的约定工具（如 `confirm_project_blueprint`）由预设提供；若所选预设未注册这些工具，节点需提示能力不可用或降级；
- 节点/会话在工作区中的创建与选择沿用宿主会话机制。

### 9.2 「开发者模式」预设内容（通用）

- 节点/会话的 `presetId` 默认值为 `developer-mode`；对应会话默认套用「开发者模式」预设（基于该预设的内置流程见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)）；
- 「开发者模式」预设内容包含：
  - 系统提示词；
  - skills；
  - tools；
  - 模板库：完整模板（含完整资源清单）+ 端选项池（含每端资源条目）；
  - 蓝图选择与确认规则（含自定义开关，默认关闭且只读）；
  - 插件工具注册：`confirm_project_blueprint` 等；
  - 可覆盖默认项：`defaults` 与 `overridable` 声明（如默认/可用模板、可用端选项池、默认资源要求、补充提示词、选择规则等），供对话节点在选中该预设后按需覆盖（见 5.1 节）；
  - 阶段目录（`stages`）：成熟研发阶段结构（角色/阶段提示词/产物契约/自检清单/证据要求/返工策略/公共约束），供内置流程节点通过 `stageKey` 引用，详见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md) 第 3–4 节。

### 9.3 已从宿主代码（deepseek-harness-FORKED）确认的能力

1. **带预设创建会话**：`sessionController.create(request)` 的 `SessionCreateRequest` 支持 `agentPreset?: string`（`workspaceId` 与 `cwd` 互斥），返回 `{ sessionId, agentPreset? }`；因此可以在指定工作区直接创建所选预设的会话。
2. **预设注册与读取**：预设由 `@deepseek-ai/dsh-agent-preset` 声明，经 `@deepseek-ai/dsh-agent-preset-registry` 管理：
   - `presetForSession(session)` 读取会话已记录的预设 id（无则 `null`）；
   - `select(agent, agentPreset)` 可在会话尚未开始新 turn 时切换预设，否则报 `agent-preset/locked`；
   - `list()` / `resolve()` / 远程标签可读取预设列表与显示信息。
   - 当前 web-app 内置预设为 `standard` / `chat` / `minimal` / `ptc`，**没有 `developer-mode`**，需要新增预设声明（通过 bundle patch 插入 `@deepseek-ai/dsh-agent-preset` 行）。
3. **插件工具注册**：宿主提供 `ctx.tools.register(defineTool({...}))`；工具注册随当前作用域/预设插件树生效，因此把插件工具（`confirm_project_blueprint` 等）挂到「开发者模式」预设的 `plugins` 列表（我们的包需要提供仅含工具的入口，类似 `@deepseek-ai/dsh-plugin-manager/tools` 的子路径入口）。
4. **子智能体返回接收**（见 9.4）：与现有 `delegateToSubagent` 一致。
5. **会话列表**：`sessionController.list` 返回可见会话摘要；工作区对象包含 `sessionIds`，可用于列出该工作区下的会话并与 `presetForSession` 组合筛选。

### 9.4 子智能体返回的处理逻辑（与宿主一致）

- `subagents.startActivation(spec)` 返回 handle：`{ childId, name, messageId?, result, dispose }`；
- `spec` 支持 `provider`、`label`、`prompt`（ContentBlock[]）、`parent`、`signal`、`delivery: 'parent' | 'caller'`、`agentOptions?`、`agentPreset?`、`maxDepth?`；
- `result` 是 `Promise<SubagentResult>`：`{ output: ContentBlock[]; diagnostic?: string; stopReason: 'completed' | 'aborted' | 'error' | 'max-tokens' | 'refusal' | ... }`；
- `delivery: 'caller'` 不向父模型发通知，直接由调用方 await 结果；`dispose()` 释放本次激活；
- 现有插件 `delegateToSubagent` 已按此逻辑实现：`startActivation` → `await activation.result` → finally `dispose()` → 取输出文本 / 非 `completed` 转错误；
- **审批节点预审直接复用同一逻辑**：以审批节点所属工作区会话的 Agent（或 runner）为 parent，传入评审 prompt，`delivery: 'caller'`，await `result`，从 `output` 的 text block 解析固定 JSON；`stopReason` 非 `completed` 时按失败处理（走 `onError`/重试）；
- 宿主 fork 的 `SubagentCapabilities` 仅声明 `agentOptions` / `agentPreset` / `depthLimit`，**没有 `outputSchema`**，因此预审输出用提示词协议 + 插件解析校验（符合已确认决策）。

## 10. 内置流程（已拆分至独立文档）

基于本文档通用逻辑构建的内置流程作为交付物二单独成文，详见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)：

- 其定位、默认预设（`developer-mode`）、预置静态配置、实例化运行方式、验收标准、实施阶段与待细化项均在 04 文档中维护；
- 本文档只负责通用能力，不包含内置流程的具体节点构成与实现计划。

## 11. 与现有代码的衔接点

| 模块 | 改造内容 |
| --- | --- |
| `src/model.ts` | 新增 `ProjectTemplate` / `EndOption` / `ProjectBlueprint` / `BlueprintResourceDef` 类型；对话节点不配置 `framework`；对话/审批节点增加 `presetId`（默认 `developer-mode`）；审批节点新增 `review` 分支字段（字面量 + 可选结构化）与 `revertTargetNodeId`；会话增加 `includeInSummary` |
| 预设声明与存储 | 新增 `developer-mode` 预设声明（bundle patch 插入 `@deepseek-ai/dsh-agent-preset` 行，plugins 中包含我们的蓝图工具入口与 skill/提示词配置）；模板库（完整模板 + 端选项池 + 完整资源清单）、`defaults`/`overridable` 默认项声明、自定义开关作为预设配置/插件数据 |
| `src/index.ts` | 在 Instance 层（`instance.nodeStates[nodeId]`）之上扩展业务：按实例+节点绑定会话；`sessionController.create({ workspaceId, agentPreset })` 与 `presetForSession` 校验；`presetOverrides` 合并与校验、按需注册派生预设（systemPrompt/skills/tools 覆盖）；注册并按会话调用蓝图写入工具；蓝图校验/确认/版本化；评审执行（复用 `delegateToSubagent` 逻辑）与 JSON 解析；Agent 预审 + 人确认流转；资源要求获取与校验；打回目标解析与反馈注入；轮次持久化；业务动作走 `instances/action` |
| `WorkflowGraph` / `WorkflowDesignerView`（由 `Canvas.tsx` 拆分）与 `src/nodes/WorkflowNodeView.tsx` | 新节点外观与状态标记（进行中 / 待评审 / 待确认 / 需返工 / 已通过）；蓝图徽标（只读，展示当前 revision/端/框架）；设计态与实例只读态共享展示组件（见 01 文档 §10） |
| `src/components/NodePalette.tsx`、`src/components/Inspector.tsx` | 新节点入口；对话/审批节点配置场景/预设（默认开发者模式）/会话列表；**对话节点与审批节点都增加「预设默认项」配置区**（按预设 `overridable` 动态渲染、预填默认值、可覆盖并恢复默认，写入 `presetOverrides`；提示词/skills/tools 在预设声明为可覆盖时也可覆盖）；审批节点 Inspector 参考 `agent` 分支（模型/提示词/超时/失败策略/重试）+ 可选结构化开关 + 回退目标选择 |
| `src/store/canvas.ts` | 设计器侧节点配置；**运行态（会话绑定、蓝图、轮次、预审/确认/资源值）改为从实例详情读取，不写回画布 store**；实例时间线展示多节点多轮评审 |
| `InstanceNodeWorkbench`（实例详情右侧上下文面板，见 01 文档 §10.6） | 会话卡片列表与切换（含预设显示/选择与已覆盖标记、参与汇总勾选、在 DSH 中打开）、蓝图确认/变更确认、预审结果与人确认操作、资源要求表单、评审历史；适配专注模式与窄面板抽屉 |
| 数据存储 | 工作流文档保存节点配置；蓝图/预审/确认/资源值/评审记录/轮次持久化；预设独立存储 |

## 12. 分阶段落地建议

> **前置阶段**：先完成 [`01-workflow-instance-design.md`](./01-workflow-instance-design.md) 的 Instance 层（Phase I-0～I-3）。以下业务阶段从 Instance 层之后开始。

### Phase 0：宿主侧准备

- 新增 `developer-mode` 预设声明（基于 `@deepseek-ai/dsh-agent-preset`，plugins 包含蓝图工具与所需提示词/skill）；
- 插件提供预设工具入口（注册 `confirm_project_blueprint` 等工具）与健康检查（检测预设存在性、`sessionController.create({ agentPreset })` 可用性）。

### Phase 1：通用能力最小闭环（MVP）

1. 模板库：完整模板与端选项池、完整资源清单；
2. 画布新增 `对话节点` 与 `审批节点`，支持任意数量与自由连线；
3. 对话节点：绑定工作区会话（多对话、可勾选参与汇总、可选预设默认开发者模式）、节点级蓝图、用户确认冻结、确认后展示只读蓝图卡；
4. 审批节点：Agent 风格字面量配置、读取上游产出 + 蓝图快照、复用子智能体返回逻辑做预审（JSON 解析）、人确认后 `pass / revise`，`revise` 按回退目标注入上游会话并记录轮次；
5. `pass` 推进下游；画布与运行记录展示蓝图 revision、预审/确认与评审轮次。

> 内置流程的实施阶段与端到端验收（Phase B-0～B-2）见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)。

### Phase 2：资源要求与评审完善

- 审批节点资源要求清单（要求获取 + 校验 + 值持久化）；
- 审批节点可选结构化 criteria/resources 配置表单；
- `maxRounds`、人工终止、评审历史回放；
- 冻结蓝图后续修改/重确认与 revision 链路；
- 下游节点蓝图沿用（对话中确认）。

### Phase 3：预设管理与体验完善

- 预设编辑器（模板库、端选项池、资源清单、自定义开关）；
- 节点工作台多会话切换与汇总配置；
- 模板工作流、通知提醒（超时/待处理）。

## 13. 已确认决策

### 模板与蓝图

1. **模板形式**：完整模板与端选项池**两者都支持**，最终归一到同一份 `ProjectBlueprint`。
2. **自定义能力**：功能保留，由开关控制，**当前不启用且设为只读**；关闭时只接受预设范围内的模板/端组合。
3. **蓝图确认**：必须用户明确确认（点击确认或回复确认）后才冻结；**冻结后用户仍可修改**，修改需重新确认并生成新 revision。
4. **多会话共享**：一个对话节点内的多个对话**共用一份节点级蓝图**。
5. **结构化写入**：通过 DSH 会话注册/调用插件工具写入蓝图。
6. **部署资源清单**：采用模板级完整清单（每个模板自带完整 `resources[]`；端选项池资源仅用于组合时合并生成完整清单）。
7. **场景/模板作用**：不影响工具集与预设；模板/蓝图只提供方案与上下文。

### 多节点编排与审批节点

8. **多节点自由编排**：对话节点和审批节点都不是单例，用户可在设计器自由排列、串联/并联多个节点实例；运行态按实例+节点隔离（`instance.nodeStates[nodeId]`），蓝图、轮次、预审/确认与资源值均归实例所有。
9. **节点级蓝图**：下游对话节点默认独立蓝图；需要时由用户/Agent 在对话中确认沿用上游蓝图。
10. **审批节点配置**：参考现有 Agent 节点的 UI 字面量（Label / 模型 / system prompt / 超时 / 失败时行为 / 失败重试），并**可选择是否引用结构化 criteria/resources 配置表单**（开关控制，默认关闭）。
11. **审批节点会话**：同样支持多个对话（与对话节点一致，由工作区承载，预设按节点配置，默认开发者模式）。
12. **评审结论方式**：**Agent 预审 + 人确认**；只有人确认后的结论驱动流程。
13. **评审输出协议**：提示词要求固定 JSON（`verdict` / `issues` / ...），由插件解析校验（宿主 subagent 无 `outputSchema`）。
14. **评审执行方式**：复用宿主子智能体返回逻辑（`startActivation` + `await result` + `dispose`，`delivery: 'caller'`，映射 `stopReason`）。
15. **资源审批节点**：申请/要求上游或用户提供通过当前节点所需的配置信息；系统支持“要求获取”逻辑（提出要求 → 用户提供 → 校验齐全 → 预审通过 → 人确认）。
16. **回退目标**：默认回到**直接上游对话节点**；允许在审批节点手动指定回退到**更早的上游节点**（`revertTargetNodeId`）。
17. **多会话汇总**：提交评审/产出时，可选择哪些会话参与汇总。

### 预设

18. **会话可选预设**：节点/会话可选择运行在哪个预设下（`presetId` 默认 `developer-mode`）；预设决定提示词/skill/工具。
19. **预设默认项可在对话节点与审批节点覆盖**：预设通过 `defaults` + `overridable` 声明可覆盖默认项；对话节点和审批节点选中预设（如 `developer-mode`）后均可配置这些默认项，配置后写入节点 `presetOverrides` 覆盖默认值；**系统提示词、skills、tools 等预设默认项也都可以被覆盖**（由预设 `overridable` 声明并限定可选范围），其中宿主预设组成类覆盖通过派生预设（如 `developer-mode~<hash>`）应用于新会话；仅可覆盖项生效，非可覆盖安全开关不可改；合并后的有效配置用于会话/上下文注入、蓝图工具校验、资源要求与评审并记录到实例快照；已有实例按冻结快照不受后续修改影响。

> 交付物二（内置流程）的确认决策见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)。

## 14. 实施前细化决策（已确认）

### 14.1 蓝图确认交互形态

- **双通道同一状态机**：工作台点击确认与对话内回复确认最终都写入同一份节点级 `blueprint` 状态，以服务端实例数据为准（UI 不维护本地蓝图副本）；
- **对话内通道**：Agent 与用户沟通后调用 `confirm_project_blueprint`：
  - 不带确认证据时 → 写入 `pending_confirmation`（记录 draft/待确认 revision），工作台展示蓝图卡（端/框架/资源摘要）与「确认蓝图」「要求修改」按钮；
  - 用户在对话中明确回复确认后，Agent 以 `confirmation.kind: 'user-reply'` + `evidence`（用户确认消息引用/原文摘要）再次调用 → 插件校验蓝图合法性并冻结（`frozen`，记录 `confirmedBy:'user'`、`confirmedAt`、`messageRef:<evidence>`）；
- **工作台点击通道**：用户点击「确认蓝图」→ `instances/action: 'confirm-blueprint'` → 校验并冻结，`messageRef` 记录来源（如 `workbench`）；
- **状态同步**：任一通道确认成功后 emit `blueprint/confirmed` 事件并写 `nodeStates[nodeId].blueprint` + `blueprintHistory`；工作台刷新/轮询实例详情后同步显示 frozen；另一通道再提交同 revision 视为幂等成功或按 409 返回最新状态；
- **冻结后改版**：调用 `confirm_project_blueprint` 携带 `revision+1` 生成新的 `pending_confirmation`，重新确认；在途评审/提交仍使用最新已冻结版本，直到新 revision 确认；
- 拒绝静默确认：工具调用缺失 `confirmation.evidence` 时只能进入 `pending_confirmation`，不得冻结。

### 14.2 插件工具 Schema、命名空间与权限

- **命名与入口**：工具注册在我们的预设工具入口子路径 `dsh-workflow/tools`（`package.json` 新增 `./tools` 导出，对应 `src/tools.ts` → `lib/tools.js`/`lib/tools.d.ts`），由「开发者模式」预设（及其派生预设）的 `plugins` 列表挂载；工具名固定为：
  - `confirm_project_blueprint`
  - `provide_approval_resources`
- **`confirm_project_blueprint` 参数**：
```ts
{
  blueprint: {
    templateId?: string
    source: 'template' | 'composed' | 'custom'
    ends: Array<{ id: string; role: string; framework: string; language?: string; toolchain?: string[] }>
    resources?: BlueprintResourceDef[]
  }
  changeNote?: string
  confirmation?: { kind: 'user-reply'; evidence: string }   // 省略则仅进入 pending_confirmation
}
```
  返回 `{ ok: boolean, status: 'pending_confirmation' | 'frozen', revision: number, errors?: string[] }`；
- **`provide_approval_resources` 参数**：
```ts
{
  resources: Array<{ key: string; value?: string; secretRef?: string }>
  note?: string
}
```
  （`secret` 类字段仅接受 `secretRef`，不接受明文值）；
- **权限/安全约束**：工具只允许在由本插件管理、且当前绑定到某实例审批节点/对话节点的会话上下文中调用（由插件按 sessionId 解析绑定的 `instanceId`/`nodeId`，**不接受提示词中传入任意 instanceId**）；校验节点类型、节点状态、预设有效配置（模板/端选项白名单、自定义开关）、`expectedRevision`/实例锁；密钥不写事件/日志；非法调用返回结构化错误。

### 14.3 模板库/端选项池首批内容

- **首批完整模板（3 个）**：
  1. `web-react-fastify-pg`「全栈 Web（React + Fastify + PostgreSQL）」：web=`React 18 + Vite + TypeScript`，api=`Node.js + Fastify + TypeScript`，db=`PostgreSQL`，infra=`Docker Compose`；
  2. `web-vue-spring-mysql`「前后端分离（Vue + Spring Boot + MySQL）」：web=`Vue 3 + Vite + TypeScript`，api=`Java 17 + Spring Boot`，db=`MySQL 8`，infra=`Docker Compose`；
  3. `api-only-fastapi-pg`「纯后端 API（FastAPI + PostgreSQL）」：api=`Python 3.12 + FastAPI`，db=`PostgreSQL`，infra=`Docker Compose`；
- **首批端选项池**：
  - frontend：`web-react`、`web-vue`、`web-next`（Next.js 14 + React + TypeScript）；
  - backend：`api-fastify`、`api-springboot`（Java 17 + Spring Boot）、`api-fastapi`（Python 3.12 + FastAPI）；
  - database：`db-postgres`、`db-mysql`、`db-sqlite`；
  - infra：`infra-docker-compose`（Docker Compose）；
- **资源清单字段（`BlueprintResourceDef` 扩展）**：`key`、`label`、`required?`、`description?`、`kind?: 'text' | 'url' | 'secret-ref' | 'choice'`、`options?: string[]`（choice 用）、`placeholder?`、`group?: 'env' | 'network' | 'database' | 'deploy'`；
- 首批常用资源 key 示例：`environment`（dev/staging/prod）、`repoUrl`、`domain`、`databaseUrl`、`envVars`（secret-ref/多行）、`ciPipeline`；
- 以上目录数据存放在「开发者模式」预设配置（模板/端选项/完整资源清单随预设发布，后续可由预设编辑器修改）。

### 14.4 自定义开关位置与命名

- **字段**：预设级 `allowCustomTemplate: boolean`，默认 `false`；
- **位置**：存放在「开发者模式」预设配置数据（`$DSH_HOME/dsh-workflow/presets.json` / 预设插件配置）；
- **不可覆盖**：列入预设 `overridable` 的不可覆盖/只读安全开关，节点级 `presetOverrides` 不得修改；UI 只读展示，Phase 3 预设编辑器可修改（修改需确认提示）。

### 14.5 结构化 criteria/resources 表单与资源要求交互

- **开关**：节点字段 `useStructuredConfig`，默认 `false`；关闭时仅用 Agent 风格字面量提示词（资源要求默认取上游蓝图 `resources`）；
- **开启后默认值**：`criteria` 四项（`correctness` / `tests` / `deployability` / `blueprintConformance`）默认均勾选 `true`；`resources` 默认 `[]`；
- **表单字段**：criteria 为 4 个带中文标签的复选；resources 为可增删/排序的行列表（每行 `key`、`label`、`required`、`description`、`kind`、`options?`），支持「从上游蓝图/预设 defaultResources 导入」；
- **获取渠道与校验**：
  - 审批节点工作台展示要求清单与进度（如 `已提供 2/3`、缺失项高亮）；用户逐项填写（`secret-ref` 字段用密钥引用输入/选择，明文不落盘）或通过对话由 Agent 调用 `provide_approval_resources` 写入；
  - 校验：`required` 项必须非空/有效 secretRef；只有清单内 key 可写；写入经实例锁；emit `resource/provided`；
  - 状态推进：缺失时预审 `revise`（`missingResources` 列出缺失项）并提示补充；全部齐全后可重新预审，预审可为 `pass`，再经人确认通过；已提供的值可在节点完成前修改并重新校验。

### 14.6 运行历史/回放中的展示形态

- **实例时间线**：按 `InstanceEvent` 顺序展示每条事件（时间、节点、类型图标、一句话摘要），可展开查看载荷；
- **节点工作台**：
  - 蓝图卡：显示当前 revision/status/端/资源与确认元数据；提供「历史版本」展开（来自 `nodeStates[nodeId].blueprintHistory`，每次冻结/改版保存完整快照）；
  - 评审轮次：按 round 分组展示 `preReview`（verdict/summary/issues）、人确认（verdict/comment/时间）、关联 `blueprintRevision`、注入的 feedback 与时间戳；可展开 JSON 详情；
  - 资源值：列表显示 key/label/是否已提供/脱敏值或 secretRef 引用，修改历史来自事件；
- **回放**：实例详情只读视图展示当前状态 + 时间线/历史版本展开，**不写回画布/不使用旧的 viewingRun 缓冲**；旧 run 保留在自动化页的旧运行记录入口。
- 为支持历史，`NodeInstanceState` 增加可选 `blueprintHistory?: ProjectBlueprint[]`（与 01 文档扩展字段兼容）。

### 14.7 `revertTargetNodeId` 候选范围与序列化

- **候选范围**：从当前审批节点反向遍历图，得到所有**可达的更早对话节点（chat）**；不包含当前节点、不包含非 chat 节点；
- **默认值**：`revertTargetNodeId` 为空/`null` = 自动解析为直接上游对话节点（沿反向边找最近 chat；若直接上游非 chat 则继续向上追溯最近 chat）；
- **序列化**：`revertTargetNodeId?: string | null`（节点 id 字符串）；保存/实例创建时校验必须是当前节点的可达上游 chat 节点，否则报错；
- **UI**：下拉第一项「自动（直接上游对话节点）」，其后按拓扑从近到远列出可达上游 chat 节点（显示 label + kind）；无候选时仅显示自动并提示。

### 14.8 「开发者模式」预设内容与工具入口

- **声明方式**：通过 bundle patch 插入 `@deepseek-ai/dsh-agent-preset` 行，`config.id: 'developer-mode'`，显示名「开发者模式」，order 建议 10；
- **插件工具入口**：我包新增子路径导出 `./tools`（`dsh-workflow/tools`），预设 `plugins` 中包含该入口，注册 `confirm_project_blueprint`、`provide_approval_resources` 两个工具；
- **基础编码工具集**：以宿主 `standard` 预设的编码工具为基线（`@deepseek-ai/dsh-persona`、shell/bash 或 pwsh、`tool-fs`、`tool-fs-search`、`tool-jobs`、`tool-schedule`、`skill-filesystem`、`tool-skill`、`tool-todo`、`tool-web` 等）+ persona 使用开发者模式系统提示词；
- **skills**：随包发布 `skills/developer-mode/SKILL.md`（包含蓝图沟通/确认流程、模板选择与确认后调用工具的要求），并通过 `skill-filesystem` 的 `customSkillDirs` 挂载；首批 skill 名如 `dsh-workflow-blueprint`；
- **系统提示词要点**：说明与用户确认需求后再选模板/蓝图；未经用户明确确认不得冻结蓝图；审阅/反馈时遵循固定 JSON 输出协议；不擅自切换预设或引入预设外工具/框架；
- **默认项声明**：`defaults` 含 systemPrompt、skills、tools、模板/端选项/资源清单/选择规则、阶段目录 `stages`、`commonPolicies`、`modePolicy`；`overridable` 仅开放声明过的项（见 14.10）；阶段目录结构与节点引用机制详见 04 文档第 4 节。

### 14.9 `instances/action` 业务载荷与事件枚举

- 所有业务动作走 `/dsh-workflow/instances/action`：
```ts
// 公共外层：{ instanceId, nodeId?, action, expectedRevision?, requestId?, payload? }

// action = 'submit-review'（对话节点提交评审）
payload: { summarySessionIds: string[], note?: string }

// action = 'confirm-review'（审批节点人确认）
payload: { verdict: 'pass' | 'revise', comment?: string, issues?: string[], preReviewRevision?: number }

// action = 'confirm-blueprint'（工作台确认蓝图）
payload: { blueprintRevision?: number, decision: 'confirm' | 'request-changes', comment?: string }

// action = 'provide-resources'（审批节点提供资源）
payload: { values: Record<string, string | { secretRef: string }>, note?: string }

// action = 'cancel'（终止实例）；/instances/cancel 作为便捷入口委托同一处理
payload: { reason?: string }
```
- **校验与幂等**：服务端验证实例/节点状态与动作合法性；`expectedRevision` 不匹配返回 409 + 最新实例；`requestId` 去重（实例内持久化最近 20 条请求结果，重复请求返回原结果）；动作统一在实例锁内执行；
- **事件枚举**：沿用 01 文档 §15.3 的 `InstanceEvent` 列表，业务事件载荷补充：`chat/submitted { summarySessionIds, note? }`、`review/pre_reviewed { verdict, summary, issueCount, blueprintRevision? }`、`review/confirmed { verdict, confirmedBy, comment?, issues? }`、`blueprint/confirmed { revision, templateId?, source, action, messageRef? }`、`resource/provided { keys }`、`feedback/injected { reviewNodeId, targetNodeId, round, summary? }`，与动作一一对应。

### 14.10 预设 `defaults` / `overridable` 字段清单与合并校验

- **首批可覆盖字段清单（developer-mode）**：
  1. `systemPrompt`（textarea，整体替换预先提示词；可查看默认值/恢复默认）；
  2. `promptAppend`（textarea，追加提示词）；
  3. `skills`（`skill-list` 多选，`allowedValues` = 预设内置 skills，仅可增删子集）；
  4. `tools`（`tool-list` 多选，`allowedValues` = 预设内置工具名单，仅可选择/移除，不可添加预设外工具）；
  5. `defaultTemplateIds`（`multiselect`，`allowedValues` = 预设模板 id 列表，限可用模板范围/默认模板）；
  6. `endOptionIds`（`multiselect`，`allowedValues` = 预设端选项 id 列表）；
  7. `defaultResources`（`resource-list`，行结构与 `BlueprintResourceDef` 一致）；
  8. `selectionRules`（textarea，蓝图选择/确认规则文本）；
  9. `stagePromptOverrides`（按 stageKey 的阶段提示词覆盖：`Record<stageKey, string>`，UI 为每个阶段一个 textarea，`allowedValues` = 预设阶段目录 key 列表）；
- **不可覆盖**：`allowCustomTemplate`（只读安全开关）、预设身份/`presetId` 本身；
- **合并/校验**：逐 key 覆盖——覆盖值整体替换预设默认值（数组/列表整组替换，不做隐式合并）；未知 key、类型不符、超出 `allowedValues` 均在节点保存时校验报错并拒绝该覆盖；合并结果 `effectivePresetConfig` 写入实例 `nodeStates[nodeId]` 快照；
- **UI**：Inspector 「预设默认项」区按 `overridable` 动态渲染控件、预填默认值、修改后标记「已覆盖」、支持逐项「恢复默认」（删除覆盖键）；可展开查看“预设默认值 vs 当前值”；控件类型：text/textarea/multiselect/skill-list/tool-list/resource-list；
- **校验入口**：节点保存时（前端 + 服务端保存工作流时）校验一次，实例创建/会话初始化/工具调用时使用 `effectivePresetConfig` 再校验。

### 14.11 派生预设：验证、id 规则与生命周期

- **Phase 0 验证**：在实现前验证宿主 `ctx.agentPresets.register(definition)` 在插件上下文中可运行时注册（已在 host `agent-preset-registry` 源码确认存在该方法；需确认跨 scope 可用性）；
- **派生 id 规则**：`<basePresetId>~<hash8>`，其中 `hash8 = sha256(basePresetId + canonicalJSON(hostCompositionOverrides)).slice(0,8)`；`hostCompositionOverrides` 包含节点生效的系统提示词（预设基础 systemPrompt + commonPolicies + 阶段提示词（若有 `stageKey`，含 `stagePromptOverrides`）+ 节点 systemPrompt/promptAppend 覆盖）及生效的 `skills`/`tools` 列表；因此不同 `stageKey`/阶段提示词/覆盖会得到不同派生 id，相同有效配置复用同一派生预设；
- **生命周期**：插件在会话创建前按需注册派生预设；宿主重启后从待恢复实例的 `effectivePresetConfig` 快照懒重建（或启动时扫描）；插件卸载时退回宿主注册 disposer；派生预设不持久化为用户预设，不进入预设列表供普通新建会话选择；
- **降级方案**：若验证发现插件无法运行时注册预设，则暂禁止 `systemPrompt`/`skills`/`tools` 覆盖（Inspector 置灰提示需要宿主扩展），其余数据类默认项（模板/端选项/资源/规则/promptAppend 上下文注入）保持可用。

### 14.12 已有会话与派生预设不一致的交互

- 选择已有会话时读取 `agentPresets.presetForSession(session)` 并与节点有效预设（无宿主组成覆盖 = 基础预设 id；有 = 派生 preset id）比对：
  - **匹配**：直接允许选择，记录会话预设；
  - **会话是基础预设而节点有派生预设（宿主组成覆盖）**：弹提示给出两选一：
    1. 「新建会话并应用当前覆盖」→ 按派生预设创建新会话（推荐默认按钮）；
    2. 「继续使用该会话（不应用提示词/skills/tools 覆盖）」→ 允许选择但会话条目记录 `presetApplied: 'base-only'`，工作台显示「未应用节点宿主组成覆盖」提示；插件侧数据类覆盖（模板库/资源/规则等）仍按节点有效配置生效；
  - **其他不相关预设**：阻止选择并提示仅能选择节点预设或其派生预设（需先调整节点预设或另选会话）；
- 不静默回退；选择结果与 `presetApplied` 写入实例 `nodeStates[nodeId].conversations` 审计。

> 内置流程相关的待细化项见 [`04-builtin-workflow-design.md`](./04-builtin-workflow-design.md)。
