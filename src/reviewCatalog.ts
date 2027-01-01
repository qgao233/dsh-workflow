/**
 * Review-gate catalog + shared types (browser-safe: no node builtins).
 *
 * @module reviewCatalog
 */

/* ---------------------------- blueprint model ---------------------------- */

export type BlueprintResourceKind = 'text' | 'url' | 'secret-ref' | 'choice'

export interface BlueprintResourceDef {
  key: string
  label: string
  required?: boolean
  description?: string
  kind?: BlueprintResourceKind
  options?: string[]
  placeholder?: string
  group?: 'env' | 'network' | 'database' | 'deploy'
}

export type EndRole = 'frontend' | 'backend' | 'database' | 'mobile' | 'infra' | 'other'

export interface ProjectEnd {
  id: string
  role: EndRole
  framework: string
  language?: string
  toolchain?: string[]
  promptHints?: string[]
}

export interface ProjectTemplate {
  id: string
  name: string
  description?: string
  version: number
  ends: ProjectEnd[]
  resources: BlueprintResourceDef[]
}

export interface EndOption extends ProjectEnd {
  resources: BlueprintResourceDef[]
}

/** One deliverable file a developer-mode stage is expected to produce. */
export interface DeveloperStageArtifact {
  key: string
  fileName: string
  required: boolean
}

export type StageActivation = 'always' | 'needDesign' | 'needScaffold'

/** A mature-R&D stage from the developer-mode stage catalog (04 design §3–4). */
export interface DeveloperStage {
  key: string
  label: string
  role: string
  optional?: boolean
  activation?: StageActivation
  prompt: string
  artifacts: DeveloperStageArtifact[]
  checklist: string[]
  evidenceRequired?: boolean
  rework?: { maxRounds?: number }
  skillRefs?: string[]
}

export interface BlueprintResource extends BlueprintResourceDef {
  value?: string
  secretRef?: string
  fulfilled?: boolean
  notes?: string
}

export interface ProjectBlueprint {
  templateId?: string
  templateVersion?: number
  source: 'template' | 'composed' | 'custom'
  ends: ProjectEnd[]
  resources: BlueprintResource[]
  revision: number
  status: 'draft' | 'pending_confirmation' | 'frozen'
  confirmedBy?: 'user'
  confirmedAt?: string
  messageRef?: string
  changeNote?: string
}

/* ------------------------------ preset types ----------------------------- */

export interface PresetDefaults {
  systemPrompt?: string
  promptAppend?: string
  skills?: string[]
  tools?: string[]
  defaultTemplateIds?: string[]
  endOptionIds?: string[]
  defaultResources?: BlueprintResourceDef[]
  selectionRules?: string
  stagePromptOverrides?: Record<string, string>
  /** Stage catalog shipped with the preset (04 design). */
  stages?: DeveloperStage[]
  /** Shared constraints prepended to every stage prompt. */
  commonPolicies?: string[]
  /** Mode → stage keys policy data (v1 keeps the full chain). */
  modePolicy?: Record<string, string[]>
}

export type OverridableControl =
  | 'text'
  | 'textarea'
  | 'multiselect'
  | 'skill-list'
  | 'tool-list'
  | 'resource-list'
  | 'stage-prompts'

export interface OverridableField {
  key: keyof PresetDefaults & string
  label: string
  control: OverridableControl
  description?: string
  allowedValues?: string[]
}

export interface PresetDefinition {
  id: string
  name: string
  description?: string
  version: number
  /** Safety switch: custom blueprints stay refused while false. */
  allowCustomTemplate: boolean
  defaults: PresetDefaults
  overridable: OverridableField[]
  /** Full templates and end-option pool published by the preset. */
  templates: ProjectTemplate[]
  endOptions: EndOption[]
}

export interface EffectivePresetConfig extends PresetDefaults {
  presetId: string
  allowCustomTemplate: boolean
  version: number
  templates: ProjectTemplate[]
  endOptions: EndOption[]
  stages: DeveloperStage[]
  commonPolicies: string[]
  modePolicy: Record<string, string[]>
  /** Stage referenced by the node (if any) and its resolved prompt. */
  stageKey?: string
  stagePrompt?: string
}

export interface PresetResolution {
  ok: boolean
  errors: string[]
  effective: EffectivePresetConfig
  overriddenKeys: string[]
  /** Keys applied through a derived host preset (systemPrompt/promptAppend/skills/tools/stage). */
  hostOverrideKeys: string[]
  derivedPresetId?: string
}

