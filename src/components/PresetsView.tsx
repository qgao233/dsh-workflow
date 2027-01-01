import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { tr } from '../i18n/index.js'
/**
 * Preset editor (03 Phase 3 / 04 Phase B-2): templates, end-option pool,
 * resource lists, stage catalog, common policies, mode policy, editable
 * defaults and the allowCustomTemplate safety switch. Saves to
 * `$DSH_HOME/dsh-workflow/presets.json` through /dsh-workflow/presets.
 *
 * @module components/PresetsView
 */
import type {
  BlueprintResourceDef,
  DeveloperStage,
  EndOption,
  PresetDefaults,
  PresetDefinition,
  PresetEditLike,
  ProjectTemplate,
} from './presetTypes.js'
import { fetchPresetCatalog, resetPreset, savePreset } from './presetClient.js'
import { ResourceListEditor } from './ResourceListEditor.js'
import { dialogConfirm } from './Dialog.js'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function linesOf(value: string | undefined): string[] {
  return (value ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
}

function uniqueId(prefix: string, existing: string[]): string {
  let index = 1
  while (existing.includes(`${prefix}-${index}`)) index += 1
  return `${prefix}-${index}`
}

function emptyTemplate(id: string): ProjectTemplate {
  return {
    id,
    name: tr("新模板"),
    description: '',
    version: 1,
    ends: [{ id: 'web', role: 'frontend', framework: '', language: '', toolchain: [] }],
    resources: [],
  }
}

function emptyEndOption(id: string): EndOption {
  return { id, role: 'other', framework: '', language: '', toolchain: [], resources: [] }
}

function emptyStage(key: string): DeveloperStage {
  return {
    key,
    label: tr("新阶段"),
    role: '',
    activation: 'always',
    prompt: '',
    artifacts: [],
    checklist: [],
    evidenceRequired: false,
    rework: { maxRounds: 2 },
  }
}

function CheckList({
  allowed,
  value,
  onChange,
}: {
  allowed: string[]
  value: string[]
  onChange: (next: string[]) => void
}) {
  const selected = new Set(value ?? [])
  return (
    <div className="wf-preset-field__checks">
      {allowed.map((item) => (
        <label key={item} className="wf-preset-field__check">
          <input
            type="checkbox"
            checked={selected.has(item)}
            onChange={(e) => {
              const next = new Set(selected)
              if (e.target.checked) next.add(item)
              else next.delete(item)
              onChange(allowed.filter((candidate) => next.has(candidate)))
            }}
          />
          <span>{item}</span>
        </label>
      ))}
    </div>
  )
}

function TextField({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="wf-preset-field">
      <span className="wf-preset-field__label">{label}</span>
      {children}
      {hint !== undefined && hint !== '' && <span className="wf-muted wf-preset-field__desc">{hint}</span>}
    </label>
  )
}

function DefaultsEditor({
  preset,
  defaults,
  templates,
  endOptions,
  onChange,
}: {
  preset: PresetDefinition
  defaults: PresetDefaults
  templates: ProjectTemplate[]
  endOptions: EndOption[]
  onChange: (patch: Partial<PresetDefaults>) => void
}) {
  const allowedOf = (key: string): string[] =>
    preset.overridable.find((field) => field.key === key)?.allowedValues ?? []
  return (
    <div className="wf-preset-editor-list">
      <TextField label={tr("系统提示词")}>
        <textarea
          className="wf-input wf-preset-field__control wf-preset-field__textarea"
          rows={6}
          value={defaults.systemPrompt ?? ''}
          onChange={(e) => onChange({ systemPrompt: e.target.value })}
        />
      </TextField>
      <TextField label={tr("追加提示词")}>
        <textarea
          className="wf-input wf-preset-field__control wf-preset-field__textarea"
          rows={3}
          value={defaults.promptAppend ?? ''}
          onChange={(e) => onChange({ promptAppend: e.target.value })}
        />
      </TextField>
      <TextField label={tr("蓝图选择规则")}>
        <textarea
          className="wf-input wf-preset-field__control wf-preset-field__textarea"
          rows={4}
          value={defaults.selectionRules ?? ''}
          onChange={(e) => onChange({ selectionRules: e.target.value })}
        />
      </TextField>
      <TextField label={tr("Skills")} hint={tr("只能从预设内置 skills 中选择/移除。")}>
        <CheckList allowed={allowedOf('skills')} value={defaults.skills ?? []} onChange={(next) => onChange({ skills: next })} />
      </TextField>
      <TextField label={tr("Tools")} hint={tr("只能从预设内置工具名单中选择/移除。")}>
        <CheckList allowed={allowedOf('tools')} value={defaults.tools ?? []} onChange={(next) => onChange({ tools: next })} />
      </TextField>
      <TextField label={tr("可用模板")}>
        <CheckList
          allowed={templates.map((item) => item.id)}
          value={defaults.defaultTemplateIds ?? []}
          onChange={(next) => onChange({ defaultTemplateIds: next })}
        />
      </TextField>
      <TextField label={tr("可用端选项")}>
        <CheckList
          allowed={endOptions.map((item) => item.id)}
          value={defaults.endOptionIds ?? []}
          onChange={(next) => onChange({ endOptionIds: next })}
        />
      </TextField>
      <TextField label={tr("默认资源要求")}>
        <ResourceListEditor
          value={(defaults.defaultResources ?? []) as BlueprintResourceDef[]}
          onChange={(next) => onChange({ defaultResources: next })}
        />
      </TextField>
    </div>
  )
}

export function PresetsView() {
  const [draft, setDraft] = useState<PresetDefinition | null>(null)
  const [original, setOriginal] = useState<PresetDefinition | null>(null)
  const [diagnostics, setDiagnostics] = useState<string[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<'defaults' | 'templates' | 'endOptions' | 'stages' | 'policies'>('defaults')

  const load = async (force = true): Promise<void> => {
    try {
      const catalog = await fetchPresetCatalog(force)
      const preset = catalog.presets.find((item) => item.id === 'developer-mode') ?? catalog.presets[0]
      if (preset === undefined) {
        setError(tr("没有可用预设"))
        return
      }
      setDraft(clone(preset))
      setOriginal(clone(preset))
      setDiagnostics(catalog.diagnostics)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const dirty = useMemo(
    () => draft !== null && original !== null && JSON.stringify(draft) !== JSON.stringify(original),
    [draft, original],
  )

  if (draft === null) {
    return (
      <div className="wf-apppage">
        <div className="wf-apppage__head">
          <div>
            <h1 className="wf-apppage__title">{tr("预设与模板")}</h1>
            <div className="wf-apppage__sub">{tr("正在加载预设…")}</div>
          </div>
        </div>
        {error !== '' && <div className="wf-apperror">{error}</div>}
      </div>
    )
  }

  const defaults = draft.defaults
  const patchDefaults = (patch: Partial<PresetDefaults>): void => {
    setDraft((current) => (current === null ? current : { ...current, defaults: { ...current.defaults, ...patch } }))
  }
  const patch = (next: Partial<PresetDefinition>): void => {
    setDraft((current) => (current === null ? current : { ...current, ...next }))
  }
  const templates = draft.templates ?? []
  const endOptions = draft.endOptions ?? []
  const stages = defaults.stages ?? []
  const commonPolicies = defaults.commonPolicies ?? []
  const modePolicy = defaults.modePolicy ?? {}

  const save = async (): Promise<void> => {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      let confirmAllowCustomTemplate = false
      if (draft.allowCustomTemplate !== (original?.allowCustomTemplate ?? false)) {
        const enabled = draft.allowCustomTemplate
        const ok = await dialogConfirm(
          enabled ? tr("开启自定义方案？") : tr("关闭自定义方案？"),
          {
            detail: enabled
              ? tr("开启后允许 source=custom 的蓝图，审批节点需要额外确认；已有实例按快照运行。")
              : tr("关闭后新提交的自定义蓝图会被拒绝，只能使用预设模板与端选项池。"),
            confirmText: tr("确认修改"),
            danger: !enabled,
          },
        )
        if (!ok) {
          setBusy(false)
          return
        }
        confirmAllowCustomTemplate = true
      }
      const edit: PresetEditLike = {
        allowCustomTemplate: draft.allowCustomTemplate,
        defaults: {
          systemPrompt: defaults.systemPrompt,
          promptAppend: defaults.promptAppend,
          skills: defaults.skills,
          tools: defaults.tools,
          defaultTemplateIds: defaults.defaultTemplateIds,
          endOptionIds: defaults.endOptionIds,
          defaultResources: defaults.defaultResources,
          selectionRules: defaults.selectionRules,
          stagePromptOverrides: defaults.stagePromptOverrides ?? {},
        },
        templates,
        endOptions,
        stages,
        commonPolicies,
        modePolicy,
      }
      const result = await savePreset(draft.id, edit, { confirmAllowCustomTemplate })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setMessage(tr("预设已保存"))
      await load(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const reset = async (): Promise<void> => {
    const ok = await dialogConfirm(tr("恢复内置预设默认？"), {
      detail: tr("会清除 presets.json 中对 developer-mode 的全部修改（包括自定义方案开关）。"),
      confirmText: tr("恢复默认"),
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      const result = await resetPreset(draft.id)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setMessage(tr("已恢复内置默认"))
      await load(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wf-apppage wf-presets-page">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">{tr("预设与模板")}</h1>
          <div className="wf-apppage__sub">
            {draft.name}（{draft.id}）· v{draft.version} · {tr("预设级修改保存在 presets.json，节点级修改在节点 Inspector 的「预设默认项」中完成，二者互不覆盖。")}
          </div>
        </div>
        <div className="wf-apppage__actions">
          {dirty && <span className="wf-badge wf-badge--warn">{tr("有未保存修改")}</span>}
          <button className="wf-btn" disabled={busy} onClick={() => void reset()}>{tr("恢复内置默认")}</button>
          <button className="wf-btn wf-btn--primary" disabled={busy || !dirty} onClick={() => void save()}>
            {busy ? tr("保存中…") : tr("保存预设")}
          </button>
        </div>
      </div>
      {error !== '' && <div className="wf-apperror">{error}</div>}
      {message !== '' && <div className="wf-appok">{message}</div>}
      {diagnostics.length > 0 && (
        <div className="wf-muted">
          {tr("预设诊断")}：{diagnostics.join("；")}
        </div>
      )}

      <section className="wf-preset-card">
        <h3>{tr("安全开关")}</h3>
        <label className="wf-preset-field__check">
          <input
            type="checkbox"
            checked={draft.allowCustomTemplate}
            onChange={(e) => patch({ allowCustomTemplate: e.target.checked })}
          />
          <span>{tr("允许自定义方案（allowCustomTemplate）")}</span>
        </label>
        <div className="wf-muted">
          {tr("默认关闭且节点不可覆盖。关闭时只接受预设模板/端选项池范围内的蓝图；开启后允许 source=custom，审批节点需要额外确认。修改需再次确认。")}
        </div>
      </section>

      <div className="wf-tabs">
        {([
          ['defaults', tr("默认项")],
          ['templates', tr("模板库")],
          ['endOptions', tr("端选项池")],
          ['stages', tr("阶段目录")],
          ['policies', tr("公共约束与档位")],
        ] as Array<[typeof tab, string]>).map(([key, label]) => (
          <button key={key} className={tab === key ? 'wf-tab is-active' : 'wf-tab'} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'defaults' && (
        <section className="wf-preset-card">
          <h3>{tr("默认项")}</h3>
          <DefaultsEditor
            preset={original ?? draft}
            defaults={defaults}
            templates={templates}
            endOptions={endOptions}
            onChange={patchDefaults}
          />
        </section>
      )}

      {tab === 'templates' && (
        <section className="wf-preset-card">
          <h3>{tr("模板库")}</h3>
          {templates.map((template, index) => (
            <div className="wf-preset-item" key={`${template.id}-${index}`}>
              <div className="wf-preset-item__head">
                <strong>{template.id || tr("（未命名模板）")}</strong>
                <button
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  onClick={() => {
                    const nextTemplates = templates.filter((_, i) => i !== index)
                    patch({
                      templates: nextTemplates,
                      defaults: {
                        ...defaults,
                        defaultTemplateIds: (defaults.defaultTemplateIds ?? []).filter((id) => nextTemplates.some((item) => item.id === id)),
                      },
                    })
                  }}
                >
                  {tr("删除模板")}
                </button>
              </div>
              <div className="wf-form-grid">
                <TextField label="ID">
                  <input
                    className="wf-input wf-preset-field__control"
                    value={template.id}
                    onChange={(e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, id: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("名称")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={template.name}
                    onChange={(e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("版本")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    type="number"
                    value={template.version}
                    onChange={(e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, version: Number(e.target.value) || 1 } : item)) })}
                  />
                </TextField>
              </div>
              <TextField label={tr("说明")}>
                <input
                  className="wf-input wf-preset-field__control"
                  value={template.description ?? ''}
                  onChange={(e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, description: e.target.value } : item)) })}
                />
              </TextField>
              <div className="wf-preset-item__subhead">
                {tr("端")}
                <button
                  className="wf-btn wf-btn--xs"
                  onClick={() =>
                    patch({
                      templates: templates.map((item, i) =>
                        i === index
                          ? { ...item, ends: [...item.ends, { id: '', role: 'other', framework: '', language: '', toolchain: [] }] }
                          : item,
                      ),
                    })
                  }
                >
                  {tr("添加端")}
                </button>
              </div>
              {template.ends.map((end, endIndex) => (
                <div className="wf-preset-row" key={endIndex}>
                  <input
                    className="wf-input"
                    placeholder={tr("端 ID")}
                    value={end.id}
                    onChange={(e) =>
                      patch({
                        templates: templates.map((item, i) =>
                          i === index
                            ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, id: e.target.value } : entry)) }
                            : item,
                        ),
                      })
                    }
                  />
                  <select
                    className="wf-select"
                    value={end.role}
                    onChange={(e) =>
                      patch({
                        templates: templates.map((item, i) =>
                          i === index
                            ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, role: e.target.value as typeof entry.role } : entry)) }
                            : item,
                        ),
                      })
                    }
                  >
                    {['frontend', 'backend', 'database', 'mobile', 'infra', 'other'].map((role) => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                  <input
                    className="wf-input"
                    placeholder={tr("框架 / 技术栈")}
                    value={end.framework}
                    onChange={(e) =>
                      patch({
                        templates: templates.map((item, i) =>
                          i === index
                            ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, framework: e.target.value } : entry)) }
                            : item,
                        ),
                      })
                    }
                  />
                  <input
                    className="wf-input"
                    placeholder={tr("语言（可选）")}
                    value={end.language ?? ''}
                    onChange={(e) =>
                      patch({
                        templates: templates.map((item, i) =>
                          i === index
                            ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, language: e.target.value } : entry)) }
                            : item,
                        ),
                      })
                    }
                  />
                  <input
                    className="wf-input"
                    placeholder={tr("工具链（逗号分隔）")}
                    value={(end.toolchain ?? []).join(', ')}
                    onChange={(e) =>
                      patch({
                        templates: templates.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                ends: item.ends.map((entry, j) =>
                                  j === endIndex
                                    ? { ...entry, toolchain: e.target.value.split(',').map((part) => part.trim()).filter(Boolean) }
                                    : entry,
                                ),
                              }
                            : item,
                        ),
                      })
                    }
                  />
                  <button
                    className="wf-btn wf-btn--xs wf-btn--danger"
                    onClick={() =>
                      patch({
                        templates: templates.map((item, i) =>
                          i === index ? { ...item, ends: item.ends.filter((_, j) => j !== endIndex) } : item,
                        ),
                      })
                    }
                  >
                    {tr("删除")}
                  </button>
                </div>
              ))}
              <div className="wf-preset-item__subhead">{tr("完整资源清单")}</div>
              <ResourceListEditor
                value={template.resources as BlueprintResourceDef[]}
                onChange={(next) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, resources: next } : item)) })}
              />
            </div>
          ))}
          <button
            className="wf-btn"
            onClick={() => {
              const id = uniqueId('template', templates.map((item) => item.id))
              patch({
                templates: [...templates, emptyTemplate(id)],
                defaults: { ...defaults, defaultTemplateIds: [...(defaults.defaultTemplateIds ?? []), id] },
              })
            }}
          >
            {tr("添加模板")}
          </button>
        </section>
      )}

      {tab === 'endOptions' && (
        <section className="wf-preset-card">
          <h3>{tr("端选项池")}</h3>
          {endOptions.map((option, index) => (
            <div className="wf-preset-item" key={`${option.id}-${index}`}>
              <div className="wf-preset-item__head">
                <strong>{option.id || tr("（未命名端选项）")}</strong>
                <button
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  onClick={() => {
                    const next = endOptions.filter((_, i) => i !== index)
                    patch({
                      endOptions: next,
                      defaults: {
                        ...defaults,
                        endOptionIds: (defaults.endOptionIds ?? []).filter((id) => next.some((item) => item.id === id)),
                      },
                    })
                  }}
                >
                  {tr("删除端选项")}
                </button>
              </div>
              <div className="wf-form-grid">
                <TextField label="ID">
                  <input
                    className="wf-input wf-preset-field__control"
                    value={option.id}
                    onChange={(e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, id: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("角色")}>
                  <select
                    className="wf-select"
                    value={option.role}
                    onChange={(e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, role: e.target.value as typeof option.role } : item)) })}
                  >
                    {['frontend', 'backend', 'database', 'mobile', 'infra', 'other'].map((role) => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                </TextField>
                <TextField label={tr("框架 / 技术栈")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={option.framework}
                    onChange={(e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, framework: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("语言（可选）")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={option.language ?? ''}
                    onChange={(e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, language: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("工具链（逗号分隔）")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={(option.toolchain ?? []).join(', ')}
                    onChange={(e) =>
                      patch({
                        endOptions: endOptions.map((item, i) =>
                          i === index
                            ? { ...item, toolchain: e.target.value.split(',').map((part) => part.trim()).filter(Boolean) }
                            : item,
                        ),
                      })
                    }
                  />
                </TextField>
              </div>
              <div className="wf-preset-item__subhead">{tr("该端资源条目（组合时合并）")}</div>
              <ResourceListEditor
                value={option.resources as BlueprintResourceDef[]}
                onChange={(next) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, resources: next } : item)) })}
              />
            </div>
          ))}
          <button
            className="wf-btn"
            onClick={() => {
              const id = uniqueId('end', endOptions.map((item) => item.id))
              patch({
                endOptions: [...endOptions, emptyEndOption(id)],
                defaults: { ...defaults, endOptionIds: [...(defaults.endOptionIds ?? []), id] },
              })
            }}
          >
            {tr("添加端选项")}
          </button>
        </section>
      )}

      {tab === 'stages' && (
        <section className="wf-preset-card">
          <h3>{tr("阶段目录")}</h3>
          <div className="wf-muted">
            {tr("阶段目录由内置流程节点通过 stageKey 引用；这里维护角色、提示词、产物契约、自检清单、证据要求与返工策略。")}
          </div>
          {stages.map((stage, index) => (
            <div className="wf-preset-item" key={`${stage.key}-${index}`}>
              <div className="wf-preset-item__head">
                <strong>{stage.label || stage.key || tr("（未命名阶段）")}</strong>
                <button
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  onClick={() => {
                    const nextStages = stages.filter((_, i) => i !== index)
                    const overrides = { ...(defaults.stagePromptOverrides ?? {}) }
                    delete overrides[stage.key]
                    const nextPolicy: Record<string, string[]> = {}
                    for (const [mode, keys] of Object.entries(modePolicy)) {
                      nextPolicy[mode] = keys.filter((key) => key !== stage.key)
                    }
                    patch({ defaults: { ...defaults, stages: nextStages, stagePromptOverrides: overrides, modePolicy: nextPolicy } })
                  }}
                >
                  {tr("删除阶段")}
                </button>
              </div>
              <div className="wf-form-grid">
                <TextField label={tr("阶段 key")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={stage.key}
                    onChange={(e) => {
                      const nextKey = e.target.value.trim()
                      const oldKey = stage.key
                      const overrides = { ...(defaults.stagePromptOverrides ?? {}) }
                      if (oldKey in overrides && nextKey !== '') {
                        overrides[nextKey] = overrides[oldKey]!
                        delete overrides[oldKey]
                      }
                      const nextPolicy: Record<string, string[]> = {}
                      for (const [mode, keys] of Object.entries(modePolicy)) {
                        nextPolicy[mode] = keys.map((key) => (key === oldKey ? nextKey : key))
                      }
                      patch({
                        defaults: { ...defaults, stages: stages.map((item, i) => (i === index ? { ...item, key: nextKey } : item)), stagePromptOverrides: overrides, modePolicy: nextPolicy },
                      })
                    }}
                  />
                </TextField>
                <TextField label={tr("阶段名称")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={stage.label}
                    onChange={(e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, label: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("角色")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    value={stage.role}
                    onChange={(e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, role: e.target.value } : item)) })}
                  />
                </TextField>
                <TextField label={tr("激活方式")}>
                  <select
                    className="wf-select"
                    value={stage.activation ?? 'always'}
                    onChange={(e) =>
                      patchDefaults({
                        stages: stages.map((item, i) =>
                          i === index ? { ...item, activation: e.target.value as NonNullable<DeveloperStage['activation']> } : item,
                        ),
                      })
                    }
                  >
                    <option value="always">always</option>
                    <option value="needDesign">needDesign</option>
                    <option value="needScaffold">needScaffold</option>
                  </select>
                </TextField>
                <TextField label={tr("可选阶段")}>
                  <input
                    type="checkbox"
                    checked={stage.optional === true}
                    onChange={(e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, optional: e.target.checked } : item)) })}
                  />
                </TextField>
                <TextField label={tr("返工最大轮数")}>
                  <input
                    className="wf-input wf-preset-field__control"
                    type="number"
                    min={0}
                    value={stage.rework?.maxRounds ?? 0}
                    onChange={(e) =>
                      patchDefaults({
                        stages: stages.map((item, i) =>
                          i === index ? { ...item, rework: { ...(item.rework ?? {}), maxRounds: Math.max(0, Number(e.target.value) || 0) } } : item,
                        ),
                      })
                    }
                  />
                </TextField>
              </div>
              <TextField label={tr("阶段提示词")}>
                <textarea
                  className="wf-input wf-preset-field__control wf-preset-field__textarea"
                  rows={5}
                  value={stage.prompt}
                  onChange={(e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, prompt: e.target.value } : item)) })}
                />
              </TextField>
              <TextField label={tr("完成自检清单（每行一条）")}>
                <textarea
                  className="wf-input wf-preset-field__control wf-preset-field__textarea"
                  rows={4}
                  value={stage.checklist.join('\n')}
                  onChange={(e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, checklist: linesOf(e.target.value) } : item)) })}
                />
              </TextField>
              <label className="wf-preset-field__check">
                <input
                  type="checkbox"
                  checked={stage.evidenceRequired === true}
                  onChange={(e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, evidenceRequired: e.target.checked } : item)) })}
                />
                <span>{tr("要求交付证据块")}</span>
              </label>
              <TextField label={tr("可选 skill 引用（逗号分隔）")}>
                <input
                  className="wf-input wf-preset-field__control"
                  value={(stage.skillRefs ?? []).join(', ')}
                  onChange={(e) =>
                    patchDefaults({
                      stages: stages.map((item, i) =>
                        i === index ? { ...item, skillRefs: e.target.value.split(',').map((part) => part.trim()).filter(Boolean) } : item,
                      ),
                    })
                  }
                />
              </TextField>
              <div className="wf-preset-item__subhead">
                {tr("产物契约")}
                <button
                  className="wf-btn wf-btn--xs"
                  onClick={() =>
                    patchDefaults({
                      stages: stages.map((item, i) =>
                        i === index ? { ...item, artifacts: [...item.artifacts, { key: '', fileName: '', required: true }] } : item,
                      ),
                    })
                  }
                >
                  {tr("添加产物")}
                </button>
              </div>
              {stage.artifacts.map((art, artIndex) => (
                <div className="wf-preset-row" key={artIndex}>
                  <input
                    className="wf-input"
                    placeholder={tr("产物 key")}
                    value={art.key}
                    onChange={(e) =>
                      patchDefaults({
                        stages: stages.map((item, i) =>
                          i === index
                            ? { ...item, artifacts: item.artifacts.map((entry, j) => (j === artIndex ? { ...entry, key: e.target.value } : entry)) }
                            : item,
                        ),
                      })
                    }
                  />
                  <input
                    className="wf-input"
                    placeholder={tr("默认文件名")}
                    value={art.fileName}
                    onChange={(e) =>
                      patchDefaults({
                        stages: stages.map((item, i) =>
                          i === index
                            ? { ...item, artifacts: item.artifacts.map((entry, j) => (j === artIndex ? { ...entry, fileName: e.target.value } : entry)) }
                            : item,
                        ),
                      })
                    }
                  />
                  <label className="wf-preset-field__check">
                    <input
                      type="checkbox"
                      checked={art.required}
                      onChange={(e) =>
                        patchDefaults({
                          stages: stages.map((item, i) =>
                            i === index
                              ? { ...item, artifacts: item.artifacts.map((entry, j) => (j === artIndex ? { ...entry, required: e.target.checked } : entry)) }
                              : item,
                          ),
                        })
                      }
                    />
                    <span>{tr("必需")}</span>
                  </label>
                  <button
                    className="wf-btn wf-btn--xs wf-btn--danger"
                    onClick={() =>
                      patchDefaults({
                        stages: stages.map((item, i) =>
                          i === index ? { ...item, artifacts: item.artifacts.filter((_, j) => j !== artIndex) } : item,
                        ),
                      })
                    }
                  >
                    {tr("删除")}
                  </button>
                </div>
              ))}
            </div>
          ))}
          <button
            className="wf-btn"
            onClick={() => {
              const key = uniqueId('stage', stages.map((item) => item.key))
              patchDefaults({ stages: [...stages, emptyStage(key)] })
            }}
          >
            {tr("添加阶段")}
          </button>
        </section>
      )}

      {tab === 'policies' && (
        <section className="wf-preset-card">
          <h3>{tr("公共约束与档位")}</h3>
          <TextField label={tr("公共约束（每行一条）")}>
            <textarea
              className="wf-input wf-preset-field__control wf-preset-field__textarea"
              rows={6}
              value={commonPolicies.join('\n')}
              onChange={(e) => patchDefaults({ commonPolicies: linesOf(e.target.value) })}
            />
          </TextField>
          <TextField label={tr("档位策略 modePolicy（每行一个档位，格式：档位=阶段1,阶段2）")}>
            <textarea
              className="wf-input wf-preset-field__control wf-preset-field__textarea"
              rows={5}
              value={Object.entries(modePolicy).map(([mode, keys]) => `${mode}=${keys.join(',')}`).join('\n')}
              onChange={(e) => {
                const next: Record<string, string[]> = {}
                for (const line of e.target.value.split('\n')) {
                  const trimmed = line.trim()
                  if (trimmed === '') continue
                  const at = trimmed.indexOf('=')
                  if (at <= 0) continue
                  next[trimmed.slice(0, at).trim()] = trimmed
                    .slice(at + 1)
                    .split(',')
                    .map((part) => part.trim())
                    .filter(Boolean)
                }
                patchDefaults({ modePolicy: next })
              }}
            />
          </TextField>
          <div className="wf-muted">
            {tr("v1 内置流程默认走 full 标准研发链，仅按 needDesign / needScaffold 跳过可选阶段；档位裁剪策略作为预设数据保存。")}
          </div>
        </section>
      )}
    </div>
  )
}
