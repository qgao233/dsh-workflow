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
}

export type OverridableControl = 'text' | 'textarea' | 'multiselect' | 'skill-list' | 'tool-list' | 'resource-list'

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
  /** Safety switch: custom blueprints stay refused while false. */
  allowCustomTemplate: boolean
  defaults: PresetDefaults
  overridable: OverridableField[]
}

export interface EffectivePresetConfig extends PresetDefaults {
  presetId: string
  allowCustomTemplate: boolean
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
  'read_file',
  'write_file',
  'edit_file',
  'list_directory',
  'search_files',
  'job',
  'schedule',
  'skill',
  'todo_write',
  'web_fetch',
  'web_search',
  'subagent',
  'subagent_fork',
  'ask_user_question',
]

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
  allowCustomTemplate: false,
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
  ],
}

export function presetById(id: string | undefined): PresetDefinition | undefined {
  const presetId = typeof id === 'string' && id.trim() !== '' ? id.trim() : DEVELOPER_MODE_PRESET.id
  return presetId === DEVELOPER_MODE_PRESET.id ? DEVELOPER_MODE_PRESET : undefined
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
    default:
      return undefined
  }
}

export function allowedTemplates(effective: EffectivePresetConfig): ProjectTemplate[] {
  const allowed = effective.allowCustomTemplate ? undefined : new Set(effective.defaultTemplateIds ?? [])
  return DEVELOPER_MODE_TEMPLATES.filter((tpl) => allowed === undefined || allowed.has(tpl.id))
}

export function allowedEndOptions(effective: EffectivePresetConfig): EndOption[] {
  const allowed = new Set(effective.endOptionIds ?? [])
  return DEVELOPER_MODE_END_OPTIONS.filter((opt) => allowed.has(opt.id))
}