/* ------------------------------ catalog data ----------------------------- */

const RES_ENVIRONMENT: BlueprintResourceDef = {
  key: 'environment',
  label: '运行环境',
  required: true,
  kind: 'choice',
  options: ['dev', 'staging', 'prod'],
  group: 'env',
}
const RES_REPO_URL: BlueprintResourceDef = {
  key: 'repoUrl',
  label: '代码仓库地址',
  required: true,
  kind: 'url',
  placeholder: 'https://github.com/org/repo',
  group: 'network',
}
const RES_DOMAIN: BlueprintResourceDef = {
  key: 'domain',
  label: '访问域名',
  kind: 'url',
  placeholder: 'https://example.com',
  group: 'network',
}
const RES_DATABASE_URL: BlueprintResourceDef = {
  key: 'databaseUrl',
  label: '数据库连接串',
  required: true,
  kind: 'secret-ref',
  description: '只填密钥引用（如 vault://... 或环境变量名），不存明文',
  group: 'database',
}
const RES_ENV_VARS: BlueprintResourceDef = {
  key: 'envVars',
  label: '环境变量与密钥引用',
  required: true,
  kind: 'secret-ref',
  description: '只填密钥引用清单，不存明文',
  group: 'env',
}
const RES_CI: BlueprintResourceDef = {
  key: 'ciPipeline',
  label: 'CI 流水线',
  kind: 'url',
  placeholder: 'https://ci.example.com/pipeline/123',
  group: 'deploy',
}

const WEB_RESOURCES = [RES_ENVIRONMENT, RES_REPO_URL, RES_DOMAIN, RES_ENV_VARS, RES_CI]
const API_RESOURCES = [RES_ENVIRONMENT, RES_REPO_URL, RES_DATABASE_URL, RES_ENV_VARS, RES_CI]
const DB_RESOURCES = [RES_DATABASE_URL]
const INFRA_RESOURCES = [RES_ENVIRONMENT, RES_CI]

/** Shipped complete templates (`developer-mode` preset). */
export const DEVELOPER_MODE_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'web-react-fastify-pg',
    name: '全栈 Web（React + Fastify + PostgreSQL）',
    description: '前后端一体的 Web 应用：React 前端、Fastify API、PostgreSQL 与 Docker Compose 部署',
    version: 1,
    ends: [
      { id: 'web', role: 'frontend', framework: 'React 18 + Vite + TypeScript', language: 'TypeScript', toolchain: ['Vite', 'React Router'] },
      { id: 'api', role: 'backend', framework: 'Node.js + Fastify + TypeScript', language: 'TypeScript', toolchain: ['Fastify', 'Prisma'] },
      { id: 'db', role: 'database', framework: 'PostgreSQL', toolchain: ['Docker'] },
      { id: 'infra', role: 'infra', framework: 'Docker Compose', toolchain: ['Docker Compose'] },
    ],
    resources: [RES_ENVIRONMENT, RES_REPO_URL, RES_DOMAIN, RES_DATABASE_URL, RES_ENV_VARS, RES_CI],
  },
  {
    id: 'web-vue-spring-mysql',
    name: '前后端分离（Vue + Spring Boot + MySQL）',
    description: 'Vue 3 前端、Java Spring Boot 后端与 MySQL 数据库',
    version: 1,
    ends: [
      { id: 'web', role: 'frontend', framework: 'Vue 3 + Vite + TypeScript', language: 'TypeScript', toolchain: ['Vite', 'Pinia'] },
      { id: 'api', role: 'backend', framework: 'Java 17 + Spring Boot', language: 'Java', toolchain: ['Maven', 'Spring Boot'] },
      { id: 'db', role: 'database', framework: 'MySQL 8', toolchain: ['Docker'] },
      { id: 'infra', role: 'infra', framework: 'Docker Compose', toolchain: ['Docker Compose'] },
    ],
    resources: [RES_ENVIRONMENT, RES_REPO_URL, RES_DOMAIN, RES_DATABASE_URL, RES_ENV_VARS, RES_CI],
  },
  {
    id: 'api-only-fastapi-pg',
    name: '纯后端 API（FastAPI + PostgreSQL）',
    description: '只有后端与数据库的 API 服务：Python FastAPI + PostgreSQL',
    version: 1,
    ends: [
      { id: 'api', role: 'backend', framework: 'Python 3.12 + FastAPI', language: 'Python', toolchain: ['uvicorn', 'SQLAlchemy'] },
      { id: 'db', role: 'database', framework: 'PostgreSQL', toolchain: ['Docker'] },
      { id: 'infra', role: 'infra', framework: 'Docker Compose', toolchain: ['Docker Compose'] },
    ],
    resources: [RES_ENVIRONMENT, RES_REPO_URL, RES_DATABASE_URL, RES_ENV_VARS, RES_CI],
  },
]

