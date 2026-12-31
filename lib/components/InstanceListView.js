import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Instance list page: searchable / filterable list of workflow instances.
 * Desktop uses a 440px master list + preview workbench that opens only after
 * an item is selected; action buttons travel between item and preview, with
 * other item actions fading in/out. Mobile uses cards + bottom sheet + dock.
 *
 * @module components/InstanceListView
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, } from 'react';
import { useAppStore } from '../store/app.js';
import { LaunchInstanceDialog } from './LaunchInstanceDialog.js';
import { INSTANCE_STATUS_LABEL, INSTANCE_TRIGGER_LABEL, formatTime, instanceHttpError, runtimeBadgeLabel, runtimeBadgeTitle, } from './instanceUi.js';
import { IconDismiss } from './FluentIcons.js';
import { ResizableSplit } from './ResizableSplit.js';
import { ActionMoveLayer } from './ActionMoveLayer.js';
import { dialogConfirm } from './Dialog.js';
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js';
import { ListBatchBar } from './ListBatchBar.js';
import { useListSelection } from './listSelection.js';
const FETCH_LIMIT = 100;
function isMobileViewport() {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
}
function CreateInstanceIcon() {
    return (_jsxs("svg", { className: "wf-btn__icon", viewBox: "0 0 24 24", width: "14", height: "14", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("rect", { x: "4", y: "4", width: "16", height: "16", rx: "3" }), _jsx("path", { d: "M12 8v8M8 12h8" })] }));
}
export function InstanceListView() {
    const openInstance = useAppStore((s) => s.openInstance);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
    const [batchBusy, setBatchBusy] = useState(false);
    const selection = useListSelection();
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [trigger, setTrigger] = useState('');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [busyId, setBusyId] = useState('');
    const [rowBusyAction, setRowBusyAction] = useState('');
    const [showLaunch, setShowLaunch] = useState(false);
    const [selectedId, setSelectedId] = useState('');
    const [sheetOpen, setSheetOpen] = useState(false);
    const [previewActionsVisible, setPreviewActionsVisible] = useState(false);
    const [pendingTargetId, setPendingTargetId] = useState('');
    const [instantRevealId, setInstantRevealId] = useState('');
    const [overlay, setOverlay] = useState(null);
    const rowActionRefs = useRef(new Map());
    const previewActionsRef = useRef(null);
    const pendingOpenRef = useRef(null);
    const pendingCloseRef = useRef(null);
    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const all = [];
            let cursor;
            let guard = 0;
            do {
                const res = await fetch('/dsh-workflow/instances/list', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        limit: FETCH_LIMIT,
                        ...(search.trim() === '' ? {} : { search: search.trim() }),
                        ...(status === '' ? {} : { status }),
                        ...(trigger === '' ? {} : { trigger }),
                        ...(fromDate === '' ? {} : { from: `${fromDate}T00:00:00` }),
                        ...(toDate === '' ? {} : { to: `${toDate}T23:59:59` }),
                        ...(cursor === undefined ? {} : { cursor }),
                    }),
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok)
                    throw new Error(instanceHttpError(res.status, data.error));
                const list = Array.isArray(data.instances) ? data.instances : [];
                all.push(...list);
                cursor = list.length === 0 ? undefined : data.nextCursor;
                guard += 1;
                if (guard >= 50)
                    cursor = undefined;
            } while (cursor !== undefined && cursor !== '');
            setRows(all);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
        }
    }, [search, status, trigger, fromDate, toDate]);
    useEffect(() => {
        void load();
    }, [load]);
    useEffect(() => {
        setPage(1);
    }, [search, status, trigger, fromDate, toDate]);
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const pagedRows = useMemo(() => rows.slice((currentPage - 1) * pageSize, currentPage * pageSize), [rows, currentPage, pageSize]);
    useEffect(() => {
        if (page > totalPages)
            setPage(totalPages);
    }, [page, totalPages]);
    useEffect(() => {
        if (selectedId === '' || rows.some((row) => row.id === selectedId))
            return;
        pendingOpenRef.current = null;
        pendingCloseRef.current = null;
        setOverlay(null);
        setSelectedId('');
        setPreviewActionsVisible(false);
        setPendingTargetId('');
        setInstantRevealId('');
        setSheetOpen(false);
    }, [rows, selectedId]);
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
    const closeSheet = useCallback(() => {
        setSheetOpen(false);
        setSelectedId('');
        setPreviewActionsVisible(false);
        setPendingTargetId('');
    }, []);
    function closePreview() {
        if (selectedId === '')
            return;
        const row = rows.find((item) => item.id === selectedId) ?? null;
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
    }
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
            if (rows.length === 0)
                return;
            event.preventDefault();
            const current = Math.max(0, rows.findIndex((row) => row.id === selectedId));
            const next = event.key === 'ArrowDown'
                ? Math.min(rows.length - 1, current + 1)
                : Math.max(0, current - 1);
            if (rows[next].id !== selectedId) {
                setPreviewActionsVisible(true);
                setSelectedId(rows[next].id);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows, selectedId]);
    const runRowAction = async (id, action) => {
        const row = rows.find((item) => item.id === id);
        const longRunning = row?.status === 'running';
        if (action !== 'run') {
            const confirmText = action === 'delete'
                ? `确定删除实例「${row?.name ?? id}」吗？删除后不可恢复（不影响流程定义）。`
                : row?.status === 'running'
                    ? `确定停止实例「${row?.name ?? id}」吗？将停止其定时/监听运行时并从运行时移除。`
                    : '确定取消这个实例吗？';
            const ok = await dialogConfirm(longRunning ? '停止实例' : action === 'delete' ? '删除实例' : '取消实例', {
                detail: confirmText,
                confirmText: action === 'delete' ? '删除' : longRunning ? '停止' : '取消',
                danger: true,
            });
            if (!ok)
                return;
        }
        setBusyId(id);
        setRowBusyAction(action);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/instances/action', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    instanceId: id,
                    action,
                    ...(action === 'run' && row?.revision !== undefined ? { expectedRevision: row.revision } : {}),
                    ...(action === 'cancel' ? { payload: { reason: '用户从列表取消' } } : {}),
                }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(instanceHttpError(res.status, data.error));
            if (action === 'delete') {
                closeSheet();
                closePreview();
            }
            await load();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
            setRowBusyAction('');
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
    const selectedRow = rows.find((row) => row.id === selectedId) ?? null;
    const batchRun = async () => {
        const targets = rows.filter((row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting');
        if (targets.length === 0)
            return;
        setBatchBusy(true);
        setError('');
        const failures = [];
        for (const row of targets) {
            try {
                const res = await fetch('/dsh-workflow/instances/action', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ instanceId: row.id, action: 'run', expectedRevision: row.revision }),
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok)
                    throw new Error(instanceHttpError(res.status, data.error));
            }
            catch (err) {
                failures.push(`${row.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (failures.length > 0)
            setError(`部分运行失败：${failures.join('；')}`);
        selection.exit();
        setBatchBusy(false);
        await load();
    };
    const batchCancel = async () => {
        const targets = rows.filter((row) => selection.selected.has(row.id) && (row.status === 'running' || row.status === 'waiting'));
        if (targets.length === 0)
            return;
        const ok = await dialogConfirm('批量停止实例', {
            detail: `确定停止选中的 ${targets.length} 个实例吗？将停止其定时/监听运行时并从运行时移除。`,
            confirmText: '停止',
            danger: true,
        });
        if (!ok)
            return;
        setBatchBusy(true);
        setError('');
        const failures = [];
        for (const row of targets) {
            try {
                const res = await fetch('/dsh-workflow/instances/action', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ instanceId: row.id, action: 'cancel', payload: { reason: '批量停止' } }),
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok)
                    throw new Error(instanceHttpError(res.status, data.error));
            }
            catch (err) {
                failures.push(`${row.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (failures.length > 0)
            setError(`部分停止失败：${failures.join('；')}`);
        selection.exit();
        setBatchBusy(false);
        await load();
    };
    const batchDelete = async () => {
        const targets = rows.filter((row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting');
        if (targets.length === 0)
            return;
        const ok = await dialogConfirm('批量删除实例', {
            detail: `确定删除选中的 ${targets.length} 个实例吗？删除后不可恢复（不影响流程定义）。`,
            confirmText: '删除',
            danger: true,
        });
        if (!ok)
            return;
        setBatchBusy(true);
        setError('');
        const failures = [];
        for (const row of targets) {
            try {
                const res = await fetch('/dsh-workflow/instances/action', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ instanceId: row.id, action: 'delete' }),
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok)
                    throw new Error(instanceHttpError(res.status, data.error));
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
        setBatchBusy(false);
        await load();
    };
    const renderActions = (row, after) => {
        const active = row.status === 'running' || row.status === 'waiting';
        const runnable = row.status !== 'running' && row.status !== 'waiting';
        const act = (fn) => (event) => {
            event.stopPropagation();
            void fn();
            after?.();
        };
        return (_jsxs(_Fragment, { children: [_jsx("button", { className: "wf-btn wf-btn--primary", onClick: act(() => {
                        openInstance(row.id);
                    }), children: "\u8FDB\u5165\u753B\u5E03" }), _jsx("button", { className: "wf-btn wf-btn--run", disabled: busyId === row.id || !runnable, title: row.status === 'running'
                        ? '实例正在运行'
                        : row.status === 'waiting'
                            ? '实例正在等待人工处理，暂不能直接运行'
                            : row.status === 'idle'
                                ? '开始运行该实例'
                                : '重新运行该实例（保留已输入的数据）', onClick: act(() => runRowAction(row.id, 'run')), children: busyId === row.id && rowBusyAction === 'run' ? '运行中…' : '运行' }), active ? (_jsx("button", { className: "wf-btn wf-btn--danger", disabled: busyId === row.id, title: row.status === 'running' ? '停止该实例（停止定时/监听运行时）' : '取消等待人工处理的实例', onClick: act(() => runRowAction(row.id, 'cancel')), children: busyId === row.id && rowBusyAction === 'cancel'
                        ? row.status === 'running'
                            ? '停止中…'
                            : '取消中…'
                        : row.status === 'running'
                            ? '停止'
                            : '取消' })) : (_jsx("button", { className: "wf-btn wf-btn--danger", disabled: busyId === row.id, title: "\u6C38\u4E45\u5220\u9664\u8BE5\u5B9E\u4F8B\uFF08\u4E0D\u5F71\u54CD\u6D41\u7A0B\u5B9A\u4E49\uFF09", onClick: act(() => runRowAction(row.id, 'delete')), children: busyId === row.id && rowBusyAction === 'delete' ? '删除中…' : '删除' }))] }));
    };
    const renderWorkbench = (row, mobile = false) => {
        if (row === null) {
            return (_jsxs("div", { className: "wf-workbench", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "INSTANCE \u00B7 \u5B9E\u4F8B" }), _jsxs("div", { className: "wf-workbench__empty", children: [_jsx("p", { className: "wf-workbench__empty-title", children: "\u9009\u62E9\u4E00\u4E2A\u5B9E\u4F8B" }), _jsx("p", { children: "\u70B9\u51FB\u5DE6\u4FA7\u5217\u8868\u9879\u6253\u5F00\u9884\u89C8\uFF0C\u6309 \u2191 / \u2193 \u53EF\u5207\u6362\u9009\u4E2D\u9879\u3002" })] })] }));
        }
        return (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "INSTANCE \u00B7 \u5B9E\u4F8B" }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": "\u5173\u95ED\u9884\u89C8", title: "\u5173\u95ED\u9884\u89C8", children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsxs("div", { className: "wf-workbench__title-row", children: [_jsx("h2", { className: "wf-workbench__title", children: row.name }), runtimeBadgeLabel(row.runtimeKinds) !== '' && (_jsx("span", { className: "wf-runtime-badge", title: runtimeBadgeTitle(), children: runtimeBadgeLabel(row.runtimeKinds) }))] }), _jsx("p", { className: "wf-workbench__desc", children: row.currentNodeLabels.length > 0
                        ? `当前节点：${row.currentNodeLabels.join('、')}`
                        : '实例已就绪或已结束，无正在执行的节点。' }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u6D41\u7A0B\u5B9A\u4E49" }), _jsx("dd", { children: row.workflowName })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u72B6\u6001" }), _jsx("dd", { children: _jsx("span", { className: `wf-status wf-status--${row.status}`, children: INSTANCE_STATUS_LABEL[row.status] }) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u6765\u6E90" }), _jsxs("dd", { children: [INSTANCE_TRIGGER_LABEL[row.trigger], row.sourceRef?.scheduleId ? ` · ${row.sourceRef.scheduleId}` : '', row.sourceRef?.listenerNodeId ? ` · ${row.sourceRef.listenerNodeId}` : ''] })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u521B\u5EFA\u65F6\u95F4" }), _jsx("dd", { children: formatTime(row.createdAt) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u66F4\u65B0\u65F6\u95F4" }), _jsx("dd", { children: formatTime(row.updatedAt) })] }), _jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: "ID" }), _jsx("dd", { children: row.id })] })] }), _jsx("div", { className: mobile ? 'wf-actions' : 'wf-actions wf-workbench__actions', ref: mobile ? undefined : previewActionsRef, style: mobile
                        ? undefined
                        : {
                            opacity: previewActionsVisible ? 1 : 0,
                            pointerEvents: previewActionsVisible ? 'auto' : 'none',
                        }, children: renderActions(row, mobile ? closeSheet : undefined) })] }));
    };
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u5B9E\u4F8B" }), _jsx("div", { className: "wf-apppage__sub", children: "\u540C\u4E00\u6D41\u7A0B\u5B9A\u4E49\u53EF\u521B\u5EFA\u591A\u6761\u5B9E\u4F8B\uFF1B\u521B\u5EFA\u540E\u9700\u5728\u5B9E\u4F8B\u753B\u5E03\u4E2D\u624B\u52A8\u70B9\u51FB\u300C\u8FD0\u884C\u300D\u624D\u5F00\u59CB\u6267\u884C" })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void load(), disabled: loading, title: "\u5237\u65B0", children: "\u5237\u65B0" }), !selection.selecting && (_jsx("button", { className: "wf-btn", onClick: selection.enter, disabled: rows.length === 0, children: "\u9009\u62E9" })), _jsxs("button", { className: "wf-btn wf-btn--primary", onClick: () => setShowLaunch(true), children: [_jsx(CreateInstanceIcon, {}), "\u521B\u5EFA\u5B9E\u4F8B"] })] })] }), _jsx(ResizableSplit, { open: selectedId !== '', storageKey: "dsh-workflow:split:instances", right: renderWorkbench(selectedRow), left: _jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-instfilters", children: [_jsx("input", { className: "wf-input", placeholder: "\u641C\u7D22\u5B9E\u4F8B\u540D\u79F0 / \u6D41\u7A0B\u5B9A\u4E49 / \u5F53\u524D\u8282\u70B9", value: search, onChange: (e) => setSearch(e.target.value) }), _jsxs("select", { className: "wf-select", value: status, onChange: (e) => setStatus(e.target.value), "aria-label": "\u72B6\u6001\u8FC7\u6EE4", children: [_jsx("option", { value: "", children: "\u5168\u90E8\u72B6\u6001" }), _jsx("option", { value: "idle", children: "\u672A\u8FD0\u884C" }), _jsx("option", { value: "running", children: "\u8FD0\u884C\u4E2D" }), _jsx("option", { value: "waiting", children: "\u7B49\u5F85\u4E2D" }), _jsx("option", { value: "succeeded", children: "\u8FD0\u884C\u6210\u529F" }), _jsx("option", { value: "failed", children: "\u5931\u8D25" }), _jsx("option", { value: "cancelled", children: "\u5DF2\u53D6\u6D88" })] }), _jsxs("select", { className: "wf-select", value: trigger, onChange: (e) => setTrigger(e.target.value), "aria-label": "\u89E6\u53D1\u6765\u6E90\u8FC7\u6EE4", children: [_jsx("option", { value: "", children: "\u5168\u90E8\u6765\u6E90" }), _jsx("option", { value: "manual", children: "\u624B\u52A8" }), _jsx("option", { value: "schedule", children: "\u5B9A\u65F6" }), _jsx("option", { value: "listen", children: "\u76D1\u542C" }), _jsx("option", { value: "webhook", children: "Webhook" })] }), _jsxs("div", { className: "wf-date-range", children: [_jsx("input", { type: "date", className: "wf-input wf-input--date", value: fromDate, onChange: (e) => setFromDate(e.target.value), "aria-label": "\u5F00\u59CB\u65E5\u671F" }), _jsx("span", { className: "wf-muted", children: "\u81F3" }), _jsx("input", { type: "date", className: "wf-input wf-input--date", value: toDate, onChange: (e) => setToDate(e.target.value), "aria-label": "\u7ED3\u675F\u65E5\u671F" })] })] }), selection.selecting && (_jsxs(ListBatchBar, { totalOnPage: pagedRows.length, selectedCount: selection.selected.size, allOnPageSelected: pagedRows.length > 0 && pagedRows.every((row) => selection.selected.has(row.id)), onToggleAll: () => {
                                const ids = pagedRows.map((row) => row.id);
                                if (ids.length > 0 && ids.every((id) => selection.selected.has(id)))
                                    selection.remove(ids);
                                else
                                    selection.add(ids);
                            }, onExit: selection.exit, children: [_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: batchBusy || !rows.some((row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting'), onClick: () => void batchRun(), children: "\u6279\u91CF\u8FD0\u884C" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: batchBusy || !rows.some((row) => selection.selected.has(row.id) && (row.status === 'running' || row.status === 'waiting')), onClick: () => void batchCancel(), children: "\u6279\u91CF\u505C\u6B62" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: batchBusy || !rows.some((row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting'), onClick: () => void batchDelete(), children: "\u6279\u91CF\u5220\u9664" })] })), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-instlist", children: loading ? (_jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" })) : rows.length === 0 ? (_jsxs("div", { className: "wf-appempty", children: [_jsx("div", { children: "\u8FD8\u6CA1\u6709\u5B9E\u4F8B" }), _jsx("div", { className: "wf-appempty__hint", children: "\u70B9\u51FB\u300C\u521B\u5EFA\u5B9E\u4F8B\u300D\u6216\u5728\u5DE5\u4F5C\u6D41\u8BBE\u8BA1\u5668\u4E2D\u521B\u5EFA\u7B2C\u4E00\u6761\u5B9E\u4F8B" }), _jsxs("button", { className: "wf-btn wf-btn--primary", onClick: () => setShowLaunch(true), children: [_jsx(CreateInstanceIcon, {}), "\u521B\u5EFA\u5B9E\u4F8B"] })] })) : (_jsx(_Fragment, { children: pagedRows.map((row) => (_jsxs("div", { className: [
                                        'wf-instrow',
                                        selectedId === row.id ? 'wf-instrow--selected' : '',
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
                                            openInstance(row.id);
                                    }, onKeyDown: (e) => {
                                        if (e.key === 'Enter') {
                                            if (selection.selecting)
                                                selection.toggle(row.id);
                                            else
                                                selectRow(row);
                                        }
                                    }, children: [_jsxs("div", { className: "wf-instrow__top", children: [selection.selecting && (_jsx("input", { type: "checkbox", className: "wf-row-checkbox", checked: selection.selected.has(row.id), onClick: (e) => e.stopPropagation(), onChange: () => selection.toggle(row.id), "aria-label": `选择 ${row.name}` })), _jsxs("span", { className: "wf-instrow__title-group", children: [_jsx("span", { className: "wf-instrow__title", title: `${row.name} · ${row.id}`, children: row.name }), runtimeBadgeLabel(row.runtimeKinds) !== '' && (_jsx("span", { className: "wf-runtime-badge", title: runtimeBadgeTitle(), children: runtimeBadgeLabel(row.runtimeKinds) }))] }), _jsx("span", { className: `wf-status wf-status--${row.status}`, children: INSTANCE_STATUS_LABEL[row.status] })] }), _jsxs("div", { className: "wf-instrow__meta", children: [_jsx("span", { children: row.workflowName }), _jsx("span", { children: INSTANCE_TRIGGER_LABEL[row.trigger] }), _jsx("span", { children: formatTime(row.createdAt) })] }), row.currentNodeLabels.length > 0 && (_jsxs("div", { className: "wf-instrow__desc", title: row.currentNodeLabels.join('、'), children: ["\u5F53\u524D\u8282\u70B9\uFF1A", row.currentNodeLabels.join('、')] })), _jsx("div", { className: pendingTargetId === row.id
                                                ? 'wf-actions wf-row-actions wf-row-actions--pending'
                                                : instantRevealId === row.id
                                                    ? 'wf-actions wf-row-actions wf-row-actions--instant'
                                                    : 'wf-actions wf-row-actions', ref: (el) => {
                                                rowActionRefs.current.set(row.id, el);
                                            }, children: renderActions(row) })] }, row.id))) })) }), _jsx(Pagination, { page: currentPage, pageSize: pageSize, total: rows.length, onPageChange: setPage, onPageSizeChange: (size) => {
                                setPageSize(size);
                                setPage(1);
                            } })] }) }), _jsx("div", { className: "wf-mobile-dock", role: "toolbar", "aria-label": "\u5B9E\u4F8B\u64CD\u4F5C", children: _jsxs("button", { className: "wf-mobile-dock__btn wf-mobile-dock__btn--primary", onClick: () => setShowLaunch(true), children: [_jsx(CreateInstanceIcon, {}), "\u521B\u5EFA\u5B9E\u4F8B"] }) }), sheetOpen && selectedRow !== null && (_jsx("div", { className: "wf-sheet-backdrop", role: "presentation", onClick: (e) => {
                    if (e.target === e.currentTarget)
                        closeSheet();
                }, children: _jsxs("div", { className: "wf-sheet", role: "dialog", "aria-label": "\u5B9E\u4F8B\u8BE6\u60C5", children: [_jsx("div", { className: "wf-sheet__handle" }), _jsx("div", { className: "wf-sheet__head", children: _jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost", onClick: closeSheet, "aria-label": "\u5173\u95ED", children: _jsx(IconDismiss, { size: 16 }) }) }), renderWorkbench(selectedRow, true)] }) })), showLaunch && _jsx(LaunchInstanceDialog, { onClose: () => setShowLaunch(false) }), overlay !== null && (_jsx(ActionMoveLayer, { from: overlay.from, to: overlay.to, onDone: () => {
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
