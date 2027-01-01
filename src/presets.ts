/**
 * Host-side preset configuration store + derived-preset registration.
 *
 * The shipped `developer-mode` preset lives in `reviewCatalog.ts`. This module
 * merges user edits from `$DSH_HOME/dsh-workflow/presets.json` over that
 * built-in definition, validates them, and builds/registers derived host
 * presets (`developer-mode~<hash8>`) when a node overrides host composition
 * fields (system prompt / skills / tools / stage prompt).
 *
 * @module presets
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEVELOPER_MODE_PRESET,
  DEVELOPER_MODE_SKILLS,
  DEVELOPER_MODE_TOOLS,
  allowedEndOptions,
  allowedTemplates,
  canonicalJson,
  type BlueprintResourceDef,
  type DeveloperStage,
  type EffectivePresetConfig,
  type EndOption,
  type PresetDefaults,
  type PresetDefinition,
  type PresetResolution,
  type ProjectTemplate,
} from './reviewCatalog.js'

/* ------------------------------ storage types ----------------------------- */

export interface PresetEdit {
  allowCustomTemplate?: boolean
  defaults?: Partial<PresetDefaults>
  templates?: ProjectTemplate[]
  endOptions?: EndOption[]
  stages?: DeveloperStage[]
  commonPolicies?: string[]
  modePolicy?: Record<string, string[]>
  updatedAt?: string
}

interface PresetStoreFile {
  version: 1
  presets: Record<string, PresetEdit>
}

const PRESET_EDIT_DEFAULT_KEYS = new Set([
  'systemPrompt',
  'promptAppend',
  'skills',
  'tools',
  'defaultTemplateIds',
  'endOptionIds',
  'defaultResources',
  'selectionRules',
  'stagePromptOverrides',
])

const RESOURCE_KINDS = new Set(['text', 'url', 'secret-ref', 'choice'])
const STAGE_ACTIVATIONS = new Set(['always', 'needDesign', 'needScaffold'])