/** Shipped end-option pool (`developer-mode` preset). */
export const DEVELOPER_MODE_END_OPTIONS: EndOption[] = [
  { id: 'web-react', role: 'frontend', framework: 'React 18 + Vite + TypeScript', language: 'TypeScript', toolchain: ['Vite', 'React Router'], resources: WEB_RESOURCES },
  { id: 'web-vue', role: 'frontend', framework: 'Vue 3 + Vite + TypeScript', language: 'TypeScript', toolchain: ['Vite', 'Pinia'], resources: WEB_RESOURCES },
  { id: 'web-next', role: 'frontend', framework: 'Next.js 14 + React + TypeScript', language: 'TypeScript', toolchain: ['Next.js'], resources: WEB_RESOURCES },
  { id: 'api-fastify', role: 'backend', framework: 'Node.js + Fastify + TypeScript', language: 'TypeScript', toolchain: ['Fastify'], resources: API_RESOURCES },
  { id: 'api-springboot', role: 'backend', framework: 'Java 17 + Spring Boot', language: 'Java', toolchain: ['Maven', 'Spring Boot'], resources: API_RESOURCES },
  { id: 'api-fastapi', role: 'backend', framework: 'Python 3.12 + FastAPI', language: 'Python', toolchain: ['uvicorn'], resources: API_RESOURCES },
  { id: 'db-postgres', role: 'database', framework: 'PostgreSQL', toolchain: ['Docker'], resources: DB_RESOURCES },
  { id: 'db-mysql', role: 'database', framework: 'MySQL 8', toolchain: ['Docker'], resources: DB_RESOURCES },
  { id: 'db-sqlite', role: 'database', framework: 'SQLite', toolchain: [], resources: [] },
  { id: 'infra-docker-compose', role: 'infra', framework: 'Docker Compose', toolchain: ['Docker Compose'], resources: INFRA_RESOURCES },
]

export const DEVELOPER_MODE_SKILLS = ['dsh-workflow-blueprint']

export const DEVELOPER_MODE_TOOLS = [
  'confirm_project_blueprint',
  'provide_approval_resources',
  'bash',
  'pwsh',
  'read',
  'write',
  'edit',
  'apply_patch',
  'read_image',
  'glob',
  'grep',
  'job_output',
  'job_list',
  'job_kill',
  'schedule_create',
  'schedule_list',
  'schedule_view',
  'schedule_edit',
  'skill',
  'todo_write',
  'web_fetch',
  'web_search',
  'subagent',
  'subagent_fork',
  'ask_user_question',
]

/**
 * Stage catalog of the developer-mode preset. The prompts are deliberately
 * stored here (not in workflow JSON): workflows reference a stage by `stageKey`
 * and the effective preset config is snapshotted per instance.
 */
