import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Right-hand Inspector — read-only summary of the selected node. Editing
 * happens inline inside the node card itself; schedule / listen nodes now
 * enter runtime only when an instance is run, so this panel has no
 * save/start actions.
 *
 * @module components/Inspector
 */
import { useCanvasStore } from '../store/canvas.js';
import { NODE_KIND_LABELS, nodeFieldSummaries } from '../nodes/nodeFields.js';
import { NodeGlyph } from './FluentIcons.js';
import { ReviewGateConfigPanel } from './ReviewGateConfigPanel.js';
export function Inspector() {
    const node = useCanvasStore((s) => s.nodes.find((n) => n.id === s.selectedId));
    const removeNode = useCanvasStore((s) => s.removeNode);
    const updateNodeData = useCanvasStore((s) => s.updateNodeData);
    if (!node) {
        return (_jsx("aside", { className: "wf-inspector wf-inspector--empty", children: _jsx("p", { children: tr("点击节点查看摘要。") }) }));
    }
    const d = node.data;
    const fields = nodeFieldSummaries(d);
    const stateText = d.lastRun
        ? d.lastRun.running
            ? tr("运行中")
            : d.lastRun.error
                ? tr("失败")
                : tr("运行成功")
        : tr("未运行");
    const stateClass = d.lastRun
        ? d.lastRun.running
            ? 'running'
            : d.lastRun.error
                ? 'failed'
                : 'succeeded'
        : 'idle';
    const runState = d.lastRun
        ? d.lastRun.running
            ? 'running'
            : d.lastRun.error
                ? 'error'
                : 'ok'
        : '';
    const outputValue = d.lastRun?.value === undefined
        ? undefined
        : typeof d.lastRun.value === 'string'
            ? d.lastRun.value
            : JSON.stringify(d.lastRun.value, null, 2);
    return (_jsxs("aside", { className: "wf-inspector wf-inspector--summary", children: [_jsxs("header", { className: "wf-inspector__head wf-node__header", children: [_jsx("span", { className: "wf-node__icon", children: _jsx(NodeGlyph, { kind: d.kind, size: 18 }) }), _jsx("span", { className: "wf-node__type", children: NODE_KIND_LABELS[d.kind] }), runState !== '' && _jsx("span", { className: `wf-node__state wf-node__state--${runState}`, "aria-hidden": "true" }), _jsx("div", { className: "wf-node__header-actions", children: _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => removeNode(node.id), children: tr("删除节点") }) })] }), _jsxs("section", { className: "wf-summary", children: [_jsx("div", { className: "wf-summary__eyebrow", children: tr("SUMMARY · 当前状态") }), _jsx("h3", { className: "wf-summary__title", children: d.label }), _jsx("div", { className: "wf-summary__state", children: _jsx("span", { className: `wf-status wf-status--${stateClass}`, children: stateText }) }), _jsx("dl", { className: "wf-summary__meta", children: fields.map((field, index) => (_jsxs("div", { className: "wf-summary__kv", children: [_jsx("dt", { children: field.label }), _jsx("dd", { children: field.value })] }, `${field.label}-${index}`))) })] }), (d.kind === 'chat' || d.kind === 'review') && (_jsxs("section", { className: "wf-summary", children: [_jsx("div", { className: "wf-summary__eyebrow", children: tr("CONFIG · 节点配置") }), _jsx(ReviewGateConfigPanel, { node: node, onChange: (patch) => updateNodeData(node.id, patch) })] })), d.lastRun && (_jsxs("section", { className: "wf-summary", children: [_jsx("div", { className: "wf-summary__eyebrow", children: tr("RUNTIME · 运行结果") }), d.kind !== 'output' && d.kind !== 'trigger' && d.lastRun.input !== undefined && d.lastRun.input !== '' && (_jsxs("div", { className: "wf-summary__block", children: [_jsx("div", { className: "wf-summary__block-label", children: "Input" }), _jsx("pre", { className: "wf-summary__pre", children: d.lastRun.input })] })), d.kind !== 'trigger' && d.kind !== 'schedule' && outputValue !== undefined && (_jsxs("div", { className: "wf-summary__block", children: [_jsx("div", { className: "wf-summary__block-label", children: "Output" }), _jsx("pre", { className: "wf-summary__pre", children: outputValue })] })), d.lastRun.logs && d.lastRun.logs.length > 0 && (_jsxs("div", { className: "wf-summary__block", children: [_jsx("div", { className: "wf-summary__block-label", children: "Logs" }), _jsx("pre", { className: "wf-summary__pre", children: d.lastRun.logs.join('\n') })] })), d.lastRun.error && (_jsxs("div", { className: "wf-summary__block", children: [_jsx("div", { className: "wf-summary__block-label", children: "Error" }), _jsx("pre", { className: "wf-summary__pre wf-summary__pre--error", children: d.lastRun.error })] }))] }))] }));
}
