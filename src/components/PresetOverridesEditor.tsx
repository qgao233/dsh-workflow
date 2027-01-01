import { tr } from '../i18n/index.js'
import type { ReactNode } from 'react'
/**
 * Node-level editor for the preset's overridable defaults (03 design 5.1 /
 * 14.10). Values equal to the preset default are deleted from the override map
 * so unchanged fields stay inherited.
 *
 * @module components/PresetOverridesEditor
 */
import type { BlueprintResourceDef, DeveloperStage, PresetDefaults, PresetDefinition } from './presetTypes.js'
import { ResourceListEditor } from './ResourceListEditor.js'

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function defaultText(value: unknown): string {
  if (value === undefined || value === null) return '—'
  if (typeof value === 'string') return value === '' ? '—' : value
  return JSON.stringify(value, null, 2)
}

export function PresetOverridesEditor({
  preset,
  value,
  onChange,
}: {
  preset: PresetDefinition
  value: Record<string, unknown> | undefined
  onChange: (next: Record<string, unknown>) => void
}) {
  const defaults = (preset.defaults ?? {}) as PresetDefaults
  const overrides = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(overrides, key) && overrides[key] !== undefined
  const currentOf = (key: string): unknown => (has(key) ? overrides[key] : (defaults as Record<string, unknown>)[key])
  const setValue = (key: string, next: unknown): void => {
    const copy: Record<string, unknown> = { ...overrides }
    if (sameJson(next, (defaults as Record<string, unknown>)[key])) delete copy[key]
    else copy[key] = next
    onChange(copy)
  }
  const fields = Array.isArray(preset.overridable) ? preset.overridable : []
  if (fields.length === 0) return <div className="wf-muted">{tr("该预设没有可覆盖的默认项")}</div>

  return (
    <div className="wf-preset-editor-list">
      {fields.map((field) => {
        const key = field.key
        const overridden = has(key)
        const current = currentOf(key)
        const defaultValue = (defaults as Record<string, unknown>)[key]
        const label = (
          <div className="wf-preset-field__head">
            <strong>{field.label}</strong>
            {overridden && <span className="wf-badge wf-badge--warn">{tr("已覆盖")}</span>}
            {overridden && (
              <button type="button" className="wf-btn wf-btn--xs" onClick={() => setValue(key, defaultValue)}>
                {tr("恢复默认")}
              </button>
            )}
          </div>
        )
        let control: ReactNode = null
        if (field.control === 'text') {
          control = (
            <input
              className="wf-input wf-preset-field__control"
              value={typeof current === 'string' ? current : ''}
              onChange={(e) => setValue(key, e.target.value)}
            />
          )
        } else if (field.control === 'textarea') {
          control = (
            <textarea
              className="wf-input wf-preset-field__control wf-preset-field__textarea"
              rows={4}
              value={typeof current === 'string' ? current : ''}
              onChange={(e) => setValue(key, e.target.value)}
            />
          )
        } else if (field.control === 'multiselect' || field.control === 'skill-list' || field.control === 'tool-list') {
          const allowed = field.allowedValues ?? []
          const selected = new Set(Array.isArray(current) ? (current as string[]) : [])
          control = (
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
                      setValue(key, allowed.filter((candidate) => next.has(candidate)))
                    }}
                  />
                  <span>{item}</span>
                </label>
              ))}
            </div>
          )
        } else if (field.control === 'resource-list') {
          control = (
            <ResourceListEditor
              value={Array.isArray(current) ? (current as BlueprintResourceDef[]) : []}
              onChange={(next) => setValue(key, next)}
            />
          )
        } else if (field.control === 'stage-prompts') {
          const stages = (defaults.stages ?? []) as DeveloperStage[]
          const allowed = field.allowedValues ?? stages.map((stage) => stage.key)
          const record = has(key) && current !== null && typeof current === 'object' && !Array.isArray(current)
            ? { ...(current as Record<string, string>) }
            : {}
          control = (
            <div className="wf-preset-stage-prompts">
              {allowed.map((stageKey) => {
                const stage = stages.find((item) => item.key === stageKey)
                const defaultPrompt = stage?.prompt ?? ''
                const valueText = record[stageKey] ?? defaultPrompt
                return (
                  <label key={stageKey} className="wf-preset-field">
                    <span className="wf-preset-field__subhead">
                      {stage?.label ?? stageKey}
                      {record[stageKey] !== undefined && <span className="wf-badge wf-badge--warn">{tr("已覆盖")}</span>}
                    </span>
                    <textarea
                      className="wf-input wf-preset-field__control wf-preset-field__textarea"
                      rows={4}
                      value={valueText}
                      onChange={(e) => {
                        const next = { ...record }
                        if (e.target.value === defaultPrompt) delete next[stageKey]
                        else next[stageKey] = e.target.value
                        const base: Record<string, unknown> = { ...overrides }
                        if (Object.keys(next).length === 0) delete base[key]
                        else base[key] = next
                        onChange(base)
                      }}
                    />
                  </label>
                )
              })}
            </div>
          )
        }
        return (
          <div className="wf-preset-field" key={key}>
            {label}
            {field.description !== undefined && field.description !== '' && (
              <div className="wf-muted wf-preset-field__desc">{field.description}</div>
            )}
            {control}
            {field.control !== 'stage-prompts' && (
              <details className="wf-preset-field__details">
                <summary>{tr("查看预设默认值")}</summary>
                <pre className="wf-json">{defaultText(defaultValue)}</pre>
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}