export const DEVELOPER_MODE_STAGES: DeveloperStage[] = [
  {
    key: 'triage',
    label: '需求澄清与分诊',
    role: '产品经理',
    activation: 'always',
    prompt: [
      '你是本流程的需求澄清与分诊产品经理。',
      '先识别会导致返工或方向错误的需求 blocker（目标不清、范围不清、交付形态不清、关键约束缺失），向用户提出具体问题并等待答复；用户答复是权威输入，不要带着未澄清的假设开工。',
      '澄清后输出结构化分诊结果（JSON）：{ "mode": "full|medium|lite|tech|patch", "needDesign": boolean, "needScaffold": boolean, "clarifiedRequirement": string, "artifactKind": string, "blockers": [{ "question": string, "changes": string, "rework": string }] }。',
      'needDesign 表示是否需要 UI/UX 设计阶段，needScaffold 表示是否需要架构规划/脚手架阶段；v1 默认走 full 研发链。',
    ].join('\n'),
    artifacts: [{ key: 'triage', fileName: 'TRIAGE.md', required: true }],
    checklist: [
      '已识别并逐条向用户澄清需求 blocker，用户答复已记录',
      '已输出 mode / needDesign / needScaffold / clarifiedRequirement / blockers 结构化结果',
      '范围、交付物形态与关键约束没有遗留未确认的假设',
    ],
    skillRefs: ['dsh-workflow-blueprint'],
  },
  {
    key: 'prd',
    label: 'PRD 产品需求',
    role: '产品经理',
    activation: 'always',
    prompt: [
      '你是本流程的 PRD 产品经理。依据分诊结论与用户答复，产出可评审、可测试的产品需求文档 PRD.md。',
      'PRD 必须包含：目标与背景、用户与场景、范围与非目标、功能需求、可测验收标准（每条 AC 带编号与验证方式）、风险与依赖。',
      '只写需求与验收口径，不提前锁定未经确认的技术实现；不得引入蓝图范围之外的产品承诺。',
    ].join('\n'),
    artifacts: [{ key: 'prd', fileName: 'PRD.md', required: true }],
    checklist: [
      '目标、范围、非目标与关键约束清晰',
      '每条功能需求都可追溯到可测验收标准（AC）',
      '不存在无法验证的模糊表述与未确认假设',
    ],
  },
  {
    key: 'design',
    label: 'UI/UX 设计',
    role: 'UI/UX 设计师',
    optional: true,
    activation: 'needDesign',
    prompt: [
      '你是本流程的 UI/UX 设计师。依据 PRD 与已确认蓝图，产出 DESIGN.md。',
      'DESIGN.md 需覆盖信息架构、关键页面/流程、视觉规范（排版、色彩、状态）与交互说明，并说明与蓝图技术选型的兼容性。',
      '设计应可直接指导开发，避免只给风格形容词。',
    ].join('\n'),
    artifacts: [{ key: 'design', fileName: 'DESIGN.md', required: true }],
    checklist: [
      '信息架构、关键页面与交互流程完整',
      '视觉规范可落地（排版、色彩、状态、组件约束）',
      '设计范围与 PRD 的验收标准一致，无越界新增',
    ],
  },
  {
    key: 'scaffold',
    label: '架构规划/脚手架',
    role: '架构师',
    optional: true,
    activation: 'needScaffold',
    prompt: [
      '你是本流程的架构师。依据 PRD、已确认蓝图与（若有）设计稿，产出 ARCHITECTURE.md 并搭建可运行的项目脚手架。',
      'ARCHITECTURE.md 需说明目录结构、模块边界、数据流、关键依赖、运行与构建方式，以及脚手架验证结果。',
      '技术选型必须落在已确认蓝图范围内；确需调整时先反馈用户重新确认蓝图。',
    ].join('\n'),
    artifacts: [{ key: 'architecture', fileName: 'ARCHITECTURE.md', required: true }],
    checklist: [
      '目录结构、模块边界与数据流明确',
      '运行/构建/测试方式可执行并有验证证据',
      '脚手架与已确认蓝图的技术选型一致',
    ],
    evidenceRequired: true,
  },
  {
    key: 'tech',
    label: '技术方案/架构蓝图',
    role: '高级全栈工程师/架构师',
    activation: 'always',
    prompt: [
      '你是本流程的技术方案负责人。依据 PRD、蓝图与已确认的设计/架构，产出 TECH.md 技术方案与任务拆分。',
      'TECH.md 需包含：技术选型与理由、模块与接口设计、数据模型、目录结构、任务拆分（可并行项与依赖）、测试策略、部署与运行方式、风险与回滚。',
      '方案必须遵守已确认蓝图；与蓝图不一致的地方必须显式指出并等待重新确认。',
    ].join('\n'),
    artifacts: [{ key: 'tech', fileName: 'TECH.md', required: true }],
    checklist: [
      '技术选型与蓝图一致并说明理由',
      '任务拆分有清晰边界、依赖与可验证完成条件',
      '测试、运行/部署与风险应对可执行',
    ],
  },
  {
    key: 'dev',
    label: '开发',
    role: '高级全栈工程师',
    activation: 'always',
    prompt: [
      '你是本流程的高级全栈工程师。按 TECH.md 的任务拆分实现功能，并保持代码与已确认蓝图一致。',
      '完成后必须给出可复核证据块：实际运行过的安装/构建/测试命令、输出摘要、产物路径与判据；不接受口头“已完成”。',
      '收到评审打回意见时逐条修复，说明每条的改动与验证结果，再重新提交评审。',
    ].join('\n'),
    artifacts: [{ key: 'dev-evidence', fileName: 'DEV-EVIDENCE.md', required: true }],
    checklist: [
      'PRD/TECH 中承诺的功能已实现且范围一致',
      '实际运行构建与测试，并有命令/输出/路径形式的证据块',
      '未引入蓝图之外的框架、工具或部署组件',
    ],
    evidenceRequired: true,
    rework: { maxRounds: 2 },
  },
  {
    key: 'qa',
    label: 'QA 测试',
    role: 'QA 测试工程师',
    activation: 'always',
    prompt: [
      '你是本流程的 QA 测试工程师。依据 PRD 验收标准与 TECH.md 执行功能/回归验证，产出 QA-REPORT.md。',
      '缺陷按 P0–P3 分级：P0 崩溃/数据损坏，P1 核心功能不可用，P2 重要功能缺陷或验收标准不满足，P3 观察项；P3 记录但不阻塞通过。',
      '每个阻塞缺陷必须在 issues[].detail 中写明：缺陷编号、严重级、模块、复现/检测命令、实际结果、通过判据；建议字段给出修复方向。',
      '只要有 P0–P2 缺陷，verdict 必须为 revise 并打回开发节点；修复后复验，最多 2 轮，超过转人工确认或终止。',
    ].join('\n'),
    artifacts: [{ key: 'qa-report', fileName: 'QA-REPORT.md', required: true }],
    checklist: [
      '逐条验证 PRD 验收标准并记录结果',
      'P0–P2 缺陷均有复现/检测命令与通过判据',
      '测试命令与输出证据可复核，非口头结论',
    ],
    evidenceRequired: true,
    rework: { maxRounds: 2 },
  },
  {
    key: 'acceptance',
    label: '产品验收',
    role: '产品经理',
    activation: 'always',
    prompt: [
      '你是本流程的产品验收负责人。依据 PRD 验收标准、QA 报告与交付证据，产出 ACCEPTANCE.md。',
      '逐条标注验收结论（通过/不通过及依据）。不通过时说明与 PRD 的差距并打回对应阶段。',
      '验收通过后更新产品级长期文档（如 AGENTS.md、memory.md）中需要沉淀的约定与记忆，并说明更新内容。',
    ].join('\n'),
    artifacts: [{ key: 'acceptance', fileName: 'ACCEPTANCE.md', required: true }],
    checklist: [
      'PRD 验收标准逐条核对并给出结论与依据',
      'QA 阻塞缺陷已关闭或有明确处置结论',
      '需要沉淀的长期文档已更新并说明',
    ],
    evidenceRequired: true,
    rework: { maxRounds: 2 },
  },
]

