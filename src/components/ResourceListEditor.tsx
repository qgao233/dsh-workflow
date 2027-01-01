import { tr } from '../i18n/index.js'
/**
 * Editable list of BlueprintResourceDef rows (key/label/required/kind/
 * options/description/placeholder/group), used by the review-node structured
 * form and the preset editor.
 *
 * @module components/ResourceListEditor
 */
import type { BlueprintResourceDef, BlueprintResourceKind } from '../reviewCatalog.js'

const KINDS: Array<{ value: BlueprintResourceKind; get label(): string }> = [
  { value: 'text', get label() { return tr("文本") } },
  { value: 'url', get label() { return tr("链接") } },
  { value: 'secret-ref', get label() { return tr("密钥引用") } },
  { value: 'choice', get label() { return tr("选项") } },
]

const GROUPS: Array<{ value: NonNullable<BlueprintResourceDef['group']>; get label(): string }> = [
  { value: 'env', get label() { return tr("环境") } },
  { value: 'network', get label() { return tr("网络") } },
  { value: 'database', get label() { return tr("数据库") } },
  { value: 'deploy', get label() { return tr("部署") } },
]

function updateAt(list: BlueprintResourceDef[], index: number, patch: Partial<BlueprintResourceDef>): BlueprintResourceDef[] {
  return list.map((item, i) => (i === index ? { ...item, ...patch } : item))
}

export function ResourceListEditor({
  value,
  onChange,
  addLabel,
}: {
  value: BlueprintResourceDef[]
  onChange: (next: BlueprintResourceDef[]) => void
  addLabel?: string
}) {
  const rows = Array.isArray(value) ? value : []
  const move = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= rows.length) return
    const next = [...rows]
    const [item] = next.splice(index, 1)
    if (item !== undefined) next.splice(target, 0, item)
    onChange(next)
  }
  return (
    <div className="wf-reslist">
      {rows.map((def, index) => (
        <div className="wf-reslist__row" key={`${def.key}-${index}`}>
          <div className="wf-reslist__line">
            <input
              className="wf-input wf-reslist__key"
              value={def.key}
              placeholder={tr("key（如 domain）")}
              aria-label={tr("资源 key")}
              onChange={(e) => onChange(updateAt(rows, index, { key: e.target.value }))}
            />
            <input
              className="wf-input wf-reslist__label"
              value={def.label}
              placeholder={tr("显示名称")}
              aria-label={tr("资源名称")}
              onChange={(e) => onChange(updateAt(rows, index, { label: e.target.value }))}
            />
            <select
              className="wf-select"
              value={def.kind ?? 'text'}
              aria-label={tr("字段类型")}
              onChange={(e) => onChange(updateAt(rows, index, { kind: e.target.value as BlueprintResourceKind }))}
            >
              {KINDS.map((kind) => (
                <option key={kind.value} value={kind.value}>{kind.label}</option>
              ))}
            </select>
            <label className="wf-reslist__check">
              <input
                type="checkbox"
                checked={def.required === true}
                onChange={(e) => onChange(updateAt(rows, index, { required: e.target.checked }))}
              />
              <span>{tr("必填")}</span>
            </label>
            <div className="wf-reslist__actions">
              <button type="button" className="wf-btn wf-btn--xs" disabled={index === 0} title={tr("上移")} onClick={() => move(index, -1)}>↑</button>
              <button type="button" className="wf-btn wf-btn--xs" disabled={index === rows.length - 1} title={tr("下移")} onClick={() => move(index, 1)}>↓</button>
              <button
                type="button"
                className="wf-btn wf-btn--xs wf-btn--danger"
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              >
                {tr("删除")}
              </button>
            </div>
          </div>
          <div className="wf-reslist__line">
            <input
              className="wf-input wf-reslist__desc"
              value={def.description ?? ''}
              placeholder={tr("说明（可选）")}
              aria-label={tr("资源说明")}
              onChange={(e) => onChange(updateAt(rows, index, { description: e.target.value }))}
            />
            {def.kind === 'choice' && (
              <input
                className="wf-input wf-reslist__options"
                value={(def.options ?? []).join(', ')}
                placeholder={tr("选项（逗号分隔）")}
                aria-label={tr("选项列表")}
                onChange={(e) =>
                  onChange(
                    updateAt(rows, index, {
                      options: e.target.value
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean),
                    }),
                  )
                }
              />
            )}
            <input
              className="wf-input wf-reslist__placeholder"
              value={def.placeholder ?? ''}
              placeholder={tr("占位提示（可选）")}
              aria-label={tr("占位提示")}
              onChange={(e) => onChange(updateAt(rows, index, { placeholder: e.target.value }))}
            />
            <select
              className="wf-select"
              value={def.group ?? ''}
              aria-label={tr("分组")}
              onChange={(e) => onChange(updateAt(rows, index, { group: e.target.value === '' ? undefined : (e.target.value as BlueprintResourceDef['group']) }))}
            >
              <option value="">{tr("无分组")}</option>
              {GROUPS.map((group) => (
                <option key={group.value} value={group.value}>{group.label}</option>
              ))}
            </select>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="wf-btn wf-btn--xs"
        onClick={() => onChange([...rows, { key: '', label: '', required: false, kind: 'text' }])}
      >
        {addLabel ?? tr("添加资源项")}
      </button>
    </div>
  )
}
