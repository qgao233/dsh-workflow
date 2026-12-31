import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
function Svg({ size = 20, children, ...rest }) {
    return (_jsx("svg", { viewBox: "0 0 20 20", width: size, height: size, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", ...rest, children: children }));
}
export function IconWorkflows(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("rect", { x: "2.5", y: "2.5", width: "6", height: "6", rx: "1.5" }), _jsx("rect", { x: "11.5", y: "2.5", width: "6", height: "6", rx: "1.5" }), _jsx("rect", { x: "2.5", y: "11.5", width: "6", height: "6", rx: "1.5" }), _jsx("rect", { x: "11.5", y: "11.5", width: "6", height: "6", rx: "1.5" })] }));
}
export function IconInstances(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("circle", { cx: "10", cy: "10", r: "7" }), _jsx("path", { d: "M8.3 7.2l4.2 2.8-4.2 2.8z", fill: "currentColor", stroke: "none" })] }));
}
export function IconAutomation(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("circle", { cx: "10", cy: "10.5", r: "6.5" }), _jsx("path", { d: "M10 6.8v3.9l2.5 1.5" }), _jsx("path", { d: "M7.2 2.8h5.6" })] }));
}
export function IconRuns(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("path", { d: "M3.2 4.6h13.6M3.2 9.6h7.2M3.2 14.6h5.2" }), _jsx("circle", { cx: "13.8", cy: "13.4", r: "3.4" }), _jsx("path", { d: "M13.8 11.8v1.8l1.2.8" })] }));
}
export function IconSettings(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("circle", { cx: "10", cy: "10", r: "2.4" }), _jsx("path", { d: "M10 2.8v2M10 15.2v2M2.8 10h2M15.2 10h2M4.9 4.9l1.4 1.4M13.7 13.7l1.4 1.4M15.1 4.9l-1.4 1.4M6.3 13.7l-1.4 1.4" })] }));
}
export function IconHelp(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("circle", { cx: "10", cy: "10", r: "7" }), _jsx("path", { d: "M7.9 7.7a2.2 2.2 0 1 1 3.1 2c-.7.4-1 .8-1 1.6" }), _jsx("circle", { cx: "10", cy: "14", r: "0.8", fill: "currentColor", stroke: "none" })] }));
}
export function IconChevronLeft(props) {
    return (_jsx(Svg, { ...props, children: _jsx("path", { d: "M12.2 4.8L7 10l5.2 5.2" }) }));
}
export function IconChevronRight(props) {
    return (_jsx(Svg, { ...props, children: _jsx("path", { d: "M7.8 4.8L13 10l-5.2 5.2" }) }));
}
export function IconChevronDown(props) {
    return (_jsx(Svg, { ...props, children: _jsx("path", { d: "M4.8 7.5L10 12.7l5.2-5.2" }) }));
}
export function IconAdd(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("rect", { x: "3", y: "3", width: "14", height: "14", rx: "3.2" }), _jsx("path", { d: "M10 6.8v6.4M6.8 10h6.4" })] }));
}
export function IconFolderOpen(props) {
    return (_jsxs(Svg, { ...props, children: [_jsx("path", { d: "M2.8 6.4a1.6 1.6 0 0 1 1.6-1.6h3.2l1.5 1.8h6.5a1.6 1.6 0 0 1 1.6 1.6v.6" }), _jsx("path", { d: "M3.1 8.8h14.1l-1.4 6.1a1.6 1.6 0 0 1-1.5 1.2H4.5a1.6 1.6 0 0 1-1.6-1.5z" })] }));
}
export function IconDismiss(props) {
    return (_jsx(Svg, { ...props, children: _jsx("path", { d: "M5 5l10 10M15 5L5 15" }) }));
}
/** Rounded glyph per workflow node kind (used by canvas cards + palette). */
export function NodeGlyph({ kind, ...rest }) {
    switch (kind) {
        case 'trigger':
            return (_jsxs(Svg, { ...rest, children: [_jsx("circle", { cx: "10", cy: "10", r: "7" }), _jsx("path", { d: "M8.3 7.2l4.2 2.8-4.2 2.8z", fill: "currentColor", stroke: "none" })] }));
        case 'schedule':
            return (_jsxs(Svg, { ...rest, children: [_jsx("circle", { cx: "10", cy: "10.5", r: "6.4" }), _jsx("path", { d: "M10 6.8v3.9l2.4 1.4M7.2 3h5.6" })] }));
        case 'listen':
            return (_jsxs(Svg, { ...rest, children: [_jsx("circle", { cx: "10", cy: "10", r: "1.7", fill: "currentColor", stroke: "none" }), _jsx("path", { d: "M6.7 6.7a4.7 4.7 0 0 0 0 6.6M13.3 6.7a4.7 4.7 0 0 1 0 6.6M4.4 4.4a8 8 0 0 0 0 11.2M15.6 4.4a8 8 0 0 1 0 11.2" })] }));
        case 'agent':
            return (_jsxs(Svg, { ...rest, children: [_jsx("path", { d: "M10 3.2l1.5 3.8 3.8 1.5-3.8 1.5L10 13.8l-1.5-3.8L4.7 8.5l3.8-1.5z" }), _jsx("path", { d: "M15.2 13.2l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z" })] }));
        case 'code':
            return (_jsx(Svg, { ...rest, children: _jsx("path", { d: "M7 5.8L3.2 10 7 14.2M13 5.8L16.8 10 13 14.2M11.2 4.6l-2.4 10.8" }) }));
        case 'output':
            return (_jsxs(Svg, { ...rest, children: [_jsx("circle", { cx: "10", cy: "10", r: "7" }), _jsx("path", { d: "M6.6 10.2l2.3 2.3 4.5-4.8" })] }));
        case 'if':
            return (_jsx(Svg, { ...rest, children: _jsx("path", { d: "M10 3.2l5.8 6.8L10 16.8 4.2 10z" }) }));
        case 'switch':
            return (_jsx(Svg, { ...rest, children: _jsx("path", { d: "M3 10h4.2l2.4-4.2h7.4M7.2 10l2.4 4.2h7.4M14.6 3.4l2.4 2.4-2.4 2.4M14.6 11.8l2.4 2.4-2.4 2.4" }) }));
        case 'loop':
            return (_jsxs(Svg, { ...rest, children: [_jsx("path", { d: "M4.6 9.2A5.6 5.6 0 0 1 15 7.2M15.4 10.8A5.6 5.6 0 0 1 5 12.8" }), _jsx("path", { d: "M15.4 4.4v3.2h-3.2M4.6 15.6v-3.2h3.2" })] }));
        case 'while':
            return (_jsxs(Svg, { ...rest, children: [_jsx("path", { d: "M15.4 5.6V9h-3.4M4.6 14.4V11h3.4" }), _jsx("path", { d: "M5.2 8.6A5.4 5.4 0 0 1 15 7M14.8 11.4A5.4 5.4 0 0 1 5 13" })] }));
        case 'note':
            return (_jsxs(Svg, { ...rest, children: [_jsx("path", { d: "M4.2 4.2h8.4l3.2 3.2v8.4H4.2z" }), _jsx("path", { d: "M12.4 4.2V7.6h3.4M7 10h6M7 12.8h4.2" })] }));
    }
}