/** Shared constraints prepended to every stage prompt (04 design §3.2). */
export const DEVELOPER_MODE_COMMON_POLICIES = [
  '需求澄清/分诊：先识别并澄清需求 blocker，用户答复作为权威输入，不带未澄清假设开工。',
  '交付证据规范：阶段结果必须给出可复核证据（实际运行过的命令/测试结果/产物路径），不接受口头“已完成”。',
  '产物落盘与写入范围：阶段产物写入任务夹，长期文档（AGENTS.md、memory.md）由对应阶段维护；不随意写入无关目录。',
  '环境不可用策略：同一命令重复出现相同环境错误时立即停下并如实汇报，不反复重试、不用猜测替代执行。',
  '上下文/token 卫生：避免无意义整读与重复读取，一次性写入优先。',
  '预设约束：不擅自切换预设，不引入预设之外的框架、工具或 skill；蓝图变更需重新经用户确认。',
]

export const DEVELOPER_MODE_MODE_POLICY: Record<string, string[]> = {
  full: ['triage', 'prd', 'design', 'scaffold', 'tech', 'dev', 'qa', 'acceptance'],
  medium: ['triage', 'prd', 'tech', 'dev', 'qa', 'acceptance'],
  lite: ['triage', 'prd', 'tech', 'dev', 'qa', 'acceptance'],
  tech: ['triage', 'tech', 'dev', 'qa', 'acceptance'],
  patch: ['triage', 'dev', 'qa', 'acceptance'],
}

