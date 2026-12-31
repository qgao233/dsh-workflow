import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Read-only graph of one instance: nodes/edges come from the frozen definition
 * snapshot, visual run state comes from `instance.nodeStates`. Reuses the same
 * node renderer as the designer canvas (no drag / connect / delete / editing).
 *
 * @module components/InstanceGraphView
 */
import { useMemo } from 'react';
import { Background, BackgroundVariant, MiniMap, ReactFlow } from '@xyflow/react';
import { NodeDisplayContext, WorkflowNodeView } from '../nodes/WorkflowNodeView.js';
import { FitViewOnChange } from './FitViewOnChange.js';
import { graphAriaLabelConfig, GraphControls } from './GraphControls.js';
const nodeTypes = { workflow: WorkflowNodeView };
function syntheticRun(state) {
    if (state === undefined)
        return undefined;
    const at = '';
    switch (state.status) {
        case 'working':
        case 'in_review':
        case 'changes_requested':
            return { logs: [], at, running: true };
        case 'failed':
            return { logs: [], at, error: state.error ?? tr("失败") };
        case 'approved':
            return { logs: [], at, value: 'ok' };
        default:
            return undefined;
    }
}
export function InstanceGraphView({ instance, selectedNodeId, onSelectNode, nodesCollapsed = false, }) {
    const nodes = useMemo(() => {
        return instance.definitionSnapshot.nodes.map((node) => {
            const state = instance.nodeStates[node.id];
            const lastRun = syntheticRun(state);
            return {
                ...node,
                draggable: false,
                selectable: true,
                selected: node.id === selectedNodeId,
                data: {
                    ...node.data,
                    ...(lastRun === undefined ? {} : { lastRun }),
                },
            };
        });
    }, [instance.definitionSnapshot.nodes, instance.nodeStates, selectedNodeId]);
    const edges = useMemo(() => instance.definitionSnapshot.edges.map((edge) => ({ ...edge, selectable: false })), [instance.definitionSnapshot.edges]);
    // Refit when switching instances / importing a new structure (node layout changes),
    // but not on node state updates or selection changes.
    const layoutKey = useMemo(() => `${instance.id}|${instance.definitionSnapshot.nodes
        .map((node) => `${node.id}:${node.position?.x ?? 0}:${node.position?.y ?? 0}`)
        .join(';')}`, [instance.id, instance.definitionSnapshot.nodes]);
    return (_jsx(NodeDisplayContext.Provider, { value: { collapsed: nodesCollapsed, editable: false }, children: _jsx("div", { className: "wf-canvas wf-instancegraph", children: _jsxs(ReactFlow, { nodes: nodes, edges: edges, nodeTypes: nodeTypes, nodesDraggable: false, nodesConnectable: false, elementsSelectable: true, deleteKeyCode: null, fitView: true, ariaLabelConfig: graphAriaLabelConfig(), proOptions: { hideAttribution: true }, onNodeClick: (_, node) => onSelectNode(node.id), onPaneClick: () => onSelectNode(null), children: [_jsx(FitViewOnChange, { nonce: layoutKey }), _jsx(Background, { variant: BackgroundVariant.Dots, gap: 18, size: 1 }), _jsx(GraphControls, { showInteractive: false }), _jsx(MiniMap, { nodeColor: (n) => {
                            const kinds = {
                                trigger: 'var(--wf-kind-trigger)',
                                schedule: 'var(--wf-kind-schedule)',
                                listen: 'var(--wf-kind-listen)',
                                agent: 'var(--wf-kind-agent)',
                                if: 'var(--wf-kind-if)',
                                switch: 'var(--wf-kind-switch)',
                                loop: 'var(--wf-kind-loop)',
                                while: 'var(--wf-kind-while)',
                                code: 'var(--wf-kind-code)',
                                output: 'var(--wf-kind-output)',
                                note: 'var(--wf-kind-note)',
                            };
                            return kinds[n.data?.kind ?? ''] ?? 'var(--wf-muted)';
                        } })] }) }) }));
}
