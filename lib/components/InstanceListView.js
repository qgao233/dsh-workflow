import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Instance list page: searchable / filterable list of workflow instances.
 * Each row opens the read-only instance detail page; active instances can be
 * cancelled; the primary action launches a new instance from a workflow.
 *
 * @module components/InstanceListView
 */
import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '../store/app.js';
import { LaunchInstanceDialog } from './LaunchInstanceDialog.js';
import { INSTANCE_STATUS_LABEL, INSTANCE_TRIGGER_LABEL, formatTime, instanceHttpError } from './instanceUi.js';
const PAGE_SIZE = 50;
function CreateInstanceIcon() {
    return (_jsxs("svg", { className: "wf-btn__icon", viewBox: "0 0 24 24", width: "14", height: "14", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("rect", { x: "4", y: "4", width: "16", height: "16", rx: "3" }), _jsx("path", { d: "M12 8v8M8 12h8" })] }));
}
export function InstanceListView() {
    const openInstance = useAppStore((s) => s.openInstance);
    const [rows, setRows] = useState([]);
    const [nextCursor, setNextCursor] = useState(undefined);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [trigger, setTrigger] = useState('');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [busyId, setBusyId] = useState('');
    const [rowBusyAction, setRowBusyAction] = useState('');
    const [showLaunch, setShowLaunch] = useState(false);
    const load = useCallback(async (cursor) => {
        if (cursor === undefined) {
            setLoading(true);
            setError('');
        }
        else {
            setLoadingMore(true);
        }
        try {
            const res = await fetch('/dsh-workflow/instances/list', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    limit: PAGE_SIZE,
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
            setRows((prev) => (cursor === undefined ? list : [...prev, ...list]));
            setNextCursor(data.nextCursor);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
            setLoadingMore(false);
        }
    }, [search, status, trigger, fromDate, toDate]);
    useEffect(() => {
        void load();
    }, [load]);
    const runRowAction = async (id, action) => {
        const row = rows.find((item) => item.id === id);
        if (action !== 'run') {
            const confirmText = action === 'delete'
                ? `确定删除实例「${row?.name ?? id}」吗？删除后不可恢复（不影响流程定义）。`
                : '确定取消这个实例吗？';
            if (!window.confirm(confirmText))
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
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u5B9E\u4F8B" }), _jsx("div", { className: "wf-apppage__sub", children: "\u540C\u4E00\u6D41\u7A0B\u5B9A\u4E49\u53EF\u521B\u5EFA\u591A\u6761\u5B9E\u4F8B\uFF1B\u521B\u5EFA\u540E\u9700\u5728\u5B9E\u4F8B\u753B\u5E03\u4E2D\u624B\u52A8\u70B9\u51FB\u300C\u8FD0\u884C\u300D\u624D\u5F00\u59CB\u6267\u884C" })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void load(), disabled: loading, title: "\u5237\u65B0", children: "\u5237\u65B0" }), _jsxs("button", { className: "wf-btn wf-btn--primary", onClick: () => setShowLaunch(true), children: [_jsx(CreateInstanceIcon, {}), "\u521B\u5EFA\u5B9E\u4F8B"] })] })] }), _jsxs("div", { className: "wf-instfilters", children: [_jsx("input", { className: "wf-input", placeholder: "\u641C\u7D22\u5B9E\u4F8B\u540D\u79F0 / \u6D41\u7A0B\u5B9A\u4E49 / \u5F53\u524D\u8282\u70B9", value: search, onChange: (e) => setSearch(e.target.value) }), _jsxs("select", { className: "wf-select", value: status, onChange: (e) => setStatus(e.target.value), "aria-label": "\u72B6\u6001\u8FC7\u6EE4", children: [_jsx("option", { value: "", children: "\u5168\u90E8\u72B6\u6001" }), _jsx("option", { value: "idle", children: "\u672A\u8FD0\u884C" }), _jsx("option", { value: "running", children: "\u8FD0\u884C\u4E2D" }), _jsx("option", { value: "waiting", children: "\u7B49\u5F85\u4E2D" }), _jsx("option", { value: "succeeded", children: "\u8FD0\u884C\u6210\u529F" }), _jsx("option", { value: "failed", children: "\u5931\u8D25" }), _jsx("option", { value: "cancelled", children: "\u5DF2\u53D6\u6D88" })] }), _jsxs("select", { className: "wf-select", value: trigger, onChange: (e) => setTrigger(e.target.value), "aria-label": "\u89E6\u53D1\u6765\u6E90\u8FC7\u6EE4", children: [_jsx("option", { value: "", children: "\u5168\u90E8\u6765\u6E90" }), _jsx("option", { value: "manual", children: "\u624B\u52A8" }), _jsx("option", { value: "schedule", children: "\u5B9A\u65F6" }), _jsx("option", { value: "listen", children: "\u76D1\u542C" }), _jsx("option", { value: "webhook", children: "Webhook" })] }), _jsx("input", { type: "date", className: "wf-input wf-input--date", value: fromDate, onChange: (e) => setFromDate(e.target.value), "aria-label": "\u5F00\u59CB\u65E5\u671F" }), _jsx("span", { className: "wf-muted", children: "\u81F3" }), _jsx("input", { type: "date", className: "wf-input wf-input--date", value: toDate, onChange: (e) => setToDate(e.target.value), "aria-label": "\u7ED3\u675F\u65E5\u671F" })] }), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-instlist", children: loading ? (_jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" })) : rows.length === 0 ? (_jsxs("div", { className: "wf-appempty", children: [_jsx("div", { children: "\u8FD8\u6CA1\u6709\u5B9E\u4F8B" }), _jsx("div", { className: "wf-appempty__hint", children: "\u70B9\u51FB\u300C\u521B\u5EFA\u5B9E\u4F8B\u300D\u6216\u5728\u5DE5\u4F5C\u6D41\u8BBE\u8BA1\u5668\u4E2D\u521B\u5EFA\u7B2C\u4E00\u6761\u5B9E\u4F8B" }), _jsxs("button", { className: "wf-btn wf-btn--primary", onClick: () => setShowLaunch(true), children: [_jsx(CreateInstanceIcon, {}), "\u521B\u5EFA\u5B9E\u4F8B"] })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-instlist__head", children: [_jsx("span", { children: "\u5B9E\u4F8B\u540D\u79F0" }), _jsx("span", { children: "\u6D41\u7A0B\u5B9A\u4E49" }), _jsx("span", { children: "\u72B6\u6001" }), _jsx("span", { children: "\u6765\u6E90" }), _jsx("span", { children: "\u5F53\u524D\u8282\u70B9" }), _jsx("span", { children: "\u521B\u5EFA\u65F6\u95F4" }), _jsx("span", { children: "\u64CD\u4F5C" })] }), rows.map((row) => (_jsxs("div", { className: "wf-instrow", onClick: () => openInstance(row.id), role: "button", tabIndex: 0, children: [_jsx("span", { className: "wf-instrow__title", title: `${row.name} · ${row.id}`, children: row.name }), _jsx("span", { className: "wf-instrow__cell", children: row.workflowName }), _jsx("span", { className: `wf-status wf-status--${row.status}`, children: INSTANCE_STATUS_LABEL[row.status] }), _jsxs("span", { className: "wf-instrow__cell", children: [INSTANCE_TRIGGER_LABEL[row.trigger], row.sourceRef?.scheduleId ? ` · ${row.sourceRef.scheduleId}` : '', row.sourceRef?.listenerNodeId ? ` · ${row.sourceRef.listenerNodeId}` : ''] }), _jsx("span", { className: "wf-instrow__cell", children: row.currentNodeLabels.length > 0 ? row.currentNodeLabels.join('、') : '—' }), _jsx("span", { className: "wf-instrow__cell", children: formatTime(row.createdAt) }), _jsxs("span", { className: "wf-instrow__actions", children: [_jsx("button", { className: "wf-btn wf-btn--primary wf-btn--xs", disabled: busyId === row.id || row.status === 'running' || row.status === 'waiting', title: row.status === 'running'
                                                ? '实例正在运行'
                                                : row.status === 'waiting'
                                                    ? '实例正在等待人工处理，暂不能直接运行'
                                                    : row.status === 'idle'
                                                        ? '开始运行该实例'
                                                        : '重新运行该实例（保留已输入的数据）', onClick: (e) => {
                                                e.stopPropagation();
                                                void runRowAction(row.id, 'run');
                                            }, children: busyId === row.id && rowBusyAction === 'run' ? '运行中…' : '运行' }), row.status === 'running' || row.status === 'waiting' ? (_jsx("button", { className: "wf-btn wf-btn--danger wf-btn--xs", disabled: busyId === row.id || row.status === 'running', title: row.status === 'running' ? '实例正在运行，暂不可取消' : '取消等待人工处理的实例', onClick: (e) => {
                                                e.stopPropagation();
                                                void runRowAction(row.id, 'cancel');
                                            }, children: busyId === row.id && rowBusyAction === 'cancel' ? '取消中…' : '取消' })) : (_jsx("button", { className: "wf-btn wf-btn--danger wf-btn--xs", disabled: busyId === row.id, title: "\u6C38\u4E45\u5220\u9664\u8BE5\u5B9E\u4F8B\uFF08\u4E0D\u5F71\u54CD\u6D41\u7A0B\u5B9A\u4E49\uFF09", onClick: (e) => {
                                                e.stopPropagation();
                                                void runRowAction(row.id, 'delete');
                                            }, children: busyId === row.id && rowBusyAction === 'delete' ? '删除中…' : '删除' }))] })] }, row.id))), nextCursor !== undefined && (_jsx("div", { className: "wf-loadmore", children: _jsx("button", { className: "wf-btn", onClick: () => void load(nextCursor), disabled: loadingMore, children: loadingMore ? '加载中…' : '加载更多' }) }))] })) }), showLaunch && _jsx(LaunchInstanceDialog, { onClose: () => setShowLaunch(false) })] }));
}