export const DEVELOPER_MODE_SYSTEM_PROMPT = [
  '你是「开发者模式」工作流会话中的研发协作 Agent。',
  '先与用户澄清需求，再从预设的模板库或端选项池中给出方案建议（端、框架与完整资源清单），不要引入预设之外的框架或工具。',
  '方案得到用户明确确认后，调用 confirm_project_blueprint 工具写入结构化蓝图；未经用户明确确认不得冻结蓝图（省略 confirmation 或仅传待确认信息）。',
  '提供配置/资源时只填写密钥引用（如 vault://... 或环境变量名），不得写入明文密钥；需要写入时调用 provide_approval_resources。',
  '收到评审意见返工时，按意见逐条修改并说明改动，再重新提交评审。',
  '评审类任务必须只输出约定格式的 JSON。',
].join('\n')

export const DEVELOPER_MODE_SELECTION_RULES = [
  '候选范围仅限预设中的完整模板与端选项池；',
  '优先推荐与用户需求最接近的完整模板，需求不匹配时再从端选项池组合；',
  '自定义方案（source=custom）当前不启用；',
  '蓝图必须经用户明确确认后才能冻结，修改需重新确认并产生新的 revision。',
].join('\n')

export const DEVELOPER_MODE_PRESET: PresetDefinition = {
  id: 'developer-mode',
  name: '开发者模式',
  description: '带模板库、端选项池与蓝图工具的开发协作预设',
  version: 1,
  allowCustomTemplate: false,
  templates: DEVELOPER_MODE_TEMPLATES,
  endOptions: DEVELOPER_MODE_END_OPTIONS,
  defaults: {
    systemPrompt: DEVELOPER_MODE_SYSTEM_PROMPT,
    promptAppend: '',
    skills: [...DEVELOPER_MODE_SKILLS],
    tools: [...DEVELOPER_MODE_TOOLS],
    defaultTemplateIds: DEVELOPER_MODE_TEMPLATES.map((t) => t.id),
    endOptionIds: DEVELOPER_MODE_END_OPTIONS.map((o) => o.id),
    defaultResources: [],
    selectionRules: DEVELOPER_MODE_SELECTION_RULES,
    stagePromptOverrides: {},
    stages: DEVELOPER_MODE_STAGES,
    commonPolicies: DEVELOPER_MODE_COMMON_POLICIES,
    modePolicy: DEVELOPER_MODE_MODE_POLICY,
  },
  overridable: [
    { key: 'systemPrompt', label: '系统提示词', control: 'textarea', description: '整体替换预设系统提示词' },
    { key: 'promptAppend', label: '追加提示词', control: 'textarea', description: '附加在系统提示词之后的补充说明' },
    { key: 'skills', label: 'Skills', control: 'skill-list', description: '仅可从预设内置 skills 中增删', allowedValues: [...DEVELOPER_MODE_SKILLS] },
    { key: 'tools', label: 'Tools', control: 'tool-list', description: '仅可从预设内置工具名单中选择/移除', allowedValues: [...DEVELOPER_MODE_TOOLS] },
    { key: 'defaultTemplateIds', label: '可用模板', control: 'multiselect', allowedValues: DEVELOPER_MODE_TEMPLATES.map((t) => t.id) },
    { key: 'endOptionIds', label: '可用端选项', control: 'multiselect', allowedValues: DEVELOPER_MODE_END_OPTIONS.map((o) => o.id) },
    { key: 'defaultResources', label: '默认资源要求', control: 'resource-list' },
    { key: 'selectionRules', label: '蓝图选择规则', control: 'textarea' },
    {
      key: 'stagePromptOverrides',
      label: '阶段提示词覆盖',
      control: 'stage-prompts',
      description: '按 stageKey 覆盖阶段提示词；键必须是预设阶段目录中的 key',
      allowedValues: DEVELOPER_MODE_STAGES.map((stage) => stage.key),
    },
  ],
}

export function presetById(id: string | undefined): PresetDefinition | undefined {
  const presetId = typeof id === 'string' && id.trim() !== '' ? id.trim() : DEVELOPER_MODE_PRESET.id
  return presetId === DEVELOPER_MODE_PRESET.id ? DEVELOPER_MODE_PRESET : undefined
}

