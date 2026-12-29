/**
 * Left-side node palette drawer. List node types grouped by category; drag an
 * item onto the canvas to place it there (or click to add at a random spot).
 * Saved workflows live in the separate 📂 工作流 drawer.
 *
 * @module components/NodePalette
 */

import { useCanvasStore } from '../store/canvas.js'
import type { WorkflowNodeType } from '../model.js'

interface Item {
  kind: WorkflowNodeType
  label: string
  icon: string
  color: string
}

const GROUPS: Array<{ group: string; items: Item[] }> = [
  {
    group: '触发',
    items: [
      { kind: 'trigger', label: '触发器', icon: '▶', color: 'var(--wf-kind-trigger)' },
      { kind: 'schedule', label: '定时触发', icon: '⏰', color: 'var(--wf-kind-schedule)' },
      { kind: 'listen', label: '监听', icon: '📡', color: 'var(--wf-kind-listen)' },
    ],
  },
  {
    group: '处理',
    items: [
      { kind: 'agent', label: 'Agent', icon: '🤖', color: 'var(--wf-kind-agent)' },
      { kind: 'code', label: 'Python 脚本', icon: '</>', color: 'var(--wf-kind-code)' },
      { kind: 'output', label: '输出', icon: '✓', color: 'var(--wf-kind-output)' },
    ],
  },
  {
    group: '逻辑',
    items: [
      { kind: 'if', label: 'If', icon: '◇', color: 'var(--wf-kind-if)' },
      { kind: 'switch', label: 'Switch', icon: '⋔', color: 'var(--wf-kind-switch)' },
      { kind: 'loop', label: 'Loop', icon: '⟳', color: 'var(--wf-kind-loop)' },
      { kind: 'while', label: 'While', icon: '↻', color: 'var(--wf-kind-while)' },
    ],
  },
  {
    group: '注释',
    items: [{ kind: 'note', label: '备注', icon: '📝', color: 'var(--wf-kind-note)' }],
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
                  {it.icon}
                </span>
                <span className="wf-palette__label">{it.label}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="wf-palette__hint">拖到右侧画布，或点击添加</div>
    </div>
  )
}
