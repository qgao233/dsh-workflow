import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Workflow list page: saved workflows (rename / delete / copy) plus read-only
 * built-in templates. Desktop uses a 440px master list + preview workbench
 * that opens only after an item is selected; action buttons travel between the
 * selected item and the preview, with other item actions fading in/out.
 *
 * @module components/WorkflowListView
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, } from 'react';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { loadWorkflowFile } from './WorkflowLibrary.js';
import { formatTime } from './instanceUi.js';
import { IconDismiss } from './FluentIcons.js';
import { ResizableSplit } from './ResizableSplit.js';
import { ActionMoveLayer } from './ActionMoveLayer.js';
import { dialogConfirm, dialogPrompt } from './Dialog.js';
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js';
import { ListBatchBar } from './ListBatchBar.js';
import { useListSelection } from './listSelection.js';
function isMobileViewport() {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
}
export function WorkflowListView() {
    const openDesigner = useAppStore((s) => s.openDesigner);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [source, setSource] = useState('');
    const [busyId, setBusyId] = useState('');
    const [selectedId, setSelectedId] = useState('');
    const [sheetOpen, setSheetOpen] = useState(false);
    const [previewActionsVisible, setPreviewActionsVisible] = useState(false);
    const [pendingTargetId, setPendingTargetId] = useState('');
    const [instantRevealId, setInstantRevealId] = useState('');
    const [overlay, setOverlay] = useState(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
    const selection = useListSelection();
    const rowActionRefs = useRef(new Map());
    const previewActionsRef = useRef(null);
    const pendingOpenRef = useRef(null);
    const pendingCloseRef = useRef(null);
    const refresh = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/workflows', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            setRows(Array.isArray(data.workflows) ? data.workflows : []);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rows.filter((r) => {
            if (source !== '' && (r.source ?? 'user') !== source)
                return false;
            if (q === '')
                return true;
            const haystack = `${r.name} ${r.id} ${r.description ?? ''}`;
            return haystack.toLowerCase().includes(q);
        });
    }, [rows, search, source]);
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const paged = useMemo(() => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize), [filtered, currentPage, pageSize]);
    useEffect(() => {
        setPage(1);
    }, [search, source]);
    useEffect(() => {
        if (page > totalPages)
            setPage(totalPages);
    }, [page, totalPages]);
    useEffect(() => {
        if (selectedId === '' || filtered.some((row) => row.id === selectedId))
            return;
        pendingOpenRef.current = null;
        pendingCloseRef.current = null;
        setOverlay(null);
        setSelectedId('');
        setPreviewActionsVisible(false);
        setPendingTargetId('');
        setInstantRevealId('');
        setSheetOpen(false);
    }, [filtered, selectedId]);
    useLayoutEffect(() => {
        if (selectedId !== '') {
            const pending = pendingOpenRef.current;
            if (pending === null || pending.rowId !== selectedId) {
                if (pendingOpenRef.current === null)
                    setPreviewActionsVisible(true);
                return;
            }
            pendingOpenRef.current = null;
            const target = previewActionsRef.current?.getBoundingClientRect();
            if (target !== undefined && target.width > 0 && pending.from.width > 0) {
                setOverlay({ kind: 'open', from: pending.from, to: target, row: pending.row });
                setPreviewActionsVisible(false);
            }
            else {
                setPreviewActionsVisible(true);
            }
            return;
        }
        const pending = pendingCloseRef.current;
        if (pending === null)
            return;
        pendingCloseRef.current = null;
        const targetEl = rowActionRefs.current.get(pending.rowId);
        const target = targetEl?.getBoundingClientRect();
        if (target !== undefined && target.width > 0 && pending.from.width > 0) {
            setOverlay({ kind: 'close', from: pending.from, to: target, row: pending.row });
        }
        else {
            setPendingTargetId('');
        }
    }, [selectedId]);
    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.key === 'Escape' && selectedId !== '') {
                closePreview();
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
                return;
            if (selectedId === '')
                return;
            const target = event.target;
            if (target !== null) {
                if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
                    return;
                if (target.isContentEditable)
                    return;
            }
            if (filtered.length === 0)
                return;
            event.preventDefault();
            const current = Math.max(0, filtered.findIndex((row) => row.id === selectedId));
            const next = event.key === 'ArrowDown'
                ? Math.min(filtered.length - 1, current + 1)
                : Math.max(0, current - 1);
            if (filtered[next].id !== selectedId) {
                setPreviewActionsVisible(true);
                setSelectedId(filtered[next].id);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
        // closePreview / filtered / selectedId are stable enough per render for this listener
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filtered, selectedId]);
    const newWorkflow = () => {
        useCanvasStore.getState().newWorkflow();
        openDesigner(null);
    };
    const open = async (row) => {
        setBusyId(row.id);
        setError('');
        try {
            await loadWorkflowFile(row.id);
            openDesigner(row.id);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const copy = async (row) => {
        setBusyId(row.id);
        setError('');
        try {
            const res = await fetch(`/dsh-workflow/workflow?id=${encodeURIComponent(row.id)}`);
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || data.doc === undefined)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            const store = useCanvasStore.getState();
            store.importDocument({ ...data.doc, name: `${data.doc.name} 副本` }, null);
            openDesigner(null);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const rename = async (row) => {
        const next = await dialogPrompt('重命名工作流', row.name, {
            detail: '请输入新的工作流名称。',
            confirmText: '重命名',
        });
        if (next === null)
            return;
        const trimmed = next.trim();
        if (trimmed === '')
            return;
        setBusyId(row.id);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/workflow/rename', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ id: row.id, name: trimmed }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const remove = async (row) => {
        const ok = await dialogConfirm('删除工作流', {
            detail: `删除工作流「${row.name}」？该操作不可恢复。`,
            confirmText: '删除',
            danger: true,
        });
        if (!ok)
            return;
        setBusyId(row.id);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/workflow/delete', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ id: row.id }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            if (useCanvasStore.getState().workflowId === row.id)
                useCanvasStore.getState().setWorkflowId(null);
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const onImportFile = (file) => {
        if (!file)
            return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const doc = JSON.parse(String(reader.result));
                if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges))
                    throw new Error('文件缺少 nodes/edges');
                const store = useCanvasStore.getState();
                store.importDocument(doc, null);
                openDesigner(null);
            }
            catch (err) {
                setError('导入失败：' + (err instanceof Error ? err.message : String(err)));
            }
        };
        reader.readAsText(file);
    };
    const batchDelete = async () => {
        const targets = rows.filter((row) => selection.selected.has(row.id) && row.source !== 'template');
        if (targets.length === 0)
            return;
        const ok = await dialogConfirm('批量删除工作流', {
            detail: `确定删除选中的 ${targets.length} 个工作流吗？该操作不可恢复。`,
            confirmText: '删除',
            danger: true,
        });
        if (!ok)
            return;
        setError('');
        const failures = [];
        for (const row of targets) {
            try {
                const res = await fetch('/dsh-workflow/workflow/delete', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ id: row.id }),
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok)
                    throw new Error(data.error ?? `HTTP ${res.status}`);
                if (useCanvasStore.getState().workflowId === row.id)
                    useCanvasStore.getState().setWorkflowId(null);
                if (selectedId === row.id) {
                    setSelectedId('');
                    setOverlay(null);
                    setPreviewActionsVisible(false);
                    setPendingTargetId('');
                }
            }
            catch (err) {
                failures.push(`${row.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (failures.length > 0)
            setError(`部分删除失败：${failures.join('；')}`);
        selection.exit();
        await refresh();
    };
    const closeSheet = useCallback(() => {
        setSheetOpen(false);
        setSelectedId('');
        setPreviewActionsVisible(false);
        setPendingTargetId('');
    }, []);
    const closePreview = () => {
        if (selectedId === '')
            return;
        const row = filtered.find((item) => item.id === selectedId) ?? null;
        const from = previewActionsRef.current?.getBoundingClientRect();
        setInstantRevealId('');
        setSelectedId('');
        setPreviewActionsVisible(false);
        if (row !== null && from !== undefined && from.width > 0) {
            pendingCloseRef.current = { rowId: row.id, from, row };
            setPendingTargetId(row.id);
        }
        else {
            pendingCloseRef.current = null;
            setPendingTargetId('');
        }
    };
    const openPreview = (row) => {
        if (selectedId === row.id)
            return;
        // Switching between items while the preview is already open is instant.
        if (selectedId !== '') {
            pendingOpenRef.current = null;
            setOverlay(null);
            setPendingTargetId('');
            setPreviewActionsVisible(true);
            setSelectedId(row.id);
            return;
        }
        const sourceEl = rowActionRefs.current.get(row.id);
        const from = sourceEl?.getBoundingClientRect();
        pendingOpenRef.current = from !== undefined && from.width > 0 ? { rowId: row.id, from, row } : null;
        setPreviewActionsVisible(false);
        setSelectedId(row.id);
    };
    const selectRow = (row) => {
        if (isMobileViewport()) {
            setSelectedId(row.id);
            setSheetOpen(true);
            setPreviewActionsVisible(true);
            return;
        }
        openPreview(row);
    };
    const selectedRow = filtered.find((row) => row.id === selectedId) ?? null;
    const renderActions = (row, after) => {
        const isTemplate = row.source === 'template';
        const act = (fn) => (event) => {
            event.stopPropagation();
            void fn();
            after?.();
        };
        return (_jsxs(_Fragment, { children: [_jsx("button", { className: "wf-btn wf-btn--primary", onClick: act(() => open(row)), disabled: busyId === row.id, children: "\u8FDB\u5165\u753B\u5E03" }), !isTemplate && (_jsx("button", { className: "wf-btn", onClick: act(() => rename(row)), disabled: busyId === row.id, children: "\u91CD\u547D\u540D" })), _jsx("button", { className: "wf-btn", onClick: act(() => copy(row)), disabled: busyId === row.id, children: "\u590D\u5236" }), !isTemplate && (_jsx("button", { className: "wf-btn wf-btn--danger", onClick: act(() => remove(row)), disabled: busyId === row.id, children: "\u5220\u9664" }))] }));
    };
    const renderWorkbench = (row, mobile = false) => {
        if (row === null) {
            return (_jsxs("div", { className: "wf-workbench", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "WORKFLOW \u00B7 \u6D41\u7A0B\u5B9A\u4E49" }), _jsxs("div", { className: "wf-workbench__empty", children: [_jsx("p", { className: "wf-workbench__empty-title", children: "\u9009\u62E9\u4E00\u4E2A\u6D41\u7A0B\u5B9A\u4E49" }), _jsx("p", { children: "\u70B9\u51FB\u5DE6\u4FA7\u5217\u8868\u9879\u6253\u5F00\u9884\u89C8\uFF0C\u6309 \u2191 / \u2193 \u53EF\u5207\u6362\u9009\u4E2D\u9879\u3002" })] })] }));
        }
        const isTemplate = row.source === 'template';
        return (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: isTemplate ? 'TEMPLATE · 内置示例' : 'WORKFLOW · 流程定义' }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": "\u5173\u95ED\u9884\u89C8", title: "\u5173\u95ED\u9884\u89C8", children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsx("h2", { className: "wf-workbench__title", children: row.name }), _jsx("p", { className: "wf-workbench__desc", children: row.description !== undefined && row.description !== '' ? row.description : '暂无描述' }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u6765\u6E90" }), _jsx("dd", { children: isTemplate ? '内置示例' : '用户工作流' })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u8282\u70B9 / \u8FDE\u7EBF" }), _jsxs("dd", { children: [row.nodeCount, " / ", row.edgeCount === undefined ? '—' : row.edgeCount] })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u521B\u5EFA\u65F6\u95F4" }), _jsx("dd", { children: formatTime(row.createdAt) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u66F4\u65B0\u65F6\u95F4" }), _jsx("dd", { children: formatTime(row.updatedAt) })] }), _jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: "ID" }), _jsx("dd", { children: row.id })] })] }), _jsx("div", { className: mobile ? 'wf-actions' : 'wf-actions wf-workbench__actions', ref: mobile ? undefined : previewActionsRef, style: mobile
                        ? undefined
                        : {
                            opacity: previewActionsVisible ? 1 : 0,
                            pointerEvents: previewActionsVisible ? 'auto' : 'none',
                        }, children: renderActions(row, mobile ? closeSheet : undefined) })] }));
    };
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u5DE5\u4F5C\u6D41" }), _jsx("div", { className: "wf-apppage__sub", children: "\u7F16\u8F91\u6D41\u7A0B\u5B9A\u4E49\uFF1B\u5185\u7F6E\u793A\u4F8B\u53EA\u8BFB\uFF0C\u6253\u5F00\u540E\u53EF\u53E6\u5B58\u4E3A\u81EA\u5DF1\u7684\u5DE5\u4F5C\u6D41" })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void refresh(), disabled: loading, children: "\u5237\u65B0" }), !selection.selecting && (_jsx("button", { className: "wf-btn", onClick: selection.enter, disabled: filtered.length === 0, children: "\u9009\u62E9" })), _jsxs("label", { className: "wf-btn", children: ["\u5BFC\u5165", _jsx("input", { type: "file", accept: "application/json,.json", style: { display: 'none' }, onChange: (e) => {
                                            onImportFile(e.target.files?.[0]);
                                            e.target.value = '';
                                        } })] }), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: newWorkflow, children: "\u521B\u5EFA\u5DE5\u4F5C\u6D41" })] })] }), _jsx(ResizableSplit, { open: selectedId !== '', storageKey: "dsh-workflow:split:workflows", right: renderWorkbench(selectedRow), left: _jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-instfilters", children: [_jsx("input", { className: "wf-input", placeholder: "\u641C\u7D22\u5DE5\u4F5C\u6D41\u540D\u79F0 / ID / \u63CF\u8FF0", value: search, onChange: (e) => setSearch(e.target.value) }), _jsxs("select", { className: "wf-select", value: source, onChange: (e) => setSource(e.target.value), "aria-label": "\u6765\u6E90\u8FC7\u6EE4", children: [_jsx("option", { value: "", children: "\u5168\u90E8\u6765\u6E90" }), _jsx("option", { value: "user", children: "\u7528\u6237\u5DE5\u4F5C\u6D41" }), _jsx("option", { value: "template", children: "\u5185\u7F6E\u793A\u4F8B" })] })] }), selection.selecting && (_jsx(ListBatchBar, { totalOnPage: paged.length, selectedCount: selection.selected.size, allOnPageSelected: paged.length > 0 && paged.every((row) => selection.selected.has(row.id)), onToggleAll: () => {
                                const ids = paged.map((row) => row.id);
                                if (ids.length > 0 && ids.every((id) => selection.selected.has(id)))
                                    selection.remove(ids);
                                else
                                    selection.add(ids);
                            }, onExit: selection.exit, children: _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: !rows.some((row) => selection.selected.has(row.id) && row.source !== 'template'), onClick: () => void batchDelete(), children: "\u6279\u91CF\u5220\u9664" }) })), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-wflist wf-wftable", children: loading ? (_jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" })) : filtered.length === 0 ? (_jsxs("div", { className: "wf-appempty", children: [_jsx("div", { children: "\u8FD8\u6CA1\u6709\u5DE5\u4F5C\u6D41" }), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: newWorkflow, children: "\u521B\u5EFA\u5DE5\u4F5C\u6D41" })] })) : (paged.map((row) => (_jsxs("div", { className: [
                                    'wf-wftrow',
                                    selectedId === row.id ? 'wf-wftrow--selected' : '',
                                    selection.selecting ? 'wf-row--selecting' : '',
                                ]
                                    .filter(Boolean)
                                    .join(' '), role: "button", tabIndex: 0, onClick: () => {
                                    if (selection.selecting)
                                        selection.toggle(row.id);
                                    else
                                        selectRow(row);
                                }, onDoubleClick: () => {
                                    if (!selection.selecting && !isMobileViewport())
                                        void open(row);
                                }, onKeyDown: (e) => {
                                    if (e.key === 'Enter') {
                                        if (selection.selecting)
                                            selection.toggle(row.id);
                                        else
                                            selectRow(row);
                                    }
                                }, children: [_jsxs("div", { className: "wf-wftrow__top", children: [selection.selecting && (_jsx("input", { type: "checkbox", className: "wf-row-checkbox", checked: selection.selected.has(row.id), onClick: (e) => e.stopPropagation(), onChange: () => selection.toggle(row.id), "aria-label": `选择 ${row.name}` })), _jsx("span", { className: "wf-wftrow__name", title: `${row.name} · ${row.id}`, children: row.name }), _jsx("span", { className: row.source === 'template' ? 'wf-wftrow__source wf-wftrow__source--builtin' : 'wf-wftrow__source', children: row.source === 'template' ? '内置示例' : '用户' })] }), _jsxs("div", { className: "wf-wftrow__meta", children: [_jsxs("span", { children: [row.nodeCount, " \u8282\u70B9 \u00B7 ", row.edgeCount === undefined ? '—' : row.edgeCount, " \u8FDE\u7EBF"] }), _jsx("span", { children: row.updatedAt !== undefined ? `更新 ${formatTime(row.updatedAt)}` : '内置示例' })] }), row.description !== undefined && row.description !== '' && (_jsx("div", { className: "wf-wftrow__desc", title: row.description, children: row.description })), _jsx("div", { className: pendingTargetId === row.id
                                            ? 'wf-actions wf-row-actions wf-row-actions--pending'
                                            : instantRevealId === row.id
                                                ? 'wf-actions wf-row-actions wf-row-actions--instant'
                                                : 'wf-actions wf-row-actions', ref: (el) => {
                                            rowActionRefs.current.set(row.id, el);
                                        }, children: renderActions(row) })] }, row.id)))) }), _jsx(Pagination, { page: currentPage, pageSize: pageSize, total: filtered.length, onPageChange: setPage, onPageSizeChange: (size) => {
                                setPageSize(size);
                                setPage(1);
                            } })] }) }), _jsxs("div", { className: "wf-mobile-dock", role: "toolbar", "aria-label": "\u5DE5\u4F5C\u6D41\u64CD\u4F5C", children: [_jsxs("label", { className: "wf-mobile-dock__btn", children: ["\u5BFC\u5165", _jsx("input", { type: "file", accept: "application/json,.json", style: { display: 'none' }, onChange: (e) => {
                                    onImportFile(e.target.files?.[0]);
                                    e.target.value = '';
                                } })] }), _jsx("button", { className: "wf-mobile-dock__btn wf-mobile-dock__btn--primary", onClick: newWorkflow, children: "\u521B\u5EFA\u5DE5\u4F5C\u6D41" })] }), sheetOpen && selectedRow !== null && (_jsx("div", { className: "wf-sheet-backdrop", role: "presentation", onClick: (e) => {
                    if (e.target === e.currentTarget)
                        closeSheet();
                }, children: _jsxs("div", { className: "wf-sheet", role: "dialog", "aria-label": "\u5DE5\u4F5C\u6D41\u8BE6\u60C5", children: [_jsx("div", { className: "wf-sheet__handle" }), _jsx("div", { className: "wf-sheet__head", children: _jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost", onClick: closeSheet, "aria-label": "\u5173\u95ED", children: _jsx(IconDismiss, { size: 16 }) }) }), renderWorkbench(selectedRow, true)] }) })), overlay !== null && (_jsx(ActionMoveLayer, { from: overlay.from, to: overlay.to, onDone: () => {
                    if (overlay.kind === 'open') {
                        setPreviewActionsVisible(true);
                    }
                    else {
                        setPendingTargetId('');
                        setInstantRevealId(overlay.row.id);
                        requestAnimationFrame(() => {
                            requestAnimationFrame(() => setInstantRevealId(''));
                        });
                    }
                    setOverlay(null);
                }, children: _jsx("div", { className: "wf-actions", children: renderActions(overlay.row) }) }, `${overlay.kind}-${overlay.row.id}-${overlay.from.left}-${overlay.from.top}`))] }));
}