/** Find a stage in an effective preset config by key. */
export function stageOfPreset(effective: EffectivePresetConfig, stageKey: string | undefined): DeveloperStage | undefined {
  const key = typeof stageKey === 'string' ? stageKey.trim() : ''
  if (key === '') return undefined
  return (effective.stages ?? []).find((stage) => stage.key === key)
}


/* --------------------------- pure preset helpers ------------------------- */

/* ---------------------------- preset resolution -------------------------- */


export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export function validateOverrideValue(field: OverridableField, value: unknown): string | undefined {
  switch (field.control) {
    case 'text':
    case 'textarea':
      return typeof value === 'string' ? undefined : `${field.label} 必须是字符串`
    case 'multiselect':
    case 'skill-list':
    case 'tool-list': {
      if (!isStringArray(value)) return `${field.label} 必须是字符串数组`
      if (field.allowedValues !== undefined) {
        const allowed = new Set(field.allowedValues)
        const bad = value.filter((item) => !allowed.has(item))
        if (bad.length > 0) return `${field.label} 超出允许范围：${bad.join(', ')}`
      }
      return undefined
    }
    case 'resource-list': {
      if (!Array.isArray(value)) return `${field.label} 必须是资源定义数组`
      for (const item of value) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) return `${field.label} 条目格式无效`
        const def = item as Record<string, unknown>
        if (typeof def.key !== 'string' || def.key.trim() === '') return `${field.label} 条目缺少 key`
        if (typeof def.label !== 'string' || def.label.trim() === '') return `${field.label} 条目缺少 label`
      }
      return undefined
    }
    case 'stage-prompts': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return `${field.label} 必须是 { stageKey: 提示词 } 对象`
      }
      const allowed = field.allowedValues === undefined ? undefined : new Set(field.allowedValues)
      for (const [key, text] of Object.entries(value as Record<string, unknown>)) {
        if (allowed !== undefined && !allowed.has(key)) return `${field.label} 含未知阶段：${key}`
        if (typeof text !== 'string') return `${field.label}.${key} 必须是字符串`
      }
      return undefined
    }
    default:
      return undefined
  }
}

export function allowedTemplates(effective: EffectivePresetConfig): ProjectTemplate[] {
  const allowed = effective.allowCustomTemplate ? undefined : new Set(effective.defaultTemplateIds ?? [])
  return (effective.templates ?? DEVELOPER_MODE_TEMPLATES).filter((tpl) => allowed === undefined || allowed.has(tpl.id))
}

export function allowedEndOptions(effective: EffectivePresetConfig): EndOption[] {
  const allowed = new Set(effective.endOptionIds ?? [])
  return (effective.endOptions ?? DEVELOPER_MODE_END_OPTIONS).filter((opt) => allowed.has(opt.id))
}

/** Text prepended to a stage's prompt: shared policies + node prompt additions. */
export function stagePromptText(effective: EffectivePresetConfig, stageKey: string | undefined): string | undefined {
  const stage = stageOfPreset(effective, stageKey)
  if (stage === undefined) return undefined
  const override = effective.stagePromptOverrides?.[stage.key]
  return typeof override === 'string' && override.trim() !== '' ? override.trim() : stage.prompt
}

/* --------------------------- revert-target lookup ------------------------- */

export interface GraphDocLike {
  nodes: Array<{ id: string; data?: { kind?: string; label?: string } }>
  edges: Array<{ source: string; target: string; sourceHandle?: string }>
}

/** Upstream chat nodes reachable from a review node, nearest first. */
export function upstreamChatCandidates(
  doc: GraphDocLike,
  reviewNodeId: string,
): Array<{ id: string; label: string; kind: string; distance: number }> {
  const kindOf = new Map(doc.nodes.map((node) => [node.id, node.data?.kind ?? '']))
  const labelOf = new Map(doc.nodes.map((node) => [node.id, node.data?.label ?? node.id]))
  const incoming = new Map<string, string[]>()
  for (const edge of doc.edges) {
    const list = incoming.get(edge.target) ?? []
    list.push(edge.source)
    incoming.set(edge.target, list)
  }
  const visited = new Set<string>([reviewNodeId])
  let frontier = [reviewNodeId]
  const found: Array<{ id: string; label: string; kind: string; distance: number }> = []
  let distance = 0
  while (frontier.length > 0) {
    distance += 1
    const next: string[] = []
    for (const id of frontier) {
      for (const source of incoming.get(id) ?? []) {
        if (visited.has(source)) continue
        visited.add(source)
        next.push(source)
        if (kindOf.get(source) === 'chat') {
          found.push({ id: source, label: labelOf.get(source) ?? source, kind: 'chat', distance })
        }
      }
    }
    frontier = next
  }
  return found.sort((a, b) => a.distance - b.distance)
}

