# 内置流程设计确认稿

> 状态：设计确认稿（待实施）
>
> 前置与实施顺序：本文档描述基于对话工作流/评审门禁通用能力构建的**内置流程**（交付物二）。**依赖 [`01-workflow-instance-design.md`](./01-workflow-instance-design.md)（Instance 层）与 [`03-review-gate-workflow-design.md`](./03-review-gate-workflow-design.md)（通用节点与业务能力），实施顺序排在两者之后。**

## 1. 定位

- 这是本次改造的**第二个交付物**：基于 [`03-review-gate-workflow-design.md`](./03-review-gate-workflow-design.md) 的通用逻辑搭建的一条内置工作流；
- 采用**成熟研发阶段结构**（参考 TeamFlow 的软件研发流水线）：澄清/分诊 → PRD → 可选 UI/UX 设计 → 可选架构规划/脚手架 → 技术方案 → 开发 → QA 测试 → 产品验收；
- 像当前项目的内置示例一样随包发布（复用 `examples/` 中的只读模板机制：`examples/*.json` + `listExamples`/`readExample`），在工作流库中标记「内置」且只读；
- 用户打开后修改再保存，会另存为新的自定义工作流文件（不覆盖包内示例）；
- **默认预设**：这条流程中的对话节点、审批节点的 `presetId` 默认填入 `developer-mode`，对应会话默认运行在「开发者模式」预设下；用户打开后仍可改用其他预设（通用预设选择能力保留）。

## 2. 运行方式：定义模板 + 实例化运行

- 内置流程文档本身只是**定义模板**，不包含任何运行时数据：不预置具体会话 ID、蓝图冻结结果、评审轮次、资源值、预审/确认记录等；
- 每次点击「发起实例」都通过 [`01-workflow-instance-design.md`](./01-workflow-instance-design.md) 的 Instance 层创建一条新的独立实例：
  - 实例冻结该内置流程的定义快照；
  - 同一内置流程可同时存在多条实例，各自拥有独立的会话绑定、节点级蓝图、评审轮次、预审/人确认与资源值；
- 打开内置流程后，用户在工作区中选择/新建开发者模式会话，并在对话中产生并确认蓝图，后续按流程推进。

## 3. 成熟研发阶段结构

### 3.1 阶段划分

「开发者模式」预设内置一套**阶段目录（Stage Catalog）**，默认阶段集对应软件开发的完整研发链（参考 TeamFlow 的 `dev` 团队阶段定义）：

| 阶段 key | 名称 | 角色 | 可选性 / 激活条件 | 阶段产物（默认文件名） |
| --- | --- | --- | --- | --- |
| `triage` | 需求澄清与分诊 | 产品经理 | 必选（入口） | 澄清/分诊结果（见 3.4） |
| `prd` | PRD 产品需求 | 产品经理 | 必选 | `PRD.md`（含可测验收标准 AC） |
| `design` | UI/UX 设计 | UI/UX 设计师 | 可选（`needDesign`） | `DESIGN.md`（信息架构/视觉规范/交互） |
| `scaffold` | 架构规划/脚手架 | 架构师 | 可选（`needScaffold`，新项目） | `ARCHITECTURE.md` + 脚手架代码 |
| `tech` | 技术方案/架构蓝图 | 高级全栈工程师/架构师 | 必选 | `TECH.md` / 架构蓝图（含任务拆分） |
| `dev` | 开发 | 高级全栈工程师 | 必选（可按蓝图拆并行任务） | 实际代码 + 验证证据块 |
| `qa` | QA 测试 | QA 测试工程师 | 必选 | `QA-REPORT.md`（结构化缺陷） |
| `acceptance` | 产品验收 | 产品经理 | 必选 | `ACCEPTANCE.md` + 产品记忆更新 |

每个阶段在阶段目录中定义：

- **角色与阶段提示词**：角色身份、任务边界、工作方式；
- **产物契约**：需要产出的文件/交付物（名称、是否必选、落盘约定）；
- **完成自检清单**：转交下一阶段前必须自检核对的条目（供 review 门禁使用）；
- **交付证据要求**：如 dev/qa 阶段必须给出真实命令/输出/判据形式的证据块（防空交付/假完成）；
- **返工策略**：关联评审门禁的最大返工轮数（如 `qa` 默认 `maxRounds: 2`）；
- **激活方式**：`always` / `needDesign` / `needScaffold`（供内置流程条件分支使用）；
- **可选 skill 引用**：该阶段可用到的 skill（如需求澄清/蓝图确认）。

