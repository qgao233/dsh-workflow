import { tr } from '../i18n/index.js'
/**
 * Left-side node palette drawer. List node types grouped by category; drag an
 * item onto the canvas to place it there (or click to add at a random spot).
 * Saved workflows live in the separate 📂 工作流 drawer.
 *
 * @module components/NodePalette
 */

import { useCanvasStore } from '../store/canvas.js'
import type { WorkflowNodeType } from '../model.js'
import { NodeGlyph } from './FluentIcons.js'

interface Item {
  kind: WorkflowNodeType
  label: string
  color: string
}

const GROUPS: Array<{ get group(): string; items: Item[] }> = [
  {
    get group() { return tr("触发") },
    items: [
      { kind: 'trigger', get label() { return tr("触发器") }, color: 'var(--wf-kind-trigger)' },
      { kind: 'schedule', get label() { return tr("定时") }, color: 'var(--wf-kind-schedule)' },
      { kind: 'listen', get label() { return tr("监听") }, color: 'var(--wf-kind-listen)' },
    ],
  },
  {
    get group() { return tr("处理") },
    items: [
      { kind: 'agent', get label() { return tr("子智能体") }, color: 'var(--wf-kind-agent)' },
      { kind: 'chat', get label() { return tr("对话") }, color: 'var(--wf-kind-agent)' },
      { kind: 'review', get label() { return tr("审批") }, color: 'var(--wf-kind-code)' },
      { kind: 'code', get label() { return tr("脚本") }, color: 'var(--wf-kind-code)' },
      { kind: 'output', get label() { return tr("输出") }, color: 'var(--wf-kind-output)' },
    ],
  },
  {
    get group() { return tr("逻辑") },
    items: [
      { kind: 'if', label: 'If', color: 'var(--wf-kind-if)' },
      { kind: 'switch', label: 'Switch', color: 'var(--wf-kind-switch)' },
      { kind: 'loop', label: 'Loop', color: 'var(--wf-kind-loop)' },
      { kind: 'while', label: 'While', color: 'var(--wf-kind-while)' },
    ],
  },
  {
    get group() { return tr("注释") },
    items: [{ kind: 'note', get label() { return tr("备注") }, color: 'var(--wf-kind-note)' }],
  },
]

export function NodePalette() {
  const addNodeAt = useCanvasStore((s) => s.addNodeAt)

  return (
    <div className="wf-palette">
      <div className="wf-palette__body">
        {GROUPS.map((g) => (
          <div key={g.group} className="wf-palette__group">
            <div className="wf-palette__group-title">{g.group}</div>
            {g.items.map((it) => (
              <div
                key={it.kind}
                className="wf-palette__item"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/reactflow', it.kind)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onClick={() =>
                  addNodeAt(it.kind, it.label, { x: 160 + Math.random() * 240, y: 120 + Math.random() * 240 })
                }
              >
                <span className="wf-palette__icon" style={{ ['--kind' as string]: it.color }}>
                  <NodeGlyph kind={it.kind} size={15} />
                </span>
                <span className="wf-palette__label">{it.label}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="wf-palette__hint">{tr("拖到右侧画布，或点击添加")}</div>
    </div>
  )
}
