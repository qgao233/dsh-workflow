import { tr } from '../i18n/index.js'
/**
 * Right-hand Inspector — read-only summary of the selected node. Editing
 * happens inline inside the node card itself; schedule / listen nodes now
 * enter runtime only when an instance is run, so this panel has no
 * save/start actions.
 *
 * @module components/Inspector
 */

import { useCanvasStore } from '../store/canvas.js'
import { NODE_KIND_LABELS, nodeFieldSummaries } from '../nodes/nodeFields.js'
import { NodeGlyph } from './FluentIcons.js'
import { ReviewGateConfigPanel } from './ReviewGateConfigPanel.js'

export function Inspector() {
  const node = useCanvasStore((s) => s.nodes.find((n) => n.id === s.selectedId))
  const removeNode = useCanvasStore((s) => s.removeNode)
  const updateNodeData = useCanvasStore((s) => s.updateNodeData)

  if (!node) {
    return (
      <aside className="wf-inspector wf-inspector--empty">
        <p>{tr("点击节点查看摘要。")}</p>
      </aside>
    )
  }
  const d = node.data
  const fields = nodeFieldSummaries(d)

  const stateText = d.lastRun
    ? d.lastRun.running
      ? tr("运行中")
      : d.lastRun.error
        ? tr("失败")
        : tr("运行成功")
    : tr("未运行")
  const stateClass = d.lastRun
    ? d.lastRun.running
      ? 'running'
      : d.lastRun.error
        ? 'failed'
        : 'succeeded'
    : 'idle'
  const runState = d.lastRun
    ? d.lastRun.running
      ? 'running'
      : d.lastRun.error
        ? 'error'
        : 'ok'
    : ''

  const outputValue =
    d.lastRun?.value === undefined
      ? undefined
      : typeof d.lastRun.value === 'string'
        ? d.lastRun.value
        : JSON.stringify(d.lastRun.value, null, 2)

  return (
    <aside className="wf-inspector wf-inspector--summary">
      <header className="wf-inspector__head wf-node__header">
        <span className="wf-node__icon">
          <NodeGlyph kind={d.kind} size={18} />
        </span>
        <span className="wf-node__type">{NODE_KIND_LABELS[d.kind]}</span>
        {runState !== '' && <span className={`wf-node__state wf-node__state--${runState}`} aria-hidden="true" />}
        <div className="wf-node__header-actions">
          <button className="wf-btn wf-btn--xs wf-btn--danger" onClick={() => removeNode(node.id)}>
            {tr("删除节点")}</button>
        </div>
      </header>

      <section className="wf-summary">
        <div className="wf-summary__eyebrow">{tr("SUMMARY · 当前状态")}</div>
        <h3 className="wf-summary__title">{d.label}</h3>
        <div className="wf-summary__state">
          <span className={`wf-status wf-status--${stateClass}`}>{stateText}</span>
        </div>
        <dl className="wf-summary__meta">
          {fields.map((field, index) => (
            <div className="wf-summary__kv" key={`${field.label}-${index}`}>
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {(d.kind === 'chat' || d.kind === 'review') && (
        <section className="wf-summary">
          <div className="wf-summary__eyebrow">{tr("CONFIG · 节点配置")}</div>
          <ReviewGateConfigPanel node={node} onChange={(patch) => updateNodeData(node.id, patch)} />
        </section>
      )}

      {d.lastRun && (
        <section className="wf-summary">
          <div className="wf-summary__eyebrow">{tr("RUNTIME · 运行结果")}</div>
          {d.kind !== 'output' && d.kind !== 'trigger' && d.lastRun.input !== undefined && d.lastRun.input !== '' && (
            <div className="wf-summary__block">
              <div className="wf-summary__block-label">Input</div>
              <pre className="wf-summary__pre">{d.lastRun.input}</pre>
            </div>
          )}
          {d.kind !== 'trigger' && d.kind !== 'schedule' && outputValue !== undefined && (
            <div className="wf-summary__block">
              <div className="wf-summary__block-label">Output</div>
              <pre className="wf-summary__pre">{outputValue}</pre>
            </div>
          )}
          {d.lastRun.logs && d.lastRun.logs.length > 0 && (
            <div className="wf-summary__block">
              <div className="wf-summary__block-label">Logs</div>
              <pre className="wf-summary__pre">{d.lastRun.logs.join('\n')}</pre>
            </div>
          )}
          {d.lastRun.error && (
            <div className="wf-summary__block">
              <div className="wf-summary__block-label">Error</div>
              <pre className="wf-summary__pre wf-summary__pre--error">{d.lastRun.error}</pre>
            </div>
          )}
        </section>
      )}
    </aside>
  )
}
