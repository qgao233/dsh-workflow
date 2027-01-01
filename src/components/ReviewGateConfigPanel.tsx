import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { tr } from '../i18n/index.js'
/**
 * Editable chat/review configuration shown in the designer Inspector (and
 * reachable from the node card fields): preset selection, stage catalog,
 * preset-default overrides, review literal config, structured criteria /
 * resources, revert target and maxRounds.
 *
 * @module components/ReviewGateConfigPanel
 */
import type { WorkflowNode, WorkflowNodeData } from '../model.js'
import type { BlueprintResourceDef, DeveloperStage, PresetDefinition } from './presetTypes.js'
import { fetchPresetCatalog } from './presetClient.js'
import { PresetOverridesEditor } from './PresetOverridesEditor.js'
import { ResourceListEditor } from './ResourceListEditor.js'
import { useCanvasStore } from '../store/canvas.js'
import { upstreamChatCandidates } from '../reviewCatalog.js'
import { loadAgentModels, type AgentModelOption } from '../nodes/nodeFields.js'

const DEFAULT_CRITERIA = {
  correctness: true,
  tests: true,
  deployability: true,
  blueprintConformance: true,
} as const

type CriterionKey = keyof typeof DEFAULT_CRITERIA

const CRITERIA: Array<{ key: CriterionKey; get label(): string }> = [
  { key: 'correctness', get label() { return tr("正确性") } },
  { key: 'tests', get label() { return tr("测试") } },
  { key: 'deployability', get label() { return tr("可部署性") } },
  { key: 'blueprintConformance', get label() { return tr("蓝图一致性") } },
]

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="wf-preset-field">
      <span className="wf-preset-field__label">{label}</span>
      {children}
      {hint !== undefined && hint !== '' && <span className="wf-muted wf-preset-field__desc">{hint}</span>}
    </label>
  )
}

function StageInfo({ stage }: { stage: DeveloperStage }) {
  return (
    <div className="wf-stage-info">
      <div><strong>{stage.label}</strong> · {stage.role}{stage.optional === true ? ` · ${tr("可选阶段")}` : ''}</div>
      {stage.artifacts.length > 0 && (
        <div className="wf-muted">
          {tr("产物")}：{stage.artifacts.map((art) => `${art.fileName}${art.required ? `（${tr("必需")}）` : ''}`).join('、')}
        </div>
      )}
      {stage.checklist.length > 0 && (
        <details>
          <summary>{tr("完成自检清单")}（{stage.checklist.length}）</summary>
          <ol className="wf-stage-info__list">
            {stage.checklist.map((item, index) => <li key={index}>{item}</li>)}
          </ol>
        </details>
      )}
      {stage.evidenceRequired === true && <div className="wf-muted">{tr("需要交付证据块")}</div>}
      {stage.rework?.maxRounds !== undefined && (
        <div className="wf-muted">{tr("阶段默认最大返工轮数")}：{stage.rework.maxRounds}</div>
      )}
    </div>
  )
}