### 3.2 公共约束（Common Policies）

预设同时携带所有阶段共享的约束，拼入阶段提示词：

- **需求澄清/分诊**：先识别需求中的 blockers 并向用户澄清（用户答复作为权威输入），未澄清问题不带着假设开工；支持用户主动触发的头脑风暴技能（仅用户可调用，模型不可自触发，避免每个需求都被强制讨论）；
- **交付证据规范**：阶段结果需给出可复核证据（实际运行过的命令/测试结果/产物路径），不接受口头“已完成”；
- **产物落盘与写入范围**：阶段产物写入任务夹（见第 5 节产物约定），长期文档（如 `AGENTS.md`、`memory.md`）由对应阶段维护；不随意写入无关目录；
- **环境不可用策略**：同一命令重复出现相同环境错误时立即停下并如实汇报（不反复重试、不用猜测替代执行）；
- **上下文/token 卫生**：避免无意义整读/重复读；一次性写入优先等（对应 TeamFlow 的 token hygiene/one-shot write 纪律）。

### 3.3 交付判定与 QA 打回闭环

- **阶段交付判定**：review 门禁的 Agent 预审结合阶段 checklist + 产物/证据要求给出结论：产物缺失、无证据、未满足自检项应判 `revise`（进入下游前必须通过）；
- **QA 打回闭环**（对齐 TeamFlow 的 QA rework loop）：
  - QA 节点（审批节点）Agent 预审执行功能测试，输出结构化缺陷（P0-P3 严重级、模块、描述、复现/检测命令、通过判据、建议等）；
  - P0-P2 缺陷判定 `revise` 并打回 `dev` 节点修复，QA 复验最多 2 轮（`maxRounds: 2`）；超过上限转人工确认/终止；
  - P3 作为观察项记录，不阻塞通过；
  - 缺陷/问题在评审轮次时间线中可追溯（严重级、检测命令、通过判据等可写入 `issues` 的 detail/suggestion 或结构化扩展字段，沿用 03 文档 `verdict/issues` 协议）。

### 3.4 分诊、澄清与档位

- **入口阶段 `triage`**：负责需求澄清与分诊，输出结构化结果：
  ```ts
  {
    mode: 'full' | 'medium' | 'lite' | 'tech' | 'patch'
    needDesign: boolean
    needScaffold: boolean
    clarifiedRequirement: string
    blockers: Array<{ question: string; changes: string; rework: string }>
    artifactKind?: string       // 交付物形态（如 app / plugin / cli / lib ...）
  }
  ```
  澄清 blocker 未解决时提示用户回答；用户答复作为权威输入传给后续 PRD 阶段。
- **档位/可选阶段策略**：
  - `needDesign` / `needScaffold` 直接驱动内置流程中可选阶段的条件分支（用 `if/switch` 跳过或进入）；
  - `mode` 档位（full/medium/lite/tech/patch）及对应的阶段裁剪策略（类似 TeamFlow 的 `STAGE_POLICY`/`resolveStages`）作为**预设数据**保存（`modePolicy`），供后续扩展/多内置流程模板使用；
  - **v1 内置流程默认走 full 标准研发链**（仅按 `needDesign`/`needScaffold` 跳过可选阶段）；档位裁剪不在 v1 流程图中做多路分支。

## 4. 阶段目录放进「开发者模式」预设的实现

阶段目录是「开发者模式」预设配置的一部分，不是内置流程 JSON 里的长提示词堆叠。

### 4.1 数据存放与结构

- **内置默认数据**：随插件包发布的 TypeScript/JSON 数据模块（如 `src/presets/developer-mode.ts`，编译进 `lib/presets/developer-mode.js`），导出 `DEVELOPER_PRESET`：
  - `defaults`：`systemPrompt`、`promptAppend`、`skills`、`tools`、`defaultTemplateIds`、`endOptionIds`、`defaultResources`、`selectionRules`、`stages: DeveloperStage[]`、`commonPolicies`；
  - `overridable`：可覆盖字段元数据（含 `stagePromptOverrides` 等）；
  - `templates` / `endOptions`（完整模板、端选项池、资源清单）；
  - `allowCustomTemplate: false`（不可覆盖安全开关）；
  - `modePolicy`（档位→阶段裁剪策略数据，v1 预留）。
