import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Left-side node palette drawer. List node types grouped by category; drag an
 * item onto the canvas to place it there (or click to add at a random spot).
 * Saved workflows live in the separate 📂 工作流 drawer.
 *
 * @module components/NodePalette
 */
import { useCanvasStore } from '../store/canvas.js';
const GROUPS = [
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
];
export function NodePalette() {
    const addNodeAt = useCanvasStore((s) => s.addNodeAt);
    return (_jsxs("div", { className: "wf-palette", children: [_jsx("div", { className: "wf-palette__body", children: GROUPS.map((g) => (_jsxs("div", { className: "wf-palette__group", children: [_jsx("div", { className: "wf-palette__group-title", children: g.group }), g.items.map((it) => (_jsxs("div", { className: "wf-palette__item", draggable: true, onDragStart: (e) => {
                                e.dataTransfer.setData('application/reactflow', it.kind);
                                e.dataTransfer.effectAllowed = 'move';
                            }, onClick: () => addNodeAt(it.kind, it.label, { x: 160 + Math.random() * 240, y: 120 + Math.random() * 240 }), children: [_jsx("span", { className: "wf-palette__icon", style: { ['--kind']: it.color }, children: it.icon }), _jsx("span", { className: "wf-palette__label", children: it.label })] }, it.kind)))] }, g.group))) }), _jsx("div", { className: "wf-palette__hint", children: "\u62D6\u5230\u53F3\u4FA7\u753B\u5E03\uFF0C\u6216\u70B9\u51FB\u6DFB\u52A0" })] }));
}
