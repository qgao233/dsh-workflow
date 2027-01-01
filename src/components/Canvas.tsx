import { tr } from '../i18n/index.js'
/**
 * Main canvas — React Flow wrapper wiring the store to the renderer.
 *
 * @module components/Canvas
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { ReactFlow, Background, MiniMap, BackgroundVariant } from '@xyflow/react'
// The plugin bundle inlines this stylesheet once (see scripts/build-client.mjs);
// the standalone Vite demo needs this import. esbuild drops it as a bare import.
import './canvas.css'
import { useCanvasStore } from '../store/canvas.js'
import type { WorkflowNodeType } from '../model.js'
import { NodeDisplayContext, WorkflowNodeView } from '../nodes/WorkflowNodeView.js'
import { Toolbar } from './Toolbar.js'
import { Inspector } from './Inspector.js'
import { NodePalette } from './NodePalette.js'
import { FitViewOnChange } from './FitViewOnChange.js'
import { graphAriaLabelConfig, GraphControls } from './GraphControls.js'
import { IconAdd, IconDismiss } from './FluentIcons.js'

const nodeTypes = { workflow: WorkflowNodeView }

const DEFAULT_LABELS: Record<string, string> = {
  get trigger() { return tr("触发器") },
  get schedule() { return tr("定时") },
  get listen() { return tr("监听") },
  get agent() { return tr("子智能体") },
  get code() { return tr("脚本") },
  get chat() { return tr("对话") },
  get review() { return tr("审批") },
  get output() { return tr("输出") },
  if: 'If',
  switch: 'Switch',
  loop: 'Loop',
  while: 'While',
  get note() { return tr("备注") },
}

type RFInstance = { screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number } }

export function Canvas({ onExitNodeMode }: { onExitNodeMode?: () => void } = {}) {
  const nodes = useCanvasStore((s) => s.nodes)
  const edges = useCanvasStore((s) => s.edges)
  const activeEdgeIds = useCanvasStore((s) => s.activeEdgeIds)
  const onNodesChange = useCanvasStore((s) => s.onNodesChange)
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange)
  const onConnect = useCanvasStore((s) => s.onConnect)
  const select = useCanvasStore((s) => s.select)
  const selectEdge = useCanvasStore((s) => s.selectEdge)
  const addNodeAt = useCanvasStore((s) => s.addNodeAt)
  const selectedId = useCanvasStore((s) => s.selectedId)
  const viewingRun = useCanvasStore((s) => s.viewingRun)
  const exitRunView = useCanvasStore((s) => s.exitRunView)
  const trialRunAt = useCanvasStore((s) => s.trialRunAt)
  const clearTrialRun = useCanvasStore((s) => s.clearTrialRun)
  const fitViewNonce = useCanvasStore((s) => s.fitViewNonce)
  const nodeCardsCollapsed = useCanvasStore((s) => s.nodeCardsCollapsed)
  const workflowSource = useCanvasStore((s) => s.workflowSource)
  const nodeDisplayMode = useMemo(() => ({ collapsed: nodeCardsCollapsed, editable: true }), [nodeCardsCollapsed])
  const [openPanel, setOpenPanel] = useState<'nodes' | null>(null)
  const rfRef = useRef<RFInstance | null>(null)
  const renderedEdges = useMemo(() => {
    const activeIds = new Set(activeEdgeIds)
    return edges.map((edge) => {
      const classes = (edge.className ?? '')
        .split(/\s+/)
        .filter((className) => className && className !== 'wf-edge--active')
      if (activeIds.has(edge.id)) classes.push('wf-edge--active')
      return { ...edge, className: classes.join(' ') || undefined }
    })
  }, [activeEdgeIds, edges])

  // Delete / Backspace removes the selected edge, else the selected node.
  // Guarded so it never fires while typing in an input/textarea/select or a contenteditable.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return
      }
      const store = useCanvasStore.getState()
      if (store.selectedEdgeId) {
        e.preventDefault()
        store.removeEdge(store.selectedEdgeId)
      } else if (store.selectedId) {
        e.preventDefault()
        store.removeNode(store.selectedId)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const onDragOver = (e: React.DragEvent): void => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  const onDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    const kind = e.dataTransfer.getData('application/reactflow') as WorkflowNodeType
    if (!kind || !rfRef.current) return
    const pos = rfRef.current.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    addNodeAt(kind, DEFAULT_LABELS[kind] ?? kind, pos)
  }

  return (
    <NodeDisplayContext.Provider value={nodeDisplayMode}>
    <div className="wf-shell wf-designer">
      <Toolbar onExitNodeMode={onExitNodeMode} />
      {workflowSource === 'template' && (
        <div className="wf-builtin-banner" role="status">
          <span className="wf-builtin-badge">{tr("内置模板")}</span>
          <span className="wf-builtin-banner__text">
            {tr("当前为内置流程，无法直接保存；请点击「另存为」保存成自己的流程后再修改使用。")}</span>
        </div>
      )}
      <div className="wf-main">
        <div className="wf-canvas">
          {trialRunAt !== null && (
            <div className="wf-debugbanner" role="status">
              <span className="wf-debugbanner__dot" aria-hidden="true" />
              <span>{tr("试运行调试结果 ·")} {trialRunAt}{tr("（不创建实例、不写入运行记录）")}</span>
              <button className="wf-btn wf-btn--xs" onClick={clearTrialRun}>
                {tr("退出调试")}</button>
            </div>
          )}
          <ReactFlow
            nodes={nodes}
            edges={renderedEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onSelectionChange={({ nodes: selNodes, edges: selEdges }) => {
              if (selNodes.length > 0) {
                select(selNodes[0].id)
              } else if (selEdges.length > 0) {
                selectEdge(selEdges[0].id)
              } else {
                select(null)
              }
            }}
            onPaneClick={() => select(null)}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onInit={(inst) => {
              rfRef.current = inst as unknown as RFInstance
            }}
            fitView
            ariaLabelConfig={graphAriaLabelConfig()}
            proOptions={{ hideAttribution: true }}
            deleteKeyCode={null}
          >
            <FitViewOnChange nonce={fitViewNonce} />
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
            <GraphControls />
            <MiniMap nodeColor="var(--wf-border-strong)" />
          </ReactFlow>
          {viewingRun !== null && (
            <div
              className={`wf-runview wf-runview--floating wf-runview--${viewingRun.status}`}
              title={`${viewingRun.workflowName} · ${new Date(viewingRun.startedAt).toLocaleString()}`}
            >
              <span className="wf-runview__dot" aria-hidden="true" />
              <span className="wf-runview__text">
                {tr("正在查看")} {new Date(viewingRun.startedAt).toLocaleString()} {tr("的运行")}</span>
              <button className="wf-runview__exit" onClick={exitRunView}>
                {tr("返回编辑")}</button>
            </div>
          )}
          <div className="wf-canvas__tools">
            <button
              className="wf-canvas__add"
              onClick={() => setOpenPanel((v) => (v === 'nodes' ? null : 'nodes'))}
            >
              {openPanel === 'nodes' ? <IconDismiss size={15} /> : <IconAdd size={15} />}
              {openPanel !== 'nodes' && tr("添加节点")}
            </button>
          </div>
          {openPanel === 'nodes' && <NodePalette />}
        </div>
        {selectedId && <Inspector />}
      </div>
    </div>
    </NodeDisplayContext.Provider>
  )
}