- **用户/预设编辑器覆盖**：`$DSH_HOME/dsh-workflow/presets.json` 保存用户对预设的修改（Phase 3 预设编辑器写入）；运行时 `loadPresetConfig()` 合并「内置默认数据 ⊕ 用户覆盖」，做 schema 校验（字段类型/阶段 key 唯一/产物定义合法等），失败时回退内置默认并记录诊断；
- **版本**：内置预设数据带 `version`；实例快照/`effectivePresetConfig` 记录解析时的预设配置与阶段解析结果，保证审计与可重现。

```ts
type DeveloperStage = {
  key: string                    // 'triage' | 'prd' | 'design' | 'scaffold' | 'tech' | 'dev' | 'qa' | 'acceptance'
  label: string
  role: string                   // '产品经理' | 'UI/UX 设计师' | '架构师' | '高级全栈工程师' | 'QA 测试工程师'
  optional?: boolean
  activation?: 'always' | 'needDesign' | 'needScaffold'
  prompt: string                 // 角色/任务/步骤/输出要求
  artifacts: Array<{ key: string; fileName: string; required: boolean }>
  checklist: string[]            // 完成自检 / review 门禁检查项
  evidenceRequired?: boolean     // 是否要求交付证据块
  rework?: { maxRounds?: number }
  skillRefs?: string[]
}
```

### 4.2 节点如何引用阶段目录

- 对话节点、审批节点的字段增加 `stageKey?: string`（引用所选预设阶段目录中的 key）；
- **内置流程 JSON 只保存 `stageKey` + 少量节点静态配置**（如审批节点额外提示词字面量、`maxRounds`、`revertTargetNodeId`、结构化 criteria/resources 开关），**不内嵌整段阶段提示词/产物契约**；
- Inspector 选择/展示阶段：调用预设信息接口（如 `POST /dsh-workflow/presets/detail { presetId }`）读取阶段目录摘要（label/role/artifacts/checklist），展示为只读阶段信息；节点保存与实例创建时校验 `stageKey` 必须存在于所选预设的阶段目录中；
- 节点的 `presetOverrides` 可按 03 文档机制覆盖预设默认项；其中新增可覆盖项 `stagePromptOverrides?: Record<stageKey, string>`（按阶段覆盖提示词文本，`allowedValues` 为阶段目录 key 列表），其余节点字面量配置（如审批 `prompt`）继续可用。

### 4.3 运行时解析与注入

1. **有效预设配置**：`effectivePresetConfig = merge(preset.defaults, node.presetOverrides)`（含 `stages` 目录与 `commonPolicies`）；
2. **阶段解析**：若节点声明 `stageKey`，从 `effectivePresetConfig.stages` 找到阶段定义，校验存在；否则使用无阶段默认配置；
3. **对话节点会话**：
   - 组合该节点的生效系统提示：`base systemPrompt + commonPolicies + stage.prompt（可被 stagePromptOverrides/节点 systemPrompt/promptAppend 覆盖）+ skills/tools 等有效配置`；
   - 阶段提示词属于宿主预设组成，按 03 文档 14.11 的「派生预设」机制：以 `developer-mode` 为基底生成节点专属派生预设（id 形如 `developer-mode~<hash>`，hash 包含生效 systemPrompt/promptAppend/skills/tools 即阶段提示词），创建会话时作为 `agentPreset` 使用；无任何组成覆盖且无阶段提示时为原预设 id；
   - 阶段提示词/清单在会话创建时注入生效；节点工作台显示当前阶段角色/产物要求/自检清单摘要（只读）。
4. **审批节点预审**：
   - 预审提示词由插件构造：节点字面量 `prompt` + 固定 JSON 输出协议 + 上游产出/蓝图快照 + 阶段 `checklist`/`artifacts`/`evidenceRequired` 要求；若节点未显式设 `maxRounds`，采用 `stage.rework.maxRounds`；
   - QA/acceptance 等角色阶段的特化要求写在该阶段提示词与 checklist 中，预审通过 03 文档的子智能体返回逻辑执行；
   - 评审结果仍按 03 文档固定 JSON 解析（`verdict/issues/...`）。