export function presetSettingsFile(): string {
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-workflow', 'presets.json')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function readStore(): { store: PresetStoreFile; problem?: string } {
  const file = presetSettingsFile()
  if (!existsSync(file)) return { store: { version: 1, presets: {} } }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!isRecord(raw) || !isRecord(raw.presets)) return { store: { version: 1, presets: {} }, problem: 'presets.json 结构无效，已回退内置预设' }
    return { store: { version: 1, presets: raw.presets as Record<string, PresetEdit> } }
  } catch (error) {
    return { store: { version: 1, presets: {} }, problem: `presets.json 读取失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

/* ------------------------------ validation -------------------------------- */

function validateResourceDefs(raw: unknown, label: string, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push(`${label} 必须是数组`)
    return
  }
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`${label}[${index}] 必须是对象`)
      return
    }
    if (typeof item.key !== 'string' || item.key.trim() === '') errors.push(`${label}[${index}] 缺少 key`)
    else if (seen.has(item.key)) errors.push(`${label} 的 key 重复：${item.key}`)
    else seen.add(item.key)
    if (typeof item.label !== 'string' || item.label.trim() === '') errors.push(`${label}[${index}] 缺少 label`)
    if (item.required !== undefined && typeof item.required !== 'boolean') errors.push(`${label}[${index}].required 必须是布尔值`)
    if (item.kind !== undefined && (typeof item.kind !== 'string' || !RESOURCE_KINDS.has(item.kind))) {
      errors.push(`${label}[${index}].kind 必须是 text/url/secret-ref/choice`)
    }
    if (item.options !== undefined && !isStringArray(item.options)) errors.push(`${label}[${index}].options 必须是字符串数组`)
  })
}

function validateEnds(raw: unknown, label: string, errors: string[]): void {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push(`${label} 必须是非空数组`)
    return
  }
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`${label}[${index}] 必须是对象`)
      return
    }
    for (const key of ['id', 'role', 'framework'] as const) {
      if (typeof item[key] !== 'string' || item[key].trim() === '') errors.push(`${label}[${index}] 缺少 ${key}`)
    }
    if (item.toolchain !== undefined && !isStringArray(item.toolchain)) errors.push(`${label}[${index}].toolchain 必须是字符串数组`)
  })
}

function validateTemplates(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push('templates 必须是数组')
    return
  }
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`templates[${index}] 必须是对象`)
      return
    }
    if (typeof item.id !== 'string' || item.id.trim() === '') errors.push(`templates[${index}] 缺少 id`)
    else if (seen.has(item.id)) errors.push(`模板 id 重复：${item.id}`)
    else seen.add(item.id)
    if (typeof item.name !== 'string' || item.name.trim() === '') errors.push(`templates[${index}] 缺少 name`)
    if (typeof item.version !== 'number' || !Number.isFinite(item.version)) errors.push(`templates[${index}].version 必须是数字`)
    validateEnds(item.ends, `templates[${index}].ends`, errors)
    validateResourceDefs(item.resources, `templates[${index}].resources`, errors)
  })
}

function validateEndOptions(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push('endOptions 必须是数组')
    return
  }
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`endOptions[${index}] 必须是对象`)
      return
    }
    if (typeof item.id !== 'string' || item.id.trim() === '') errors.push(`endOptions[${index}] 缺少 id`)
    else if (seen.has(item.id)) errors.push(`端选项 id 重复：${item.id}`)
    else seen.add(item.id)
    if (typeof item.role !== 'string' || item.role.trim() === '') errors.push(`endOptions[${index}] 缺少 role`)
    if (typeof item.framework !== 'string' || item.framework.trim() === '') errors.push(`endOptions[${index}] 缺少 framework`)
    validateResourceDefs(item.resources, `endOptions[${index}].resources`, errors)
  })
}

function validateStages(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push('stages 必须是数组')
    return
  }
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`stages[${index}] 必须是对象`)
      return
    }
    if (typeof item.key !== 'string' || item.key.trim() === '') errors.push(`stages[${index}] 缺少 key`)
    else if (seen.has(item.key)) errors.push(`阶段 key 重复：${item.key}`)
    else seen.add(item.key)
    for (const key of ['label', 'role', 'prompt'] as const) {
      if (typeof item[key] !== 'string' || item[key].trim() === '') errors.push(`stages[${index}] 缺少 ${key}`)
    }
    if (item.activation !== undefined && (typeof item.activation !== 'string' || !STAGE_ACTIVATIONS.has(item.activation))) {
      errors.push(`stages[${index}].activation 必须是 always/needDesign/needScaffold`)
    }
    if (item.checklist !== undefined && !isStringArray(item.checklist)) errors.push(`stages[${index}].checklist 必须是字符串数组`)
    if (!Array.isArray(item.artifacts)) {
      errors.push(`stages[${index}].artifacts 必须是数组`)
    } else {
      item.artifacts.forEach((art, artIndex) => {
        if (!isRecord(art) || typeof art.key !== 'string' || typeof art.fileName !== 'string' || typeof art.required !== 'boolean') {
          errors.push(`stages[${index}].artifacts[${artIndex}] 需要 key/fileName/required`)
        }
      })
    }
    if (item.rework !== undefined) {
      if (!isRecord(item.rework)) errors.push(`stages[${index}].rework 必须是对象`)
      else if (item.rework.maxRounds !== undefined && (typeof item.rework.maxRounds !== 'number' || item.rework.maxRounds < 0)) {
        errors.push(`stages[${index}].rework.maxRounds 必须是非负数字`)
      }
    }
    if (item.skillRefs !== undefined && !isStringArray(item.skillRefs)) errors.push(`stages[${index}].skillRefs 必须是字符串数组`)
  })
}

function validateDefaultPatch(raw: unknown, templates: ProjectTemplate[], endOptions: EndOption[], stages: DeveloperStage[], errors: string[]): void {
  if (!isRecord(raw)) {
    errors.push('defaults 必须是对象')
    return
  }
  for (const key of Object.keys(raw)) {
    if (!PRESET_EDIT_DEFAULT_KEYS.has(key)) errors.push(`未知的默认项：${key}`)
  }
  for (const key of ['systemPrompt', 'promptAppend', 'selectionRules'] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') errors.push(`defaults.${key} 必须是字符串`)
  }
  for (const key of ['skills', 'tools'] as const) {
    if (raw[key] === undefined) continue
    if (!isStringArray(raw[key])) {
      errors.push(`defaults.${key} 必须是字符串数组`)
      continue
    }
    const allowed = key === 'skills' ? DEVELOPER_MODE_SKILLS : DEVELOPER_MODE_TOOLS
    const bad = raw[key].filter((item: string) => !allowed.includes(item))
    if (bad.length > 0) errors.push(`defaults.${key} 超出预设允许范围：${bad.join(', ')}`)
  }
  for (const key of ['defaultTemplateIds', 'endOptionIds'] as const) {
    if (raw[key] === undefined) continue
    if (!isStringArray(raw[key])) {
      errors.push(`defaults.${key} 必须是字符串数组`)
      continue
    }
    const allowed = key === 'defaultTemplateIds' ? templates.map((item) => item.id) : endOptions.map((item) => item.id)
    const bad = raw[key].filter((item: string) => !allowed.includes(item))
    if (bad.length > 0) errors.push(`defaults.${key} 含不存在的 id：${bad.join(', ')}`)
  }
  if (raw.defaultResources !== undefined) validateResourceDefs(raw.defaultResources, 'defaults.defaultResources', errors)
  if (raw.stagePromptOverrides !== undefined) {
    if (!isRecord(raw.stagePromptOverrides)) {
      errors.push('defaults.stagePromptOverrides 必须是对象')
    } else {
      const allowed = new Set(stages.map((stage) => stage.key))
      for (const [key, text] of Object.entries(raw.stagePromptOverrides)) {
        if (!allowed.has(key)) errors.push(`defaults.stagePromptOverrides 含未知阶段：${key}`)
        if (typeof text !== 'string') errors.push(`defaults.stagePromptOverrides.${key} 必须是字符串`)
      }
    }
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** Validate a stored/editor edit and build the merged preset. */
export function applyPresetEdit(base: PresetDefinition, edit: PresetEdit): { preset?: PresetDefinition; errors: string[] } {
  const errors: string[] = []
  if (edit === null || typeof edit !== 'object' || Array.isArray(edit)) return { errors: ['preset 覆盖必须是对象'] }
  if (edit.allowCustomTemplate !== undefined && typeof edit.allowCustomTemplate !== 'boolean') {
    errors.push('allowCustomTemplate 必须是布尔值')
  }
  if (edit.templates !== undefined) validateTemplates(edit.templates, errors)
  if (edit.endOptions !== undefined) validateEndOptions(edit.endOptions, errors)
  if (edit.stages !== undefined) validateStages(edit.stages, errors)
  if (edit.commonPolicies !== undefined && !isStringArray(edit.commonPolicies)) errors.push('commonPolicies 必须是字符串数组')
  if (edit.modePolicy !== undefined) {
    if (!isRecord(edit.modePolicy)) errors.push('modePolicy 必须是对象')
    else {
      for (const [key, value] of Object.entries(edit.modePolicy)) {
        if (!isStringArray(value)) errors.push(`modePolicy.${key} 必须是字符串数组`)
      }
    }
  }
  if (edit.defaults !== undefined) {
    validateDefaultPatch(
      edit.defaults,
      edit.templates ?? base.templates,
      edit.endOptions ?? base.endOptions,
      edit.stages ?? base.defaults.stages ?? [],
      errors,
    )
  }
  if (errors.length > 0) return { errors }

  const preset: PresetDefinition = clone(base)
  if (edit.allowCustomTemplate !== undefined) preset.allowCustomTemplate = edit.allowCustomTemplate
  if (edit.templates !== undefined) {
    preset.templates = clone(edit.templates)
  }
  if (edit.endOptions !== undefined) preset.endOptions = clone(edit.endOptions)
  if (edit.stages !== undefined) {
    preset.defaults.stages = clone(edit.stages)
  }
  if (edit.commonPolicies !== undefined) preset.defaults.commonPolicies = [...edit.commonPolicies]
  if (edit.modePolicy !== undefined) preset.defaults.modePolicy = clone(edit.modePolicy)
  if (edit.defaults !== undefined) {
    for (const [key, value] of Object.entries(edit.defaults)) {
      if (value === undefined) continue
      ;(preset.defaults as unknown as Record<string, unknown>)[key] = clone(value)
    }
  }
  // If templates/endOptions were replaced while defaults still reference
  // removed ids, surface it rather than eagerly resolving an empty preset.
  const mergedTemplates = edit.templates ?? base.templates
  const mergedEnds = edit.endOptions ?? base.endOptions
  const defaultTemplates = edit.defaults?.defaultTemplateIds ?? base.defaults.defaultTemplateIds ?? []
  const defaultEnds = edit.defaults?.endOptionIds ?? base.defaults.endOptionIds ?? []
  const missingTemplates = defaultTemplates.filter((id) => !mergedTemplates.some((tpl) => tpl.id === id))
  const missingEnds = defaultEnds.filter((id) => !mergedEnds.some((opt) => opt.id === id))
  if (missingTemplates.length > 0) errors.push(`defaultTemplateIds 引用了已删除模板：${missingTemplates.join(', ')}`)
  if (missingEnds.length > 0) errors.push(`endOptionIds 引用了已删除端选项：${missingEnds.join(', ')}`)
  if (errors.length > 0) return { errors }
  return { preset, errors: [] }
}

/* ------------------------------ catalog load ------------------------------ */

export function loadPresetCatalog(): { presets: PresetDefinition[]; diagnostics: string[] } {
  const diagnostics: string[] = []
  const { store, problem } = readStore()
  if (problem !== undefined) diagnostics.push(problem)
  const edit = store.presets['developer-mode']
  if (edit === undefined) return { presets: [clone(DEVELOPER_MODE_PRESET)], diagnostics }
  const applied = applyPresetEdit(DEVELOPER_MODE_PRESET, edit)
  if (applied.preset === undefined) {
    diagnostics.push(`presets.json 的 developer-mode 覆盖无效，已回退内置默认：${applied.errors.join('；')}`)
    return { presets: [clone(DEVELOPER_MODE_PRESET)], diagnostics }
  }
  return { presets: [applied.preset], diagnostics }
}

export function loadPresetById(id?: string): { preset?: PresetDefinition; diagnostics: string[]; error?: string } {
  const wanted = typeof id === 'string' && id.trim() !== '' ? id.trim() : DEVELOPER_MODE_PRESET.id
  const catalog = loadPresetCatalog()
  const preset = catalog.presets.find((item) => item.id === wanted)
  if (preset === undefined) return { ...catalog, error: `宿主工作流预设目录中不存在预设：${wanted}` }
  return { ...catalog, preset }
}

export function savePresetEdit(id: string, edit: PresetEdit): { ok: true; preset?: PresetDefinition } | { ok: false; errors: string[] } {
  if (id !== DEVELOPER_MODE_PRESET.id) return { ok: false, errors: [`只能编辑内置预设 developer-mode：${id}`] }
  const applied = applyPresetEdit(DEVELOPER_MODE_PRESET, edit)
  if (applied.preset === undefined) return { ok: false, errors: applied.errors }
  const file = presetSettingsFile()
  const { store } = readStore()
  store.presets[id] = { ...edit, updatedAt: new Date().toISOString() }
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${Math.random().toString(36).slice(2, 8)}`
  writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8')
  renameSync(tmp, file)
  return { ok: true, preset: applied.preset }
}

export function clearPresetEdit(id: string): void {
  const { store } = readStore()
  if (store.presets[id] === undefined) return
  delete store.presets[id]
  const file = presetSettingsFile()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${Math.random().toString(36).slice(2, 8)}`
  writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8')
  renameSync(tmp, file)
}

/* --------------------------- derived host preset -------------------------- */

type PluginRow = { id: string; name: string; config?: Record<string, unknown>; disabled?: boolean }

interface PresetRegistryLike {
  register(definition: {
    id: string
    name?: string
    description?: string
    order?: number
    plugins: unknown[]
  }): Promise<() => Promise<void> | void>
  list?(): Promise<Array<{ id: string; broken?: string }>>
}

function registryOf(ctx: { get(name: string): unknown }): PresetRegistryLike | undefined {
  const candidate = ctx.get('agentPresets') as Partial<PresetRegistryLike> | undefined
  return typeof candidate?.register === 'function' ? (candidate as PresetRegistryLike) : undefined
}

function skillsDir(): string {
  return fileURLToPath(new URL('../skills', import.meta.url))
}

/**
 * Compose the plugin rows for a derived developer-mode preset from the
 * effective config. Rows come from the same composition as `cordis.patch.yml`;
 * tools are filtered per plugin row and, where the host plugin exposes toggles
 * (tool-fs, tool-web, tool-skill, tool-subagent, tool-ask-user), per tool.
 */
export function buildDeveloperModePlugins(effective: EffectivePresetConfig): PluginRow[] {
  const tools = new Set(effective.tools ?? [])
  const has = (name: string): boolean => tools.has(name)
  const skills = new Set(effective.skills ?? [])
  const platform = process.platform
  const promptParts: string[] = []
  if ((effective.systemPrompt ?? '').trim() !== '') promptParts.push(effective.systemPrompt!.trim())
  if ((effective.commonPolicies ?? []).length > 0) {
    promptParts.push(['公共约束：', ...(effective.commonPolicies ?? []).map((policy) => `- ${policy}`)].join('\n'))
  }
  const stage = (effective.stages ?? []).find((item) => item.key === effective.stageKey)
  if (stage !== undefined) {
    promptParts.push((effective.stagePrompt ?? stage.prompt).trim())
    if (stage.artifacts.length > 0) {
      promptParts.push(['阶段产物：', ...stage.artifacts.map((art) => `- ${art.fileName}（${art.required ? '必需' : '可选'}）`)].join('\n'))
    }
    if (stage.checklist.length > 0) {
      promptParts.push(['阶段完成自检：', ...stage.checklist.map((item) => `- ${item}`)].join('\n'))
    }
    if (stage.evidenceRequired === true) promptParts.push('本阶段必须提供可复核的证据块（实际命令/输出/产物路径/判据）。')
  }
  if ((effective.promptAppend ?? '').trim() !== '') promptParts.push(effective.promptAppend!.trim())
  const prefix = promptParts.join('\n\n')

  const fsRead = has('read')
  const fsReadImage = has('read_image')
  const fsWrite = has('write')
  const fsEdit = has('edit')
  const fsApplyPatch = has('apply_patch')
  const fsDisabled = !fsRead && !fsReadImage && !fsWrite && !fsEdit && !fsApplyPatch
  const sendSearch = has('web_search')
  const sendFetch = has('web_fetch')
  const webDisabled = !sendSearch && !sendFetch
  const jobDisabled = !has('job_output') && !has('job_list') && !has('job_kill')
  const scheduleDisabled = !has('schedule_create') && !has('schedule_list') && !has('schedule_view') && !has('schedule_edit')
  const searchDisabled = !has('glob') && !has('grep')
  const workflowToolsDisabled = !has('confirm_project_blueprint') && !has('provide_approval_resources')

  const rows: PluginRow[] = [
    { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix } },
    { id: 'progress-updates', name: '@deepseek-ai/dsh-progress-updates' },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
    {
      id: 'tool-bash',
      name: '@deepseek-ai/dsh-tool-bash',
      disabled: !has('bash') || platform === 'win32',
    },
    {
      id: 'tool-pwsh',
      name: '@deepseek-ai/dsh-tool-pwsh',
      disabled: !has('pwsh') || platform !== 'win32',
    },
    {
      id: 'tool-fs',
      name: '@deepseek-ai/dsh-tool-fs',
      config: { read: fsRead, readImage: fsReadImage, write: fsWrite, edit: fsEdit, applyPatch: fsApplyPatch },
      disabled: fsDisabled,
    },
    {
      id: 'tool-fs-search',
      name: '@deepseek-ai/dsh-tool-fs-search',
      config: { sampleOverCapGlobResults: false },
      disabled: searchDisabled,
    },
    { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs', disabled: jobDisabled },
    { id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule', disabled: scheduleDisabled },
    {
      id: 'skill-filesystem',
      name: '@deepseek-ai/dsh-skill-filesystem',
      config: { customSkillDirs: skills.has('dsh-workflow-blueprint') ? [skillsDir()] : [] },
    },
    { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill', disabled: !has('skill') },
    { id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: { allowParallelInProgress: true }, disabled: !has('todo_write') },
    {
      id: 'tool-web',
      name: '@deepseek-ai/dsh-tool-web',
      config: { fetch: sendFetch, search: sendSearch, searchTimeoutMs: 60000 },
      disabled: webDisabled,
    },
    {
      id: 'tool-subagent',
      name: '@deepseek-ai/dsh-tool-subagent',
      config: { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true },
      disabled: !has('subagent'),
    },
    {
      id: 'tool-subagent-fork',
      name: '@deepseek-ai/dsh-tool-subagent',
      config: { provider: 'fork', toolName: 'subagent_fork' },
      disabled: !has('subagent_fork'),
    },
    { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user', disabled: !has('ask_user_question') },
    { id: 'dsh-workflow-tools', name: '@qgao233/dsh-workflow/tools', disabled: workflowToolsDisabled },
  ]
  return rows
}

function derivedDefinition(base: PresetDefinition, effective: EffectivePresetConfig, id: string): {
  id: string
  name: string
  description?: string
  order: number
  plugins: unknown[]
} {
  return {
    id,
    name: `${base.name} · 节点覆盖`,
    ...(base.description === undefined ? {} : { description: base.description }),
    order: 1000,
    plugins: buildDeveloperModePlugins(effective),
  }
}

const derivedDisposers = new Map<string, () => Promise<void> | void>()
const derivedPending = new Map<string, Promise<{ ok: true; id: string } | { ok: false; error: string }>>()

/** Register (or reuse) the host preset for a resolved node config. */
export async function ensureDerivedPreset(
  ctx: { get(name: string): unknown },
  resolution: PresetResolution,
  base: PresetDefinition,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!resolution.ok) return { ok: false, error: resolution.errors.join('；') }
  const id = resolution.derivedPresetId
  if (id === undefined) return { ok: true, id: resolution.effective.presetId }
  return ensureDerivedPresetFromEffective(ctx, id, resolution.effective, base)
}

export async function ensureDerivedPresetFromEffective(
  ctx: { get(name: string): unknown },
  id: string,
  effective: EffectivePresetConfig,
  base: PresetDefinition = DEVELOPER_MODE_PRESET,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (derivedDisposers.has(id)) return { ok: true, id }
  const pending = derivedPending.get(id)
  if (pending !== undefined) return pending
  const task = (async (): Promise<{ ok: true; id: string } | { ok: false; error: string }> => {
    const registry = registryOf(ctx)
    if (registry === undefined) return { ok: false, error: '宿主 agentPresets 服务不可用，无法注册派生预设' }
    try {
      if (typeof registry.list === 'function') {
        const rows = await registry.list()
        if (rows.some((row) => row.id === id)) {
          derivedDisposers.set(id, () => undefined)
          return { ok: true, id }
        }
      }
      const disposer = await registry.register(derivedDefinition(base, effective, id))
      derivedDisposers.set(id, disposer)
      if (typeof registry.list === 'function') {
        const rows = await registry.list()
        const row = rows.find((item) => item.id === id)
        if (row === undefined || row.broken !== undefined) {
          return { ok: false, error: row?.broken ?? '派生预设注册后不可用' }
        }
      }
      return { ok: true, id }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/Duplicate agent preset/i.test(message)) {
        derivedDisposers.set(id, () => undefined)
        return { ok: true, id }
      }
      return { ok: false, error: `注册派生预设失败：${message}` }
    } finally {
      derivedPending.delete(id)
    }
  })()
  derivedPending.set(id, task)
  return task
}

/** Unregister every derived preset registered by this plugin generation. */
export async function disposeDerivedPresets(): Promise<void> {
  const entries = [...derivedDisposers.values()]
  derivedDisposers.clear()
  for (const dispose of entries) {
    try {
      await dispose()
    } catch {
      /* unload is best-effort */
    }
  }
}

/** Cache key for tests/diagnostics. */
export function derivedPresetIds(): string[] {
  return [...derivedDisposers.keys()]
}

/** Canonical hash input helper shared with review.resolvePreset (not used at runtime). */
export function derivedHashMaterial(effective: EffectivePresetConfig): string {
  return canonicalJson({
    presetId: effective.presetId,
    systemPrompt: effective.systemPrompt ?? '',
    promptAppend: effective.promptAppend ?? '',
    skills: effective.skills ?? [],
    tools: effective.tools ?? [],
    stageKey: effective.stageKey ?? '',
    stagePrompt: effective.stagePrompt ?? '',
  })
}

export { allowedEndOptions, allowedTemplates }