/** Resolve the effective revert target (configured id or nearest upstream chat). */
export function resolveRevertTargetNodeId(
  doc: GraphDocLike,
  reviewNodeId: string,
  configured?: string | null,
): { ok: true; targetId: string | null } | { ok: false; error: string } {
  const candidates = upstreamChatCandidates(doc, reviewNodeId)
  if (configured !== undefined && configured !== null && configured.trim() !== '') {
    const match = candidates.find((item) => item.id === configured)
    if (match === undefined) return { ok: false, error: `回退目标必须是可达的上游对话节点：${configured}` }
    return { ok: true, targetId: match.id }
  }
  return { ok: true, targetId: candidates[0]?.id ?? null }
}

/* --------------------------- resource requirements ------------------------ */

export interface ResourceLikeNode {
  data?: { useStructuredConfig?: boolean; resources?: BlueprintResourceDef[] }
}

/**
 * The requirement list an approval node checks: its own structured `resources`
 * when `useStructuredConfig` is on, else (or when empty) the upstream
 * blueprint's complete resource list.
 */
export function reviewRequiredResources(
  node: ResourceLikeNode,
  upstreamBlueprint?: ProjectBlueprint | null,
): BlueprintResourceDef[] {
  const configured = node.data?.resources ?? []
  if (node.data?.useStructuredConfig === true && configured.length > 0) return configured
  const fromBlueprint = upstreamBlueprint?.resources ?? []
  return fromBlueprint.map((res) => ({
    key: res.key,
    label: res.label,
    ...(res.required === undefined ? {} : { required: res.required }),
    ...(res.description === undefined ? {} : { description: res.description }),
    ...(res.kind === undefined ? {} : { kind: res.kind }),
    ...(res.options === undefined ? {} : { options: res.options }),
    ...(res.placeholder === undefined ? {} : { placeholder: res.placeholder }),
    ...(res.group === undefined ? {} : { group: res.group }),
  }))
}

function normalizeResourceInput(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry.trim()
  if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
    const ref = (entry as Record<string, unknown>).secretRef
    if (typeof ref === 'string') return ref.trim()
  }
  return undefined
}

/** Normalize provided values ({secretRef} objects included) and list missing required keys. */
export function normalizeProvidedResources(
  defs: BlueprintResourceDef[],
  values: Record<string, unknown>,
  existing: Record<string, string> = {},
): { errors: string[]; updated: Record<string, string>; missing: string[] } {
  const errors: string[] = []
  const updated: Record<string, string> = { ...existing }
  const defByKey = new Map(defs.map((def) => [def.key, def]))
  for (const [key, raw] of Object.entries(values)) {
    const def = defByKey.get(key)
    if (def === undefined) {
      errors.push(`资源项不在要求清单内：${key}`)
      continue
    }
    const normalized = normalizeResourceInput(raw)
    if (normalized === undefined) {
      errors.push(`资源项 ${key} 的值格式无效`)
      continue
    }
    if (normalized === '') continue
    if (def.kind === 'secret-ref' && !normalized.toLowerCase().startsWith('secretref:')) {
      updated[key] = `secretRef:${normalized}`
    } else {
      updated[key] = normalized
    }
    if (def.kind === 'choice' && def.options !== undefined && def.options.length > 0) {
      const value = updated[key]!.replace(/^secretRef:/i, '')
      if (!def.options.includes(value)) errors.push(`资源项 ${key} 必须是 ${def.options.join(' / ')} 之一`)
    }
  }
  const missing = defs
    .filter((def) => def.required === true)
    .filter((def) => {
      const value = updated[def.key]
      return value === undefined || value.trim() === '' || value === 'secretRef:'
    })
    .map((def) => def.key)
  return { errors, updated, missing }
}

/** Display-safe rendering of a stored resource value (secret refs never show plaintext). */
export function maskResourceValue(def: BlueprintResourceDef, value: string | undefined): string {
  if (value === undefined || value.trim() === '') return ''
  if (def.kind === 'secret-ref' || value.toLowerCase().startsWith('secretref:')) return '（密钥引用已记录）'
  return value
}