5. **工具/蓝图校验**：`confirm_project_blueprint` 等工具按 `effectivePresetConfig` 的模板/端选项/规则校验，与阶段目录同一份预设配置读取。

### 4.4 覆盖、审计与 UI

- **预设级编辑**：阶段目录本体（角色/产物/自检清单/公共约束）由 Phase 3 预设编辑器维护（写入 `presets.json` 用户覆盖）；节点级通过 `presetOverrides.stagePromptOverrides` 做阶段提示词覆盖；
- **快照与审计**：实例创建时冻结 `definitionSnapshot`（含节点 `stageKey` 与 `presetOverrides`）；实例节点运行态 `nodeStates[nodeId]` 记录 `effectivePresetConfig`、解析到的阶段信息（`stageKey`、阶段角色/产物/清单/提示词版本或快照）、派生预设 id；后续修改预设/节点配置不影响已创建实例；
- **UI 标记**：节点/实例节点显示阶段 badge（阶段名/角色），被覆盖项显示「已覆盖」并可查看默认值；
- **降级**：若宿主 `agentPresets.register` 不可用导致派生预设无法创建，按 03 文档 14.11 降级策略处理（同时影响阶段提示词的宿主组成注入方式，需在 Phase 0 验证）。

## 5. 内置流程编排（节点图映射）

采用**方式 A**：每个研发阶段对应「对话节点（角色工作会话）+ 审批节点（门禁：Agent 预审 + 人确认）」；QA 与验收直接由审批节点承担（其预审即执行 QA/验收检查）。

```
对话节点 triage（需求澄清与分诊）
        │
        ▼
对话节点 prd（产品经理） ──▶ 审批节点 prd-gate
        │
        ├─(needDesign?)─▶ 对话节点 design ──▶ 审批节点 design-gate ──┐
        │        └─────────────(跳过 design)────────────────────────┤
        │                                                           ▼
        ├─(needScaffold?)▶ 对话节点 scaffold ─▶ 审批节点 scaffold-gate ─┐
        │        └─────────────(跳过 scaffold)──────────────────────┤
        │                                                           ▼
对话节点 tech（技术方案/架构蓝图） ──▶ 审批节点 tech-gate
        │
        ▼
对话节点 dev（高级全栈；可按蓝图拆多会话/并行任务） ──▶ 审批节点 dev-gate
        │
        ▼
审批节点 qa（QA 测试：Agent 预审执行测试，输出缺陷）
        ├─ revise（P0-P2 缺陷，≤2 轮）──▶ 回到对话节点 dev（注入缺陷反馈）
        └─ pass ──▶ 审批节点 acceptance（产品验收 + 人确认 + memory/AGENTS 更新）
                        │
                        ▼
                      结束
```

- **条件跳过**：可选阶段 `design` / `scaffold` 由 `triage` 输出的 `needDesign` / `needScaffold` 经 `if/switch` 节点控制是否进入；
- **多会话/并行**：`dev` 节点可按技术方案拆分为多个子任务会话（后续可扩展为多个并行 dev 节点/会话）；会话勾选参与汇总后提交评审；
- **评审与返工**：每阶段审批节点 `pass` 推进下游；`revise` 默认回到直接上游对话节点（可配置更早目标），反馈注入该阶段对话会话并记录轮次；QA 阶段返工最多 2 轮，超出转人工；
- **产物目录约定（建议默认值，阶段目录中可配）**：
  - 实例任务夹：`<workspace>/docs/dsh-workflow/<instanceId>/<stageKey>/<fileName>`（如 `PRD.md`、`DESIGN.md`、`ARCHITECTURE.md`、`TECH.md`、`QA-REPORT.md`、`ACCEPTANCE.md`）；
  - 产品级长期文档：`AGENTS.md`、`memory.md`（由 tech/acceptance 等阶段按约定维护）；
  - 阶段产物路径与文件名保存在阶段目录 `artifacts` 中，可随预设配置调整。

## 6. 预置内容（静态配置）

内置流程文档中固化的内容：

