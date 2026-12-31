import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/** Shared pagination bar used by every menu list page. */
export const DEFAULT_PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 20, 50];
export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, }) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const current = Math.min(Math.max(1, page), totalPages);
    const pages = [];
    if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i += 1)
            pages.push(i);
    }
    else {
        pages.push(1);
        const start = Math.max(2, current - 1);
        const end = Math.min(totalPages - 1, current + 1);
        if (start > 2)
            pages.push(-1);
        for (let i = start; i <= end; i += 1)
            pages.push(i);
        if (end < totalPages - 1)
            pages.push(-2);
        pages.push(totalPages);
    }
    return (_jsxs("div", { className: "wf-pagination", children: [_jsxs("span", { className: "wf-pagination__info", children: [tr("共"), " ", total, " ", tr("条 · 第"), " ", current, " / ", totalPages, " ", tr("页")] }), _jsxs("div", { className: "wf-pagination__controls", children: [_jsx("select", { className: "wf-select wf-pagination__size", value: pageSize, onChange: (e) => onPageSizeChange(Number(e.target.value)), "aria-label": tr("每页条数"), children: PAGE_SIZE_OPTIONS.map((size) => (_jsxs("option", { value: size, children: [size, " ", tr("条/页")] }, size))) }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: current <= 1, onClick: () => onPageChange(current - 1), children: tr("上一页") }), pages.map((p, index) => p < 0 ? (_jsx("span", { className: "wf-pagination__gap", children: "\u2026" }, `gap-${index}`)) : (_jsx("button", { type: "button", className: p === current ? 'wf-btn wf-btn--xs wf-pagination__page is-active' : 'wf-btn wf-btn--xs wf-pagination__page', onClick: () => onPageChange(p), children: p }, p))), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: current >= totalPages, onClick: () => onPageChange(current + 1), children: tr("下一页") })] })] }));
}