export function ReviewGateConfigPanel({
  node,
  onChange,
}: {
  node: WorkflowNode
  onChange: (patch: Partial<WorkflowNodeData>) => void
}) {
  const data = node.data
  const [presets, setPresets] = useState<PresetDefinition[]>([])
  const [error, setError] = useState('')
  const [models, setModels] = useState<AgentModelOption[]>([])
  const nodes = useCanvasStore((state) => state.nodes)
  const edges = useCanvasStore((state) => state.edges)

  useEffect(() => {
    let cancelled = false
    void fetchPresetCatalog()
      .then((result) => {
        if (!cancelled) {
          setPresets(result.presets)
          setError('')
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (data.kind !== 'review') return
    let cancelled = false
    void loadAgentModels().then((list) => {
      if (!cancelled) setModels(list)
    })
    return () => {
      cancelled = true
    }
  }, [data.kind])

  if (error !== '') return <div className="wf-muted">{tr("预设加载失败")}：{error}</div>
  if (presets.length === 0) return <div className="wf-muted">{tr("正在加载预设…")}</div>

  const preset = presets.find((item) => item.id === (data.presetId ?? 'developer-mode')) ?? presets[0]!
  const stages = preset.defaults.stages ?? []
  const stage = stages.find((item) => item.key === data.stageKey)
  const criteria = { ...DEFAULT_CRITERIA, ...(data.criteria ?? {}) }
  const resources = data.resources ?? []
  const candidates = upstreamChatCandidates(
    {
      nodes: nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
      edges: edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
    },
    node.id,
  )
  const currentRevert = data.revertTargetNodeId ?? ''

  const importPresetResources = (): void => {
    const next = [...resources]
    for (const def of (preset.defaults.defaultResources ?? []) as BlueprintResourceDef[]) {
      if (!next.some((item) => item.key === def.key)) next.push({ ...def })
    }
    onChange({ resources: next })
  }

  return (
    <div className="wf-config-panel">
      <section className="wf-config-panel__section">
        <h4>{tr("预设与阶段")}</h4>
        <Field label={tr("预设")}>
          <select
            className="wf-select"
            value={preset.id}
            onChange={(e) => {
              const next = e.target.value
              const nextPreset = presets.find((item) => item.id === next)
              const stillExists = (nextPreset?.defaults.stages ?? []).some((item) => item.key === data.stageKey)
              onChange({ presetId: next, ...(stillExists ? {} : { stageKey: undefined }) })
            }}
          >
            {presets.map((item) => (
              <option key={item.id} value={item.id}>{item.name}（{item.id}）</option>
            ))}
          </select>
        </Field>
        <Field label={tr("阶段（stageKey）")} hint={tr("阶段目录来自所选预设；内置流程节点通过 stageKey 引用，不内嵌阶段提示词。")}>
          <select
            className="wf-select"
            value={data.stageKey ?? ''}
            onChange={(e) => onChange({ stageKey: e.target.value === '' ? undefined : e.target.value })}
          >
            <option value="">{tr("不使用阶段")}</option>
            {stages.map((item) => (
              <option key={item.key} value={item.key}>{item.label}（{item.key}）</option>
            ))}
          </select>
        </Field>
        {stage !== undefined && <StageInfo stage={stage} />}
        {data.kind === 'chat' && (
          <Field label={tr("场景")}>
            <input
              className="wf-input wf-preset-field__control"
              value={data.scene ?? ''}
              placeholder="software-engineering"
              onChange={(e) => onChange({ scene: e.target.value })}
            />
          </Field>
        )}
      </section>

      <section className="wf-config-panel__section">
        <h4>{tr("预设默认项")}</h4>
        <div className="wf-muted wf-config-panel__hint">
          {tr("按预设声明动态渲染；未修改的项保持继承。提示词、skills、tools 与阶段提示词通过派生预设应用到新建会话。")}
        </div>
        <PresetOverridesEditor
          preset={preset}
          value={data.presetOverrides}
          onChange={(next) => onChange({ presetOverrides: Object.keys(next).length === 0 ? undefined : next })}
        />
      </section>

      {data.kind === 'review' && (
        <section className="wf-config-panel__section">
          <h4>{tr("审批配置")}</h4>
          <Field label={tr("模型")}>
            <select
              className="wf-select"
              value={data.model ?? ''}
              onChange={(e) => onChange({ model: e.target.value })}
            >
              <option value="">{tr("官方默认（继承）")}</option>
              {data.model !== undefined && data.model !== '' && !models.some((item) => `${item.provider}|${item.id}` === data.model) && (
                <option value={data.model}>{data.model}</option>
              )}
              {models.map((item) => (
                <option key={`${item.provider}|${item.id}`} value={`${item.provider}|${item.id}`}>
                  {item.name}（{item.provider}）
                </option>
              ))}
            </select>
          </Field>
          <Field label={tr("评审提示词")}>
            <textarea
              className="wf-input wf-preset-field__control wf-preset-field__textarea"
              rows={5}
              value={data.prompt ?? ''}
              onChange={(e) => onChange({ prompt: e.target.value })}
            />
          </Field>
          <div className="wf-form-grid">
            <Field label={tr("运行超时（秒）")}>
              <input
                className="wf-input wf-preset-field__control"
                value={data.timeout ?? ''}
                placeholder="120"
                onChange={(e) => onChange({ timeout: e.target.value })}
              />
            </Field>
            <Field label={tr("失败时行为")}>
              <select
                className="wf-select"
                value={data.onError ?? 'stop'}
                onChange={(e) => onChange({ onError: e.target.value })}
              >
                <option value="stop">{tr("停止分支")}</option>
                <option value="continue">{tr("继续用空值")}</option>
              </select>
            </Field>
            <Field label={tr("失败重试次数（0~5）")}>
              <input
                className="wf-input wf-preset-field__control"
                type="number"
                value={data.retries ?? ''}
                placeholder="0"
                onChange={(e) => onChange({ retries: e.target.value })}
              />
            </Field>
            <Field label={tr("重试间隔（毫秒，0~10000）")}>
              <input
                className="wf-input wf-preset-field__control"
                type="number"
                value={data.retryDelayMs ?? ''}
                placeholder="0"
                onChange={(e) => onChange({ retryDelayMs: e.target.value })}
              />
            </Field>
            <Field
              label={tr("最大返工轮数")}
              hint={tr("留空则采用阶段目录的 rework.maxRounds；0 表示不限制。")}
            >
              <input
                className="wf-input wf-preset-field__control"
                type="number"
                min={0}
                value={data.maxRounds ?? ''}
                placeholder={stage?.rework?.maxRounds !== undefined ? String(stage.rework.maxRounds) : '0'}
                onChange={(e) => onChange({ maxRounds: e.target.value === '' ? undefined : e.target.value })}
              />
            </Field>
          </div>
          <Field
            label={tr("打回目标节点")}
            hint={tr("仅可回退到当前审批节点可达的上游对话节点；留空自动选择最近的直接上游对话节点。")}
          >
            <select
              className="wf-select"
              value={currentRevert}
              onChange={(e) => onChange({ revertTargetNodeId: e.target.value === '' ? null : e.target.value })}
            >
              <option value="">{tr("自动（直接上游对话节点）")}</option>
              {candidates.map((item) => (
                <option key={item.id} value={item.id}>{item.label}（{tr("距 {distance} 跳", { distance: item.distance })}）</option>
              ))}
              {currentRevert !== '' && !candidates.some((item) => item.id === currentRevert) && (
                <option value={currentRevert}>{tr("当前值")}：{currentRevert}（{tr("不可达")}）</option>
              )}
            </select>
          </Field>
          <Field label={tr("结构化配置")}>
            <label className="wf-preset-field__check">
              <input
                type="checkbox"
                checked={data.useStructuredConfig === true}
                onChange={(e) => {
                  const enabled = e.target.checked
                  onChange(
                    enabled
                      ? {
                          useStructuredConfig: true,
                          criteria: { ...DEFAULT_CRITERIA, ...(data.criteria ?? {}) },
                          resources: data.resources ?? [],
                        }
                      : { useStructuredConfig: false },
                  )
                }}
              />
              <span>{tr("使用结构化标准与资源要求")}</span>
            </label>
          </Field>
          {data.useStructuredConfig === true && (
            <div className="wf-structured-config">
              <div className="wf-preset-field__checks">
                {CRITERIA.map((item) => (
                  <label key={item.key} className="wf-preset-field__check">
                    <input
                      type="checkbox"
                      checked={criteria[item.key] === true}
                      onChange={(e) => onChange({ criteria: { ...criteria, [item.key]: e.target.checked } })}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
              <div className="wf-preset-field__subhead">
                {tr("资源要求清单")}
                <button type="button" className="wf-btn wf-btn--xs" onClick={importPresetResources}>
                  {tr("从预设默认资源导入")}
                </button>
              </div>
              <ResourceListEditor value={resources} onChange={(next) => onChange({ resources: next })} />
              <div className="wf-muted wf-config-panel__hint">
                {tr("上游蓝图在运行时才存在：审批节点工作台会默认以其 resources 为要求清单，也可在这里导入预设默认资源。")}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