- **节点与连线结构**：上述阶段对话节点 + 审批门禁节点 + 可选分支（if/switch）；具体节点数/命名在实现前按 Phase B-0 定稿；
- **节点静态配置**：
  - 场景（`scene`）、默认预设 `presetId: 'developer-mode'`、`stageKey`（对应阶段目录 key）；
  - 对话节点与审批节点均可按需预置 `presetOverrides`（包括 `stagePromptOverrides`、systemPrompt/skills/tools 等，前提是预设 `overridable` 声明；不填则继承预设默认）；
  - 审批节点的字面量 `prompt` 补充（评审规则 + 固定 JSON 输出协议）、可选结构化 `criteria` / `resources`、`revertTargetNodeId`、`maxRounds`（QA 节点默认 2）；
  - 资源类审批节点可按需预置 `resources` 要求获取清单；
- **通过预设引用的模板库/阶段目录**：完整模板、端选项池、资源清单、阶段目录（角色/提示词/产物/自检清单/公共约束）全部由「开发者模式」预设提供（见第 4 节与 03 文档第 9 节）。

## 7. 与「开发者模式」预设的关系

- 内置流程节点默认选择 `developer-mode` 预设；该预设需包含流程正常运作所需的约定工具（`confirm_project_blueprint`、`provide_approval_resources` 等）及对应提示词、skill、阶段目录；
- 「开发者模式」预设的声明、模板库、阶段目录、默认项覆盖与工具注册是通用能力（见 03 文档第 9 节与本文第 4 节），本内置流程只是默认引用它；
- 若用户在内置流程中切换其他预设：通用能力会校验所选预设存在及其工具能力；缺阶段目录/工具时按 03 文档的降级/提示策略处理（`stageKey` 仅对声明了阶段目录的预设有效）。

## 8. 与现有内置示例机制的衔接

- **发布位置**：在 `examples/` 下新增内置流程 JSON（使用 `chat` / `review` / `if` 等节点类型及 `stageKey` 字段）；
- **读取与列表**：沿用 `src/examples.ts`、`listExamples` / `readExample` 及工作流库的模板列举逻辑；模板行标记「内置」、无 `⋯` 菜单、只读；
- **加载与另存**：加载模板时 `workflowId = null`（未保存画布），保存时由宿主铸造新 id 另存为自定义工作流；不覆盖包内示例；
- **兼容旧示例**：现有 `examples/` 的旧节点类型示例继续可打开/保存/按旧路径试运行；
- **新内置流程走实例路径**：通过 Instance 层发起实例（见 01 文档）；在画布设计器中打开时作为普通定义可编辑/另存为。

## 9. 实现阶段（在 01、02 完成后）

### Phase B-0：阶段目录与内置流程定稿

- 定义「开发者模式」预设阶段目录：8 个阶段（triage/prd/design/scaffold/tech/dev/qa/acceptance）的角色、阶段提示词、产物契约（文件名/路径）、自检清单、证据要求、返工策略、公共约束、可选 skill 引用；
- 定义分诊/澄清输出结构与 `modePolicy` 数据；定义 QA 缺陷输出要求；
- 编写内置流程 JSON：`chat`/`review`/`if` 节点图，节点使用 `stageKey`、默认 `presetId: developer-mode`，配置 `maxRounds`、`revertTargetNodeId` 等。

### Phase B-1：内置流程发布与可运行

- 在 `examples/` 新增内置流程 JSON，接入 `listExamples`/`readExample` 与工作流库模板展示（内置只读）；
- 接入预设阶段目录加载/校验（内置数据 + `presets.json` 覆盖合并）与 `/dsh-workflow/presets/detail` 读取；
- 加载内置流程 → 发起实例 → 按阶段走通（triage/prd/门禁/可选分支/tech/dev/QA 打回闭环≤2/acceptance）→ 完成或取消；
- 验证保存时另存为新工作流、不修改示例文件；验证同一内置流程可并发发起多条独立实例。

### Phase B-2：完善与验收

- 补充默认提示词/资源示例与帮助文档中的内置流程说明；预设编辑器阶段目录维护（Phase 3）；
- 端到端验收（见第 10 节）。

## 10. 验收标准

