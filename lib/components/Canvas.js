import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Main canvas — React Flow wrapper wiring the store to the renderer.
 *
 * @module components/Canvas
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, MiniMap, BackgroundVariant } from '@xyflow/react';
// The plugin bundle inlines this stylesheet once (see scripts/build-client.mjs);
// the standalone Vite demo needs this import. esbuild drops it as a bare import.
import './canvas.css';
import { useCanvasStore } from '../store/canvas.js';
import { NodeDisplayContext, WorkflowNodeView } from '../nodes/WorkflowNodeView.js';
import { Toolbar } from './Toolbar.js';
import { Inspector } from './Inspector.js';
import { NodePalette } from './NodePalette.js';
import { FitViewOnChange } from './FitViewOnChange.js';
import { IconAdd, IconDismiss } from './FluentIcons.js';
const nodeTypes = { workflow: WorkflowNodeView };
const DEFAULT_LABELS = {
    trigger: '触发器',
    schedule: '定时',
    listen: '监听',
    agent: 'Agent',
    code: 'Python 脚本',
    output: '输出',
    if: 'If',
    switch: 'Switch',
    loop: 'Loop',
    while: 'While',
    note: '备注',
};
export function Canvas({ onExitNodeMode } = {}) {
    const nodes = useCanvasStore((s) => s.nodes);
    const edges = useCanvasStore((s) => s.edges);
    const activeEdgeIds = useCanvasStore((s) => s.activeEdgeIds);
    const onNodesChange = useCanvasStore((s) => s.onNodesChange);
    const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);
    const onConnect = useCanvasStore((s) => s.onConnect);
    const select = useCanvasStore((s) => s.select);
    const selectEdge = useCanvasStore((s) => s.selectEdge);
    const addNodeAt = useCanvasStore((s) => s.addNodeAt);
    const selectedId = useCanvasStore((s) => s.selectedId);
    const viewingRun = useCanvasStore((s) => s.viewingRun);
    const exitRunView = useCanvasStore((s) => s.exitRunView);
    const trialRunAt = useCanvasStore((s) => s.trialRunAt);
    const clearTrialRun = useCanvasStore((s) => s.clearTrialRun);
    const fitViewNonce = useCanvasStore((s) => s.fitViewNonce);
    const nodeCardsCollapsed = useCanvasStore((s) => s.nodeCardsCollapsed);
    const workflowSource = useCanvasStore((s) => s.workflowSource);
    const nodeDisplayMode = useMemo(() => ({ collapsed: nodeCardsCollapsed, editable: true }), [nodeCardsCollapsed]);
    const [openPanel, setOpenPanel] = useState(null);
    const rfRef = useRef(null);
    const renderedEdges = useMemo(() => {
        const activeIds = new Set(activeEdgeIds);
        return edges.map((edge) => {
            const classes = (edge.className ?? '')
                .split(/\s+/)
                .filter((className) => className && className !== 'wf-edge--active');
            if (activeIds.has(edge.id))
                classes.push('wf-edge--active');
            return { ...edge, className: classes.join(' ') || undefined };
        });
    }, [activeEdgeIds, edges]);
    // Delete / Backspace removes the selected edge, else the selected node.
    // Guarded so it never fires while typing in an input/textarea/select or a contenteditable.
    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key !== 'Delete' && e.key !== 'Backspace')
                return;
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
                return;
            }
            const store = useCanvasStore.getState();
            if (store.selectedEdgeId) {
                e.preventDefault();
                store.removeEdge(store.selectedEdgeId);
            }
            else if (store.selectedId) {
                e.preventDefault();
                store.removeNode(store.selectedId);
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);
    const onDragOver = (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    };
    const onDrop = (e) => {
        e.preventDefault();
        const kind = e.dataTransfer.getData('application/reactflow');
        if (!kind || !rfRef.current)
            return;
        const pos = rfRef.current.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        addNodeAt(kind, DEFAULT_LABELS[kind] ?? kind, pos);
    };
    return (_jsx(NodeDisplayContext.Provider, { value: nodeDisplayMode, children: _jsxs("div", { className: "wf-shell wf-designer", children: [_jsx(Toolbar, { onExitNodeMode: onExitNodeMode }), workflowSource === 'template' && (_jsxs("div", { className: "wf-builtin-banner", role: "status", children: [_jsx("span", { className: "wf-builtin-badge", children: "\u5185\u7F6E\u6A21\u677F" }), _jsx("span", { className: "wf-builtin-banner__text", children: "\u5F53\u524D\u4E3A\u5185\u7F6E\u6D41\u7A0B\uFF0C\u65E0\u6CD5\u76F4\u63A5\u4FDD\u5B58\uFF1B\u8BF7\u70B9\u51FB\u300C\u53E6\u5B58\u4E3A\u300D\u4FDD\u5B58\u6210\u81EA\u5DF1\u7684\u6D41\u7A0B\u540E\u518D\u4FEE\u6539\u4F7F\u7528\u3002" })] })), _jsxs("div", { className: "wf-main", children: [_jsxs("div", { className: "wf-canvas", children: [trialRunAt !== null && (_jsxs("div", { className: "wf-debugbanner", role: "status", children: [_jsx("span", { className: "wf-debugbanner__dot", "aria-hidden": "true" }), _jsxs("span", { children: ["\u8BD5\u8FD0\u884C\u8C03\u8BD5\u7ED3\u679C \u00B7 ", trialRunAt, "\uFF08\u4E0D\u521B\u5EFA\u5B9E\u4F8B\u3001\u4E0D\u5199\u5165\u8FD0\u884C\u8BB0\u5F55\uFF09"] }), _jsx("button", { className: "wf-btn wf-btn--xs", onClick: clearTrialRun, children: "\u9000\u51FA\u8C03\u8BD5" })] })), _jsxs(ReactFlow, { nodes: nodes, edges: renderedEdges, nodeTypes: nodeTypes, onNodesChange: onNodesChange, onEdgesChange: onEdgesChange, onConnect: onConnect, onSelectionChange: ({ nodes: selNodes, edges: selEdges }) => {
                                        if (selNodes.length > 0) {
                                            select(selNodes[0].id);
                                        }
                                        else if (selEdges.length > 0) {
                                            selectEdge(selEdges[0].id);
                                        }
                                        else {
                                            select(null);
                                        }
                                    }, onPaneClick: () => select(null), onDragOver: onDragOver, onDrop: onDrop, onInit: (inst) => {
                                        rfRef.current = inst;
                                    }, fitView: true, proOptions: { hideAttribution: true }, deleteKeyCode: null, children: [_jsx(FitViewOnChange, { nonce: fitViewNonce }), _jsx(Background, { variant: BackgroundVariant.Dots, gap: 18, size: 1 }), _jsx(Controls, {}), _jsx(MiniMap, { nodeColor: "var(--wf-border-strong)" })] }), viewingRun !== null && (_jsxs("div", { className: `wf-runview wf-runview--floating wf-runview--${viewingRun.status}`, title: `${viewingRun.workflowName} · ${new Date(viewingRun.startedAt).toLocaleString()}`, children: [_jsx("span", { className: "wf-runview__dot", "aria-hidden": "true" }), _jsxs("span", { className: "wf-runview__text", children: ["\u6B63\u5728\u67E5\u770B ", new Date(viewingRun.startedAt).toLocaleString(), " \u7684\u8FD0\u884C"] }), _jsx("button", { className: "wf-runview__exit", onClick: exitRunView, children: "\u8FD4\u56DE\u7F16\u8F91" })] })), _jsx("div", { className: "wf-canvas__tools", children: _jsxs("button", { className: "wf-canvas__add", onClick: () => setOpenPanel((v) => (v === 'nodes' ? null : 'nodes')), children: [openPanel === 'nodes' ? _jsx(IconDismiss, { size: 15 }) : _jsx(IconAdd, { size: 15 }), openPanel !== 'nodes' && '添加节点'] }) }), openPanel === 'nodes' && _jsx(NodePalette, {})] }), selectedId && _jsx(Inspector, {})] })] }) }));
}
