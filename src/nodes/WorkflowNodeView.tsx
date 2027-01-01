import { tr, useLocaleRevision } from '../i18n/index.js'
/**
 * A single workflow node card rendered on the canvas.
 *
 * Header shows the node type plus collapse/expand and "more" actions; only the
 * header is draggable. The body (expanded by default) holds the editable
 * configuration form (node title included as the first field) with the first
 * 5 fields visible and a "更多" toggle for the rest.
 *
 * @module nodes/WorkflowNodeView
 */

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { WorkflowNode, WorkflowNodeData, WorkflowNodeType } from '../model.js'
import { IconChevronDown, IconChevronRight, NodeGlyph } from '../components/FluentIcons.js'
import { CronPicker } from '../components/CronPicker.js'
import { overlayHost } from '../components/overlayHost.js'
import { useCanvasStore } from '../store/canvas.js'
import {
  loadAgentModels,
  NODE_KIND_LABELS,
  nodeFieldSummaries,
  type AgentModelOption,
} from './nodeFields.js'

export type NodeDisplayMode = { collapsed: boolean; editable?: boolean }
export const NodeDisplayContext = createContext<NodeDisplayMode>({ collapsed: false, editable: true })

const KIND_META: Record<WorkflowNodeType, { color: string }> = {
  trigger: { color: 'var(--wf-kind-trigger)' },
  schedule: { color: 'var(--wf-kind-schedule)' },
  listen: { color: 'var(--wf-kind-listen)' },
  agent: { color: 'var(--wf-kind-agent)' },
  if: { color: 'var(--wf-kind-if)' },
  switch: { color: 'var(--wf-kind-switch)' },
  loop: { color: 'var(--wf-kind-loop)' },
  while: { color: 'var(--wf-kind-while)' },
  code: { color: 'var(--wf-kind-code)' },
  chat: { color: 'var(--wf-kind-agent)' },
  review: { color: 'var(--wf-kind-code)' },
  output: { color: 'var(--wf-kind-output)' },
  note: { color: 'var(--wf-kind-note)' },
}

const HANDLE = 'wf-handle wf-handle--branch'
const DEFAULT_CARD_WIDTH = 264
const DEFAULT_CARD_HEIGHT = 240
const COMPACT_WIDTH = 208

interface EditorField {
  key: string
  label: string
  head?: ReactNode
  control: ReactNode
}

const TIMEZONE_OPTIONS: Array<{ value: string; get label(): string }> = [
  { value: '', get label() { return tr("系统默认时区") } },
  { value: 'UTC', get label() { return tr("UTC (协调世界时)") } },
  { value: 'Asia/Shanghai', get label() { return tr("Asia/Shanghai (北京 UTC+8)") } },
  { value: 'Asia/Hong_Kong', get label() { return tr("Asia/Hong_Kong (香港 UTC+8)") } },
  { value: 'Asia/Taipei', get label() { return tr("Asia/Taipei (台北 UTC+8)") } },
  { value: 'Asia/Tokyo', get label() { return tr("Asia/Tokyo (东京 UTC+9)") } },
  { value: 'Asia/Seoul', get label() { return tr("Asia/Seoul (首尔 UTC+9)") } },
  { value: 'Asia/Singapore', get label() { return tr("Asia/Singapore (新加坡 UTC+8)") } },
  { value: 'Asia/Bangkok', get label() { return tr("Asia/Bangkok (曼谷 UTC+7)") } },
  { value: 'Asia/Kolkata', get label() { return tr("Asia/Kolkata (印度 UTC+5:30)") } },
  { value: 'Asia/Dubai', get label() { return tr("Asia/Dubai (迪拜 UTC+4)") } },
  { value: 'Europe/London', get label() { return tr("Europe/London (伦敦 UTC+0/+1)") } },
  { value: 'Europe/Paris', get label() { return tr("Europe/Paris (巴黎 UTC+1/+2)") } },
  { value: 'Europe/Berlin', get label() { return tr("Europe/Berlin (柏林 UTC+1/+2)") } },
  { value: 'Europe/Moscow', get label() { return tr("Europe/Moscow (莫斯科 UTC+3)") } },
  { value: 'America/New_York', get label() { return tr("America/New_York (纽约 UTC-5/-4)") } },
  { value: 'America/Chicago', get label() { return tr("America/Chicago (芝加哥 UTC-6/-5)") } },
  { value: 'America/Denver', get label() { return tr("America/Denver (丹佛 UTC-7/-6)") } },
  { value: 'America/Los_Angeles', get label() { return tr("America/Los_Angeles (洛杉矶 UTC-8/-7)") } },
  { value: 'America/Sao_Paulo', get label() { return tr("America/Sao_Paulo (圣保罗 UTC-3)") } },
  { value: 'Australia/Sydney', get label() { return tr("Australia/Sydney (悉尼 UTC+10/+11)") } },
  { value: 'Pacific/Auckland', get label() { return tr("Pacific/Auckland (奥克兰 UTC+12/+13)") } },
]

function DotsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  )
}

function FullscreenNodeIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {active ? (
        <path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M15 4v3.5A1.5 1.5 0 0 0 16.5 9H20M9 20v-3.5A1.5 1.5 0 0 0 7.5 15H4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20" />
      ) : (
        <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
      )}
    </svg>
  )
}

export function WorkflowNodeView({ id, data, selected }: NodeProps<WorkflowNode>) {
  useLocaleRevision()
  const { collapsed: globalCollapsed, editable = true } = useContext(NodeDisplayContext)
  const updateNodeData = useCanvasStore((s) => s.updateNodeData)
  const select = useCanvasStore((s) => s.select)
  const removeNode = useCanvasStore((s) => s.removeNode)
  const [localCollapsed, setLocalCollapsed] = useState<boolean | null>(null)
  const [cronMode, setCronMode] = useState<'expr' | 'picker'>('expr')
  const [liveSize, setLiveSize] = useState<{ w: number; h: number } | null>(null)
  const liveSizeRef = useRef<{ w: number; h: number } | null>(null)
  const [models, setModels] = useState<AgentModelOption[]>([])
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setLocalCollapsed(null)
  }, [globalCollapsed])

  useEffect(() => {
    if (!fullscreen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setFullscreen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [fullscreen])

  useEffect(() => {
    if (menuPos === null) return
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) === true) return
      if (moreRef.current?.contains(target) === true) return
      setMenuPos(null)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuPos(null)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuPos])

  const collapsed = localCollapsed ?? globalCollapsed
  const meta = KIND_META[data.kind]
  const runState = data.lastRun
    ? data.lastRun.running
      ? 'running'
      : data.lastRun.error
        ? 'error'
        : 'ok'
    : ''

  useEffect(() => {
    if (collapsed || !editable || data.kind !== 'agent') return
    let cancelled = false
    void loadAgentModels().then((list) => {
      if (!cancelled) setModels(list)
    })
    return () => {
      cancelled = true
    }
  }, [collapsed, editable, data.kind])

  // Branch source handles for IF / SWITCH (stacked on the right edge).
  const branches: Array<{ id: string; label: string; top: string }> = []
  // Loop / While re-entry targets (stacked on the left edge).
  const targets: Array<{ id: string; label: string; top: string }> = []
  if (data.kind === 'if') {
    branches.push(
      { id: 'true', label: 'true', top: '32%' },
      { id: 'false', label: 'false', top: '68%' },
    )
  } else if (data.kind === 'switch') {
    const cases = (data.cases ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    const n = Math.max(cases.length, 1)
    cases.forEach((c, i) => branches.push({ id: c, label: c, top: `${28 + i * ((58 - 10) / n)}%` }))
    branches.push({ id: 'default', label: 'default', top: '88%' })
  } else if (data.kind === 'loop' || data.kind === 'while') {
    branches.push(
      { id: 'iterate', label: 'iterate', top: '32%' },
      { id: 'done', label: 'done', top: '68%' },
    )
    targets.push(
      { id: 'in', label: 'in', top: '32%' },
      { id: 'back', label: 'back', top: '68%' },
    )
  }
  const isBranch = data.kind === 'if' || data.kind === 'switch' || data.kind === 'loop' || data.kind === 'while'
  const isLoop = data.kind === 'loop' || data.kind === 'while'

  const cls = [
    'wf-node',
    `wf-node--${data.kind}`,
    selected ? 'wf-node--selected' : '',
    runState ? `wf-node--${runState}` : '',
    collapsed ? 'wf-node--compact' : 'wf-node--expanded',
  ]
    .filter(Boolean)
    .join(' ')

  const renderHandles = () => (
    <>
      {isLoop ? (
        targets.map((t) => (
          <Handle key={`h-${t.id}`} type="target" position={Position.Left} id={t.id} style={{ top: t.top }} className="wf-handle" />
        ))
      ) : (
        <Handle type="target" position={Position.Left} className="wf-handle" />
      )}
      {!isBranch && <Handle type="source" position={Position.Right} className="wf-handle" />}
      {branches.map((b) => (
        <Handle key={`h-${b.id}`} type="source" position={Position.Right} id={b.id} style={{ top: b.top }} className={HANDLE} />
      ))}
      {branches.map((b) => (
        <span key={`l-${b.id}`} className="wf-node__branch-label" style={{ top: b.top }}>
          {b.label}
        </span>
      ))}
      {targets.map((t) => (
        <span key={`tl-${t.id}`} className="wf-node__branch-label wf-node__branch-label--left" style={{ top: t.top }}>
          {t.label}
        </span>
      ))}
    </>
  )

  const patch = (next: Partial<WorkflowNodeData>): void => updateNodeData(id, next)
  const input = (
    value: string | undefined,
    onChange: (value: string) => void,
    placeholder?: string,
    type: 'text' | 'number' = 'text',
  ): ReactNode => (
    <input
      className="wf-node__input nodrag nopan"
      type={type}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onMouseDown={(e) => e.stopPropagation()}
    />
  )
  const textarea = (
    value: string | undefined,
    onChange: (value: string) => void,
    rows = 2,
    placeholder?: string,
  ): ReactNode => (
    <textarea
      className="wf-node__textarea nodrag nopan"
      rows={rows}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onMouseDown={(e) => e.stopPropagation()}
    />
  )
  const checkbox = (checked: boolean, onChange: (value: boolean) => void, text: string): ReactNode => (
    <label className="wf-node__check nodrag nopan">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        onMouseDown={(e) => e.stopPropagation()}
      />
      <span>{text}</span>
    </label>
  )
  const onErrorSelect = (value: string | undefined, onChange: (value: string) => void): ReactNode => (
    <select
      className="wf-node__select nodrag nopan"
      value={value ?? 'stop'}
      onChange={(e) => onChange(e.target.value)}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <option value="stop">{tr("停止分支")}</option>
      <option value="continue">{tr("继续用空值")}</option>
    </select>
  )
  const languageSelect = (): ReactNode => (
    <select
      className="wf-node__select nodrag nopan"
      value="esm-js"
      onChange={(e) => patch({ language: e.target.value })}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <option value="esm-js">ESM JS</option>
    </select>
  )

  const fields: EditorField[] = [
    {
      key: 'label',
      label: tr("名称"),
      control: (
        <input
          className="wf-node__input wf-node__input--title nodrag nopan"
          value={data.label}
          aria-label={tr("节点名称")}
          onChange={(e) => patch({ label: e.target.value })}
          onMouseDown={(e) => e.stopPropagation()}
        />
      ),
    },
  ]
  switch (data.kind) {
    case 'trigger':
      fields.push({ key: 'text', label: tr("触发文本"), control: textarea(data.text, (v) => patch({ text: v }), 2) })
      break
    case 'schedule':
      fields.push(
        { key: 'text', label: tr("任务文字"), control: textarea(data.text, (v) => patch({ text: v }), 2) },
        {
          key: 'cron',
          label: 'Cron',
          head: (
            <div className="wf-node__field-head">
              <span className="wf-node__field-label">Cron</span>
              <div className="wf-node__cron-toggle nodrag nopan">
                <button
                  type="button"
                  className={cronMode === 'expr' ? 'is-active' : ''}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setCronMode('expr')
                  }}
                >
                  {tr("表达式")}</button>
                <button
                  type="button"
                  className={cronMode === 'picker' ? 'is-active' : ''}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setCronMode('picker')
                  }}
                >
                  {tr("人性化")}</button>
              </div>
            </div>
          ),
          control:
            cronMode === 'expr' ? (
              input(data.cron, (v) => patch({ cron: v }), '0 30 7 * * *')
            ) : (
              <CronPicker value={data.cron ?? ''} onChange={(v) => patch({ cron: v })} />
            ),
        },
        {
          key: 'timezone',
          label: tr("时区"),
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.timezone ?? ''}
              onChange={(e) => patch({ timezone: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {data.timezone !== undefined &&
                data.timezone !== '' &&
                !TIMEZONE_OPTIONS.some((option) => option.value === data.timezone) && (
                  <option value={data.timezone}>{data.timezone}</option>
                )}
              {TIMEZONE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ),
        },
      )
      break
    case 'listen':
      fields.push(
        { key: 'minIntervalMs', label: tr("最小触发间隔（ms）"), control: input(data.minIntervalMs, (v) => patch({ minIntervalMs: v }), '500') },
        { key: 'language', label: tr("语言类型"), control: languageSelect() },
        { key: 'code', label: tr("监听脚本"), control: textarea(data.code, (v) => patch({ code: v, lastRun: undefined }), 4, tr("// ESM JS: console.log(...) 每行触发一次")) },
      )
      break
    case 'agent':
      fields.push(
        {
          key: 'model',
          label: tr("模型"),
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.model ?? ''}
              onChange={(e) => patch({ model: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="">{tr("官方默认（继承）")}</option>
              {data.model !== undefined && data.model !== '' && !models.some((m) => `${m.provider}|${m.id}` === data.model) && (
                <option value={data.model}>{data.model}</option>
              )}
              {models.map((m) => (
                <option key={`${m.provider}|${m.id}`} value={`${m.provider}|${m.id}`}>
                  {m.name}（{m.provider}）
                </option>
              ))}
            </select>
          ),
        },
        { key: 'prompt', label: 'System Prompt', control: textarea(data.prompt, (v) => patch({ prompt: v }), 3) },
        { key: 'timeout', label: tr("运行超时（秒）"), control: input(data.timeout, (v) => patch({ timeout: v }), '60') },
        { key: 'onError', label: tr("失败时行为"), control: onErrorSelect(data.onError, (v) => patch({ onError: v })) },
      )
      break
    case 'chat':
      fields.push(
        { key: 'scene', label: tr("场景"), control: input(data.scene, (v) => patch({ scene: v }), 'software-engineering') },
        {
          key: 'presetId',
          label: tr("预设"),
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.presetId ?? 'developer-mode'}
              onChange={(e) => patch({ presetId: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="developer-mode">{tr("开发者模式")}</option>
            </select>
          ),
        },
      )
      break
    case 'review':
      fields.push(
        {
          key: 'presetId',
          label: tr("预设"),
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.presetId ?? 'developer-mode'}
              onChange={(e) => patch({ presetId: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="developer-mode">{tr("开发者模式")}</option>
            </select>
          ),
        },
        {
          key: 'model',
          label: tr("模型"),
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.model ?? ''}
              onChange={(e) => patch({ model: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="">{tr("官方默认（继承）")}</option>
              {data.model !== undefined && data.model !== '' && !models.some((m) => `${m.provider}|${m.id}` === data.model) && (
                <option value={data.model}>{data.model}</option>
              )}
              {models.map((m) => (
                <option key={`${m.provider}|${m.id}`} value={`${m.provider}|${m.id}`}>
                  {m.name}（{m.provider}）
                </option>
              ))}
            </select>
          ),
        },
        { key: 'prompt', label: tr("评审提示词"), control: textarea(data.prompt, (v) => patch({ prompt: v }), 3) },
        { key: 'timeout', label: tr("运行超时（秒）"), control: input(data.timeout, (v) => patch({ timeout: v }), '120') },
        { key: 'onError', label: tr("失败时行为"), control: onErrorSelect(data.onError, (v) => patch({ onError: v })) },
        {
          key: 'useStructuredConfig',
          label: tr("结构化配置"),
          control: checkbox(data.useStructuredConfig ?? false, (v) => patch({ useStructuredConfig: v }), tr("使用结构化标准与资源要求")),
        },
      )
      break
    case 'if':
      fields.push({ key: 'condition', label: tr("条件"), control: input(data.condition, (v) => patch({ condition: v }), 'result.ok === true') })
      break
    case 'switch':
      fields.push(
        { key: 'condition', label: tr("判断表达式"), control: input(data.condition, (v) => patch({ condition: v }), 'result.kind') },
        { key: 'cases', label: 'Case', control: input(data.cases, (v) => patch({ cases: v }), 'a, b, c') },
      )
      break
    case 'loop':
      fields.push(
        {
          key: 'mode',
          label: tr("循环方式"),
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.mode ?? 'items'}
              onChange={(e) => patch({ mode: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="items">{tr("遍历数组 (items)")}</option>
              <option value="count">{tr("固定次数 (count)")}</option>
            </select>
          ),
        },
        data.mode === 'count'
          ? { key: 'count', label: tr("次数"), control: input(data.count, (v) => patch({ count: v }), '5') }
          : { key: 'itemsExpr', label: tr("数组表达式"), control: input(data.itemsExpr, (v) => patch({ itemsExpr: v }), 'JSON.parse(result)') },
        { key: 'maxIters', label: tr("次数上限"), control: input(data.maxIters, (v) => patch({ maxIters: v }), '100') },
        { key: 'collect', label: tr("收集结果"), control: checkbox(data.collect ?? false, (v) => patch({ collect: v }), tr("收集每轮结果成数组")) },
      )
      break
    case 'while':
      fields.push(
        { key: 'condition', label: tr("继续条件"), control: input(data.condition, (v) => patch({ condition: v }), 'Number(result) < 5') },
        { key: 'maxIters', label: tr("次数上限"), control: input(data.maxIters, (v) => patch({ maxIters: v }), '100') },
        { key: 'collect', label: tr("收集结果"), control: checkbox(data.collect ?? false, (v) => patch({ collect: v }), tr("收集每轮结果成数组")) },
      )
      break
    case 'code':
      fields.push(
        { key: 'language', label: tr("语言类型"), control: languageSelect() },
        { key: 'code', label: tr("代码"), control: textarea(data.code, (v) => patch({ code: v, lastRun: undefined }), 4, "const input = process.env.DSH_INPUT ?? ''\nconsole.log(input)") },
        { key: 'timeout', label: tr("运行超时（秒）"), control: input(data.timeout, (v) => patch({ timeout: v }), '30') },
        { key: 'onError', label: tr("失败时行为"), control: onErrorSelect(data.onError, (v) => patch({ onError: v })) },
      )
      break
    case 'output':
      fields.push({ key: 'template', label: tr("模板"), control: textarea(data.template, (v) => patch({ template: v }), 2) })
      break
    case 'note':
      fields.push({ key: 'text', label: tr("备注"), control: textarea(data.text, (v) => patch({ text: v }), 3) })
      break
  }
  if (data.kind !== 'note') {
    fields.push(
      { key: 'retries', label: tr("重试次数（0~5）"), control: input(data.retries, (v) => patch({ retries: v }), '0', 'number') },
      { key: 'retryDelayMs', label: tr("重试间隔（ms）"), control: input(data.retryDelayMs, (v) => patch({ retryDelayMs: v }), '0', 'number') },
      { key: 'notes', label: tr("备注"), control: input(data.notes, (v) => patch({ notes: v })) },
    )
  }

  const summaryFields = editable
    ? []
    : [{ label: tr("名称"), value: data.label }, ...nodeFieldSummaries(data)]
  const storedWidth = typeof data.cardWidth === 'number' && Number.isFinite(data.cardWidth)
    ? Math.min(520, Math.max(220, data.cardWidth))
    : DEFAULT_CARD_WIDTH
  const storedHeight = typeof data.cardHeight === 'number' && Number.isFinite(data.cardHeight)
    ? Math.min(720, Math.max(140, data.cardHeight))
    : DEFAULT_CARD_HEIGHT
  const cardWidth = collapsed ? COMPACT_WIDTH : (liveSize?.w ?? storedWidth)
  const cardHeight = collapsed ? undefined : (liveSize?.h ?? storedHeight)

  const onResizePointerDown = (event: React.PointerEvent<HTMLSpanElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const startY = event.clientY
    const startW = liveSize?.w ?? storedWidth
    const startH = liveSize?.h ?? storedHeight
    const onMove = (moveEvent: PointerEvent): void => {
      const w = Math.min(520, Math.max(220, startW + moveEvent.clientX - startX))
      const h = Math.min(720, Math.max(140, startH + moveEvent.clientY - startY))
      liveSizeRef.current = { w, h }
      setLiveSize({ w, h })
    }
    const finish = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      const size = liveSizeRef.current
      liveSizeRef.current = null
      if (size !== null) updateNodeData(id, { cardWidth: size.w, cardHeight: size.h })
      setLiveSize(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const toggleCollapsed = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation()
    setLocalCollapsed(!collapsed)
  }

  const toggleMenu = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation()
    if (menuPos !== null) {
      setMenuPos(null)
      return
    }
    const rect = moreRef.current?.getBoundingClientRect()
    if (rect === undefined) {
      setMenuPos({ top: 0, left: 0 })
      return
    }
    setMenuPos({
      top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 96)),
      left: Math.max(8, Math.min(rect.right - 132, window.innerWidth - 140)),
    })
  }

  const renderHeader = (isFullscreen: boolean): ReactNode => (
    <div className="wf-node__header">
      <span className="wf-node__icon">
        <NodeGlyph kind={data.kind} size={18} />
      </span>
      <span className="wf-node__type">{NODE_KIND_LABELS[data.kind]}</span>
      {runState !== '' && <span className={`wf-node__state wf-node__state--${runState}`} aria-hidden="true" />}
      <div className="wf-node__header-actions">
        {!isFullscreen && (
          <button
            type="button"
            className="wf-node__icon-btn nodrag nopan"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={toggleCollapsed}
            title={collapsed ? tr("展开节点内容") : tr("折叠节点内容")}
            aria-label={collapsed ? tr("展开节点内容") : tr("折叠节点内容")}
          >
            {collapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
          </button>
        )}
        <button
          type="button"
          className="wf-node__icon-btn nodrag nopan"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            setMenuPos(null)
            setFullscreen(!isFullscreen)
          }}
          title={isFullscreen ? tr("退出全屏") : tr("全屏")}
          aria-label={isFullscreen ? tr("退出全屏") : tr("全屏")}
        >
          <FullscreenNodeIcon active={isFullscreen} />
        </button>
        <button
          ref={moreRef}
          type="button"
          className="wf-node__icon-btn nodrag nopan"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={toggleMenu}
          title={tr("更多操作")}
          aria-label={tr("更多操作")}
        >
          <DotsIcon />
        </button>
      </div>
    </div>
  )

  const renderBody = (): ReactNode => (
    <div
      className="wf-node__body nodrag nopan nowheel"
      onWheel={(e) => e.stopPropagation()}
    >
      {editable ? (
        <div className="wf-node__fields wf-node__form">
          {fields.map((field) => (
            <div className="wf-node__field wf-node__field--edit" key={field.key}>
              {field.head ?? <span className="wf-node__field-label">{field.label}</span>}
              {field.control}
            </div>
          ))}
        </div>
      ) : (
        <div className="wf-node__fields">
          {summaryFields.map((field, index) => (
            <div className="wf-node__field" key={`${field.label}-${index}`}>
              <span className="wf-node__field-label">{field.label}</span>
              <span className="wf-node__field-value" title={field.value}>
                {field.value}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  const fullscreenHost = fullscreen
    ? (rootRef.current?.closest<HTMLElement>('.wf-main') ?? document.querySelector<HTMLElement>('.wf-main'))
    : null
  const fullscreenCardClass = [
    'wf-node',
    `wf-node--${data.kind}`,
    'wf-node--expanded',
    'wf-node--fullscreen',
    selected ? 'wf-node--selected' : '',
    runState ? `wf-node--${runState}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  const menuHost =
    document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : overlayHost()

  return (
    <div
      ref={rootRef}
      className={cls}
      style={{
        ['--kind' as string]: meta.color,
        width: cardWidth,
        ...(cardHeight === undefined ? {} : { height: cardHeight }),
      }}
    >
      {!collapsed && data.kind !== 'note' && data.lastRun?.duration != null && (
        <span className="wf-node__duration">{data.lastRun.duration}ms</span>
      )}
      {!collapsed && data.kind !== 'note' && data.lastRun?.at && (
        <span className="wf-node__timenote">{data.lastRun.at}</span>
      )}

      {renderHeader(false)}

      {!collapsed && renderBody()}

      {!collapsed && editable && (
        <span
          className="wf-node__resize nodrag nopan"
          role="separator"
          aria-label={tr("调整节点卡片大小")}
          title={tr("拖拽调整大小")}
          onPointerDown={onResizePointerDown}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
            <path
              d="M3 13 C 8.5 13, 13 8.5, 13 3"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </span>
      )}

      {renderHandles()}

      {fullscreen && fullscreenHost !== null &&
        createPortal(
          <div
            className="wf-node-fullscreen"
            role="dialog"
            aria-label={data.label || NODE_KIND_LABELS[data.kind]}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={fullscreenCardClass}
              style={{ ['--kind' as string]: meta.color }}
            >
              {renderHeader(true)}
              {renderBody()}
            </div>
          </div>,
          fullscreenHost,
        )}

      {menuPos !== null &&
        createPortal(
          <div
            ref={menuRef}
            className="wf-node__menu"
            style={{ top: menuPos.top, left: menuPos.left }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                select(id)
                setMenuPos(null)
              }}
            >
              {tr("查看摘要")}</button>
            {editable && (
              <button
                type="button"
                className="wf-node__menu-danger"
                onClick={() => {
                  setMenuPos(null)
                  setFullscreen(false)
                  removeNode(id)
                }}
              >
                {tr("删除节点")}</button>
            )}
          </div>,
          menuHost,
        )}
    </div>
  )
}