1. 工作流库出现新的内置流程（标记「内置」且只读），现有内置示例仍可用；
2. 打开内置流程后其节点 `presetId` 默认指向 `developer-mode`，节点带正确 `stageKey`，可切换其他预设；
3. 阶段目录从预设读取：节点 Inspector 能看到阶段角色/产物/自检清单；节点保存/实例创建时校验 `stageKey`；
4. 点击发起实例可创建多条独立实例，实例冻结定义快照；实例间会话、阶段提示词、蓝图、评审轮次与返工互不影响；
5. 流程按成熟研发阶段走通：triage 澄清分诊 → 各阶段 chat+review 门禁（含可选 design/scaffold 条件分支）→ dev → QA（revise→dev ≤2 轮）→ acceptance；
6. QA 缺陷结构化输出/打回/复验闭环可用；人工确认环节可确认 `pass/revise`；
7. 修改内置流程后保存会另存为新工作流，不覆盖 `examples/` 文件；
8. 内置流程文档不包含任何运行时状态（会话 ID/蓝图/轮次/资源值等）；不内嵌整段阶段提示词（通过 `stageKey` 引用预设）。

## 11. 已确认决策

1. **内置流程作为独立交付物**：与通用能力（03 文档）分开维护与实施，排在其后。
2. **默认预设**：节点默认选择「开发者模式」（`presetId: 'developer-mode'`），通用预设选择能力保留。
3. **仅静态定义**：内置流程文档只含节点/连线与静态配置，不预置运行时数据。
4. **实例化运行**：每次发起通过 Instance 层创建独立实例，支持多实例并存。
5. **发布机制**：复用 `examples/` 内置示例机制（只读模板、另存为新工作流）。
6. **场景/模板不影响预设与工具集**：沿用 03 文档决策。
7. **阶段映射方式（方式 A）**：每个成熟研发阶段对应「对话节点（角色工作会话）+ 审批节点（Agent 预审 + 人确认门禁）」；QA/acceptance 由审批节点承担。
8. **研发阶段结构**：采用 8 阶段（triage、prd、design[可选]、scaffold[可选]、tech、dev、qa、acceptance），含角色、阶段提示词、产物契约、完成自检清单、交付证据要求、返工策略、公共约束。
9. **阶段目录归属**：阶段目录放在「开发者模式」预设中（随包内置数据 + `presets.json` 用户覆盖）；内置流程节点只保存 `stageKey` 引用，不内嵌阶段提示词；
10. **运行时阶段解析**：`effectivePresetConfig` 解析 `stageKey` 对应阶段，阶段提示词并入节点生效系统提示/派生预设；审批节点预审提示词拼接阶段 checklist/产物/证据要求；实例快照记录解析到的阶段信息与有效配置。
11. **可覆盖项**：预设 `overridable` 新增 `stagePromptOverrides`（按 stageKey 覆盖阶段提示词），其余 systemPrompt/skills/tools/模板/资源/规则等可覆盖项沿用 03 文档。
12. **QA 闭环**：QA 缺陷结构化（P0-P3、检测命令、通过判据等），`revise` 打回 dev，`maxRounds: 2`，P3 观察；超限转人工。
13. **澄清/分诊**：入口设 triage 阶段（澄清 blockers + 输出 mode/needDesign/needScaffold/clarifiedRequirement）；随预设提供仅用户可调用的头脑风暴 skill；档位裁剪策略作为预设数据保存，v1 内置流程走 full 链并按 `needDesign`/`needScaffold` 条件跳过可选阶段。
14. **产物目录**：默认 `<workspace>/docs/dsh-workflow/<instanceId>/<stageKey>/<fileName>`，产品级长期文档 `AGENTS.md`/`memory.md`；路径/文件名可在阶段目录 `artifacts` 配置。

## 12. 实施前仍需细化的小项

1. 各阶段提示词的完整文案（角色指令、输出格式、自检项、证据块格式；参考 TeamFlow 对应阶段的 prompt 并适配本插件的固定 JSON/审批协议）；
2. `modePolicy`（full/medium/lite/tech/patch 档位裁剪阶段集）的数据结构与后续多内置流程模板规划；
3. 分诊输出 schema 的精确字段/JSON 示例与澄清交互（blockers 未答完时的处理）；
4. QA 缺陷在 `issues` 中的结构化字段约定（defectId/严重级/检测命令/通过判据/状态）与解析校验规则；
5. 内置流程 JSON 的精确节点命名、连线与可选阶段 `if/switch` 分支图（Phase B-0 定稿）；
6. 阶段产物默认文件名/路径与 `AGENTS.md`/`memory.md` 托管段格式；
7. 仅用户可调用的头脑风暴 skill 内容与注册方式（`/developer-mode-brainstorm`）；
8. 预设信息接口 `POST /dsh-workflow/presets/detail` 的响应 schema 与 Inspector 阶段下拉交互细节。
