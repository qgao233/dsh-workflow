import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
export function ListBatchBar({ totalOnPage, selectedCount, allOnPageSelected, onToggleAll, onExit, children, }) {
    return (_jsxs("div", { className: "wf-batch-bar", children: [_jsxs("label", { className: "wf-batch-bar__check", children: [_jsx("input", { type: "checkbox", checked: totalOnPage > 0 && allOnPageSelected, disabled: totalOnPage === 0, onChange: onToggleAll }), _jsx("span", { children: tr("全选本页") })] }), _jsxs("span", { className: "wf-batch-bar__count", children: [tr("已选"), " ", selectedCount, " ", tr("项")] }), _jsxs("div", { className: "wf-batch-bar__actions", children: [children, _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", onClick: onExit, children: tr("退出选择") })] })] }));
}
