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

const TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '系统默认时区' },
  { value: 'UTC', label: 'UTC (协调世界时)' },
  { value: 'Asia/Shanghai', label: 'Asia/Shanghai (北京 UTC+8)' },
  { value: 'Asia/Hong_Kong', label: 'Asia/Hong_Kong (香港 UTC+8)' },
  { value: 'Asia/Taipei', label: 'Asia/Taipei (台北 UTC+8)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (东京 UTC+9)' },
  { value: 'Asia/Seoul', label: 'Asia/Seoul (首尔 UTC+9)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (新加坡 UTC+8)' },
  { value: 'Asia/Bangkok', label: 'Asia/Bangkok (曼谷 UTC+7)' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (印度 UTC+5:30)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (迪拜 UTC+4)' },
  { value: 'Europe/London', label: 'Europe/London (伦敦 UTC+0/+1)' },
  { value: 'Europe/Paris', label: 'Europe/Paris (巴黎 UTC+1/+2)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (柏林 UTC+1/+2)' },
  { value: 'Europe/Moscow', label: 'Europe/Moscow (莫斯科 UTC+3)' },
  { value: 'America/New_York', label: 'America/New_York (纽约 UTC-5/-4)' },
  { value: 'America/Chicago', label: 'America/Chicago (芝加哥 UTC-6/-5)' },
  { value: 'America/Denver', label: 'America/Denver (丹佛 UTC-7/-6)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (洛杉矶 UTC-8/-7)' },
  { value: 'America/Sao_Paulo', label: 'America/Sao_Paulo (圣保罗 UTC-3)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (悉尼 UTC+10/+11)' },
  { value: 'Pacific/Auckland', label: 'Pacific/Auckland (奥克兰 UTC+12/+13)' },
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

export function WorkflowNodeView({ id, data, selected }: NodeProps<WorkflowNode>) {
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
  const moreRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setLocalCollapsed(null)
  }, [globalCollapsed])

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
      <option value="stop">停止分支</option>
      <option value="continue">继续用空值</option>
    </select>
  )

  const fields: EditorField[] = [
    {
      key: 'label',
      label: '名称',
      control: (
        <input
          className="wf-node__input wf-node__input--title nodrag nopan"
          value={data.label}
          aria-label="节点名称"
          onChange={(e) => patch({ label: e.target.value })}
          onMouseDown={(e) => e.stopPropagation()}
        />
      ),
    },
  ]
  switch (data.kind) {
    case 'trigger':
      fields.push({ key: 'text', label: '触发文本', control: textarea(data.text, (v) => patch({ text: v }), 2) })
      break
    case 'schedule':
      fields.push(
        { key: 'text', label: '任务文字', control: textarea(data.text, (v) => patch({ text: v }), 2) },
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
                  表达式
                </button>
                <button
                  type="button"
                  className={cronMode === 'picker' ? 'is-active' : ''}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setCronMode('picker')
                  }}
                >
                  人性化
                </button>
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
          label: '时区',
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
        { key: 'minIntervalMs', label: '最小触发间隔（ms）', control: input(data.minIntervalMs, (v) => patch({ minIntervalMs: v }), '500') },
        { key: 'code', label: '监听脚本', control: textarea(data.code, (v) => patch({ code: v, lastRun: undefined }), 4) },
      )
      break
    case 'agent':
      fields.push(
        {
          key: 'model',
          label: '模型',
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.model ?? ''}
              onChange={(e) => patch({ model: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="">官方默认（继承）</option>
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
        { key: 'timeout', label: '运行超时（秒）', control: input(data.timeout, (v) => patch({ timeout: v }), '60') },
        { key: 'onError', label: '失败时行为', control: onErrorSelect(data.onError, (v) => patch({ onError: v })) },
      )
      break
    case 'if':
      fields.push({ key: 'condition', label: '条件', control: input(data.condition, (v) => patch({ condition: v }), 'result.ok === true') })
      break
    case 'switch':
      fields.push(
        { key: 'condition', label: '判断表达式', control: input(data.condition, (v) => patch({ condition: v }), 'result.kind') },
        { key: 'cases', label: 'Case', control: input(data.cases, (v) => patch({ cases: v }), 'a, b, c') },
      )
      break
    case 'loop':
      fields.push(
        {
          key: 'mode',
          label: '循环方式',
          control: (
            <select
              className="wf-node__select nodrag nopan"
              value={data.mode ?? 'items'}
              onChange={(e) => patch({ mode: e.target.value })}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <option value="items">遍历数组 (items)</option>
              <option value="count">固定次数 (count)</option>
            </select>
          ),
        },
        data.mode === 'count'
          ? { key: 'count', label: '次数', control: input(data.count, (v) => patch({ count: v }), '5') }
          : { key: 'itemsExpr', label: '数组表达式', control: input(data.itemsExpr, (v) => patch({ itemsExpr: v }), 'JSON.parse(result)') },
        { key: 'maxIters', label: '次数上限', control: input(data.maxIters, (v) => patch({ maxIters: v }), '100') },
        { key: 'collect', label: '收集结果', control: checkbox(data.collect ?? false, (v) => patch({ collect: v }), '收集每轮结果成数组') },
      )
      break
    case 'while':
      fields.push(
        { key: 'condition', label: '继续条件', control: input(data.condition, (v) => patch({ condition: v }), 'Number(result) < 5') },
        { key: 'maxIters', label: '次数上限', control: input(data.maxIters, (v) => patch({ maxIters: v }), '100') },
        { key: 'collect', label: '收集结果', control: checkbox(data.collect ?? false, (v) => patch({ collect: v }), '收集每轮结果成数组') },
      )
      break
    case 'code':
      fields.push(
        { key: 'timeout', label: '运行超时（秒）', control: input(data.timeout, (v) => patch({ timeout: v }), '30') },
        { key: 'onError', label: '失败时行为', control: onErrorSelect(data.onError, (v) => patch({ onError: v })) },
        { key: 'code', label: '代码', control: textarea(data.code, (v) => patch({ code: v, lastRun: undefined }), 4) },
      )
      break
    case 'output':
      fields.push({ key: 'template', label: '模板', control: textarea(data.template, (v) => patch({ template: v }), 2) })
      break
    case 'note':
      fields.push({ key: 'text', label: '备注', control: textarea(data.text, (v) => patch({ text: v }), 3) })
      break
  }
  if (data.kind !== 'note') {
    fields.push(
      { key: 'retries', label: '重试次数（0~5）', control: input(data.retries, (v) => patch({ retries: v }), '0', 'number') },
      { key: 'retryDelayMs', label: '重试间隔（ms）', control: input(data.retryDelayMs, (v) => patch({ retryDelayMs: v }), '0', 'number') },
      { key: 'notes', label: '备注', control: input(data.notes, (v) => patch({ notes: v })) },
    )
  }

  const summaryFields = editable
    ? []
    : [{ label: '名称', value: data.label }, ...nodeFieldSummaries(data)]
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

  return (
    <div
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

      <div className="wf-node__header">
        <span className="wf-node__icon">
          <NodeGlyph kind={data.kind} size={18} />
        </span>
        <span className="wf-node__type">{NODE_KIND_LABELS[data.kind]}</span>
        {runState !== '' && <span className={`wf-node__state wf-node__state--${runState}`} aria-hidden="true" />}
        <div className="wf-node__header-actions">
          <button
            type="button"
            className="wf-node__icon-btn nodrag nopan"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={toggleCollapsed}
            title={collapsed ? '展开节点内容' : '折叠节点内容'}
            aria-label={collapsed ? '展开节点内容' : '折叠节点内容'}
          >
            {collapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
          </button>
          <button
            ref={moreRef}
            type="button"
            className="wf-node__icon-btn nodrag nopan"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={toggleMenu}
            title="更多操作"
            aria-label="更多操作"
          >
            <DotsIcon />
          </button>
        </div>
      </div>

      {!collapsed && (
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
      )}

      {!collapsed && editable && (
        <span
          className="wf-node__resize nodrag nopan"
          role="separator"
          aria-label="调整节点卡片大小"
          title="拖拽调整大小"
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
              查看摘要
            </button>
            {editable && (
              <button
                type="button"
                className="wf-node__menu-danger"
                onClick={() => {
                  setMenuPos(null)
                  removeNode(id)
                }}
              >
                删除节点
              </button>
            )}
          </div>,
          overlayHost(),
        )}
    </div>
  )
}
