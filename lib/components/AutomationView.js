import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Automation page: scheduled tasks and resident listeners, laid out with the
 * same master-detail card list/workbench structure as workflows and instances.
 *
 * @module components/AutomationView
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { formatTime } from './instanceUi.js';
import { ResizableSplit } from './ResizableSplit.js';
import { IconDismiss } from './FluentIcons.js';
import { dialogConfirm } from './Dialog.js';
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js';
import { ListBatchBar } from './ListBatchBar.js';
import { useListSelection } from './listSelection.js';
async function postJson(path, body) {
    const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({})));
    if (!response.ok)
        throw new Error(data.error ?? `HTTP ${response.status}`);
    return data;
}
function absolute(iso) {
    if (iso === undefined)
        return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return '—';
    return date.toLocaleString(undefined, {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
}
function when(iso) {
    if (iso === undefined)
        return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return '—';
    const diff = date.getTime() - Date.now();
    const label = absolute(iso);
    if (Math.abs(diff) < 60_000)
        return label;
    if (diff > 0 && diff < 6 * 60 * 60 * 1000)
        return `${label}（${Math.round(diff / 60_000)} 分钟后）`;
    if (diff < 0 && diff > -6 * 60 * 60 * 1000)
        return `${label}（${Math.round(-diff / 60_000)} 分钟前）`;
    return label;
}
function seconds(ms) {
    if (ms <= 0)
        return '0s';
    if (ms < 1000)
        return `${ms}ms`;
    return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}
function valueText(value) {
    if (value === undefined || value === null)
        return '';
    if (typeof value === 'string')
        return value;
    try {
        return JSON.stringify(value, null, 2);
    }
    catch {
        return String(value);
    }
}
function triggerLabel(trigger) {
    if (trigger === 'cron')
        return '定时';
    if (trigger === 'listen')
        return '监听';
    return '手动';
}
function isMobileViewport() {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
}
function listenerKey(row) {
    return `listener:${row.workflowId}::${row.nodeId}`;
}
export function AutomationView() {
    const [schedules, setSchedules] = useState([]);
    const [listeners, setListeners] = useState([]);
    const [runs, setRuns] = useState([]);
    const [view, setView] = useState('tasks');
    const [selectedKey, setSelectedKey] = useState('');
    const [sheetOpen, setSheetOpen] = useState(false);
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [runningId, setRunningId] = useState(null);
    const [error, setError] = useState('');
    const [listenerLogs, setListenerLogs] = useState({});
    const [listenerRuns, setListenerRuns] = useState({});
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
    const selection = useListSelection();
    const refresh = useCallback(async () => {
        setBusy(true);
        setError('');
        try {
            const [scheduleData, runData, listenerData] = await Promise.all([
                postJson('/dsh-workflow/schedules', {}),
                postJson('/dsh-workflow/runs', { limit: 200 }),
                postJson('/dsh-workflow/listeners', {}),
            ]);
            setSchedules(scheduleData.schedules ?? []);
            setRuns(runData.runs ?? []);
            setListeners(listenerData.listeners ?? []);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    }, []);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    const runsBySchedule = useMemo(() => {
        const map = new Map();
        for (const run of runs) {
            if (run.scheduleId === undefined)
                continue;
            const list = map.get(run.scheduleId) ?? [];
            list.push(run);
            map.set(run.scheduleId, list);
        }
        for (const list of map.values()) {
            list.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
        }
        return map;
    }, [runs]);
    const selectedSchedule = selectedKey.startsWith('task:') ? schedules.find((row) => `task:${row.id}` === selectedKey) ?? null : null;
    const selectedListener = selectedKey.startsWith('listener:')
        ? listeners.find((row) => listenerKey(row) === selectedKey) ?? null
        : null;
    const loadListenerDetail = useCallback(async (row) => {
        const key = listenerKey(row);
        try {
            const [logData, runData] = await Promise.all([
                postJson('/dsh-workflow/listener/logs', {
                    workflowId: row.workflowId,
                    nodeId: row.nodeId,
                }),
                postJson('/dsh-workflow/runs', {
                    workflowId: row.workflowId,
                    nodeId: row.nodeId,
                    limit: 20,
                }),
            ]);
            setListenerLogs((prev) => ({ ...prev, [key]: { logs: logData.logs ?? [], events: logData.events ?? [] } }));
            setListenerRuns((prev) => ({ ...prev, [key]: runData.runs ?? [] }));
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    }, []);
    useEffect(() => {
        if (selectedListener !== null)
            void loadListenerDetail(selectedListener);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedKey]);
    useEffect(() => {
        if (selectedKey === '')
            return;
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                setDetail(null);
                if (selectedKey === '')
                    return;
                setSelectedKey('');
                setSheetOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedKey]);
    const selectRow = (key) => {
        setDetail(null);
        setSelectedKey(key);
        if (isMobileViewport())
            setSheetOpen(true);
    };
    const closePreview = () => {
        setDetail(null);
        setSelectedKey('');
        setSheetOpen(false);
    };
    const taskAction = async (action, id) => {
        setBusy(true);
        setError('');
        try {
            await postJson('/dsh-workflow/schedule', { action, id });
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    const runTask = async (schedule) => {
        setError('');
        setRunningId(schedule.id);
        try {
            await postJson('/dsh-workflow/schedule', { action: 'run', id: schedule.id });
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setRunningId(null);
            await refresh();
        }
    };
    const listenerAction = async (action, row) => {
        setError('');
        try {
            await postJson(`/dsh-workflow/listener/${action}`, { workflowId: row.workflowId, nodeId: row.nodeId });
            await refresh();
            if (selectedKey === listenerKey(row))
                await loadListenerDetail(row);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    const clearListenerRuns = async (row) => {
        const ok = await dialogConfirm('清空监听记录', {
            detail: '删除这条监听的全部运行记录（只删记录，不删工作流）。',
            confirmText: '清空',
            danger: true,
        });
        if (!ok)
            return;
        setError('');
        try {
            await postJson('/dsh-workflow/listener/runs/clear', { workflowId: row.workflowId, nodeId: row.nodeId });
            const key = listenerKey(row);
            setListenerRuns((prev) => ({ ...prev, [key]: [] }));
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    const deleteListenerRow = async (row) => {
        const ok = await dialogConfirm('删除监听', {
            detail: '停止并从自动化中移除这条监听（工作流里的节点保留）。',
            confirmText: '删除',
            danger: true,
        });
        if (!ok)
            return;
        setError('');
        try {
            await postJson('/dsh-workflow/listener/delete', { workflowId: row.workflowId, nodeId: row.nodeId });
            if (selectedKey === listenerKey(row))
                closePreview();
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    const openRun = async (runId) => {
        setDetailLoading(true);
        setError('');
        try {
            const data = await postJson('/dsh-workflow/run-detail', { runId });
            setDetail(data.run);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setDetailLoading(false);
        }
    };
    const replay = (run) => {
        useCanvasStore.getState().showRun(run);
        useAppStore.getState().openDesigner(useCanvasStore.getState().workflowId ?? null);
    };
    const renderRunDetail = (run, mobile = false) => (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "RUN \u00B7 \u8FD0\u884C\u8BE6\u60C5" }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": "\u5173\u95ED\u9884\u89C8", children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsx("h2", { className: "wf-workbench__title", children: run.workflowName }), _jsx("p", { className: "wf-workbench__desc", children: run.runId }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u72B6\u6001" }), _jsx("dd", { children: _jsx("span", { className: `wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`, children: run.status === 'ok' ? '成功' : '有失败节点' }) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u6765\u6E90" }), _jsx("dd", { children: triggerLabel(run.trigger) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u5F00\u59CB\u65F6\u95F4" }), _jsx("dd", { children: formatTime(run.startedAt) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u8017\u65F6" }), _jsx("dd", { children: seconds(run.durationMs) })] })] }), _jsxs("div", { className: "wf-actions wf-workbench__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => setDetail(null), children: "\u8FD4\u56DE\u4EFB\u52A1" }), run.instanceId !== undefined && (_jsx("button", { className: "wf-btn", onClick: () => useAppStore.getState().openInstance(run.instanceId ?? null), children: "\u6253\u5F00\u5B9E\u4F8B" })), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: () => replay(run), disabled: run.doc === null, children: "\u5728\u753B\u5E03\u56DE\u653E" })] }), _jsxs("div", { className: "wf-run-detail__body", children: [_jsxs("table", { className: "wf-run-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "\u8282\u70B9" }), _jsx("th", { children: "\u7C7B\u578B" }), _jsx("th", { children: "\u72B6\u6001" }), _jsx("th", { children: "\u8017\u65F6" }), _jsx("th", { children: "\u8F93\u51FA / \u9519\u8BEF" })] }) }), _jsx("tbody", { children: run.nodes.map((node) => {
                                    const text = node.error ?? valueText(node.output);
                                    const logs = (node.logs ?? []).join('\n');
                                    return (_jsxs("tr", { children: [_jsx("td", { className: "wf-run-table__label", children: node.label ?? node.id }), _jsx("td", { className: "wf-run-table__kind", children: node.kind }), _jsx("td", { children: _jsx("span", { className: `wf-run-table__status wf-run-table__status--${node.status}`, children: node.status === 'ok' ? '成功' : node.status === 'error' ? '失败' : '跳过' }) }), _jsx("td", { className: "wf-run-table__ms", children: seconds(node.ms) }), _jsxs("td", { className: "wf-run-table__out", children: [text !== '' && _jsx("pre", { className: "wf-run-table__pre", children: text.length > 600 ? `${text.slice(0, 600)}…` : text }), logs !== '' && _jsx("pre", { className: "wf-run-table__pre wf-run-table__pre--log", children: logs.length > 600 ? `${logs.slice(0, 600)}…` : logs }), text === '' && logs === '' && _jsx("span", { className: "wf-run-table__muted", children: "\u2014" })] })] }, node.id));
                                }) })] }), _jsxs("div", { className: "wf-run-detail__output", children: [_jsx("div", { className: "wf-run-detail__outputTitle", children: "\u6700\u7EC8\u8F93\u51FA" }), _jsx("pre", { className: "wf-run-detail__pre", children: valueText(run.output) || '（这次运行没有返回值）' })] })] })] }));
    const renderWorkbench = (mobile = false) => {
        if (detail !== null)
            return renderRunDetail(detail, mobile);
        if (detailLoading) {
            return (_jsxs("div", { className: "wf-workbench", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "RUN \u00B7 \u8FD0\u884C\u8BE6\u60C5" }), _jsx("div", { className: "wf-workbench__empty", children: _jsx("p", { children: "\u52A0\u8F7D\u4E2D\u2026" }) })] }));
        }
        if (selectedSchedule !== null) {
            const schedule = selectedSchedule;
            const ownRuns = runsBySchedule.get(schedule.id) ?? [];
            const latest = ownRuns[0];
            const running = runningId === schedule.id || schedule.running === true;
            return (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "AUTOMATION \u00B7 \u5B9A\u65F6\u4EFB\u52A1" }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": "\u5173\u95ED\u9884\u89C8", children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsx("h2", { className: "wf-workbench__title", children: schedule.name }), _jsxs("p", { className: "wf-workbench__desc", children: ["Cron\uFF1A", schedule.cron] }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u72B6\u6001" }), _jsx("dd", { children: _jsx("span", { className: `wf-status wf-status--${running ? 'running' : schedule.status === 'active' ? 'succeeded' : 'cancelled'}`, children: running ? '运行中' : schedule.status === 'active' ? '已开启' : '已结束' }) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u4E0B\u6B21\u89E6\u53D1" }), _jsx("dd", { children: schedule.overdue === true ? `待补跑 · 原定 ${absolute(schedule.nextFire)}` : when(schedule.nextFire) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u4E0A\u6B21\u89E6\u53D1" }), _jsx("dd", { children: when(latest?.startedAt ?? schedule.lastFired) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u6D41\u7A0B\u5B9A\u4E49" }), _jsx("dd", { children: schedule.workflowKey })] }), schedule.input !== undefined && schedule.input !== '' && (_jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: "\u4EFB\u52A1\u6587\u5B57" }), _jsx("dd", { children: schedule.input })] }))] }), _jsxs("div", { className: "wf-actions wf-workbench__actions", children: [_jsx("button", { className: "wf-btn wf-btn--primary", onClick: () => void runTask(schedule), disabled: busy || running, title: running ? '正在创建实例…' : '按已保存的快照创建实例（创建后需在实例画布手动运行）', children: running ? '创建中…' : '创建实例' }), schedule.status === 'active' ? (_jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void taskAction('clear', schedule.id), disabled: busy || running, title: "\u505C\u6B62\u5B9A\u65F6\uFF0C\u4F46\u4FDD\u7559\u4EFB\u52A1\u548C\u8FD0\u884C\u8BB0\u5F55", children: "\u53D6\u6D88\u5B9A\u65F6" })) : (_jsxs(_Fragment, { children: [_jsx("button", { className: "wf-btn", onClick: () => void taskAction('resume', schedule.id), disabled: busy || running, children: "\u6062\u590D\u5B9A\u65F6" }), _jsx("button", { className: "wf-btn wf-btn--danger", onClick: async () => {
                                            const ok = await dialogConfirm('删除定时任务', {
                                                detail: '彻底删除该定时任务记录（运行历史仍保留在运行记录里）。',
                                                confirmText: '删除',
                                                danger: true,
                                            });
                                            if (ok) {
                                                await taskAction('delete', schedule.id);
                                                closePreview();
                                            }
                                        }, disabled: busy || running, children: "\u5220\u9664" })] }))] }), _jsxs("section", { className: "wf-workbench__section", children: [_jsxs("div", { className: "wf-workbench__section-title", children: ["\u8FD0\u884C\u8BB0\u5F55\uFF08", ownRuns.length, "\uFF09"] }), ownRuns.length === 0 ? (_jsx("div", { className: "wf-appempty", children: "\u8FD8\u6CA1\u6709\u8FD0\u884C\u8BB0\u5F55" })) : (ownRuns.map((run) => (_jsxs("button", { className: "wf-workbench__run-row", onClick: () => void openRun(run.runId), children: [_jsx("span", { className: `wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`, children: run.status === 'ok' ? '成功' : '失败' }), _jsxs("span", { className: "wf-workbench__run-main", children: [_jsx("span", { children: when(run.startedAt) }), _jsxs("span", { className: "wf-muted", children: [" \u00B7 ", run.nodeCount, " \u8282\u70B9 \u00B7 ", seconds(run.durationMs)] })] })] }, run.runId))))] })] }));
        }
        if (selectedListener !== null) {
            const row = selectedListener;
            const key = listenerKey(row);
            const logs = listenerLogs[key];
            const ownRuns = listenerRuns[key] ?? [];
            return (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "AUTOMATION \u00B7 \u76D1\u542C\u4EFB\u52A1" }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": "\u5173\u95ED\u9884\u89C8", children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsx("h2", { className: "wf-workbench__title", children: row.label }), _jsxs("p", { className: "wf-workbench__desc", children: ["\u89E6\u53D1 ", row.fireCount, " \u6B21 \u00B7 \u6392\u961F ", row.queued, " \u00B7 \u4E22\u5F03 ", row.droppedCount] }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u72B6\u6001" }), _jsx("dd", { children: _jsx("span", { className: `wf-status wf-status--${row.status === 'running' ? 'running' : row.status === 'error' ? 'failed' : 'cancelled'}`, children: row.status === 'running' ? `运行中${row.pid ? ` · ${row.pid}` : ''}` : row.status === 'error' ? '异常' : '已停止' }) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "\u4E0A\u6B21\u4E8B\u4EF6" }), _jsx("dd", { children: when(row.lastEventAt) })] }), _jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: "\u5DE5\u4F5C\u6D41 / \u8282\u70B9" }), _jsxs("dd", { children: [row.workflowId, " \u00B7 ", row.nodeId] })] }), row.readyLine && (_jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: "\u76D1\u542C\u76EE\u6807" }), _jsx("dd", { children: row.readyLine })] })), row.lastError && (_jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: "\u9519\u8BEF" }), _jsx("dd", { children: row.lastError })] }))] }), _jsxs("div", { className: "wf-actions wf-workbench__actions", children: [row.status === 'running' ? (_jsx("button", { className: "wf-btn", onClick: () => void listenerAction('stop', row), disabled: busy, children: "\u505C\u6B62" })) : (_jsx("button", { className: "wf-btn wf-btn--primary", onClick: () => void listenerAction('start', row), disabled: busy, children: "\u542F\u52A8" })), _jsx("button", { className: "wf-btn", onClick: () => void listenerAction('restart', row), disabled: busy, children: "\u91CD\u542F" }), _jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void clearListenerRuns(row), disabled: busy || ownRuns.length === 0, children: "\u6E05\u7A7A\u8BB0\u5F55" }), _jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void deleteListenerRow(row), disabled: busy, children: "\u5220\u9664" })] }), _jsxs("section", { className: "wf-workbench__section", children: [_jsxs("div", { className: "wf-workbench__section-title", children: ["\u8FD0\u884C\u8BB0\u5F55\uFF08", ownRuns.length, "\uFF09"] }), ownRuns.length === 0 ? (_jsx("div", { className: "wf-appempty", children: "\u8FD8\u6CA1\u6709\u8FD0\u884C\u8BB0\u5F55" })) : (ownRuns.map((run) => (_jsxs("button", { className: "wf-workbench__run-row", onClick: () => void openRun(run.runId), children: [_jsx("span", { className: `wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`, children: run.status === 'ok' ? '成功' : '失败' }), _jsxs("span", { className: "wf-workbench__run-main", children: [_jsx("span", { children: when(run.startedAt) }), _jsxs("span", { className: "wf-muted", children: [" \u00B7 ", run.nodeCount, " \u8282\u70B9 \u00B7 ", seconds(run.durationMs)] })] })] }, run.runId)))), _jsxs("div", { className: "wf-workbench__section-title", children: ["\u6700\u8FD1\u4E8B\u4EF6\uFF08", logs?.events.length ?? 0, "\uFF09"] }), (logs?.events ?? []).slice(-5).map((event, index) => (_jsx("pre", { className: "wf-summary__pre", children: event }, `ev-${index}`))), _jsxs("div", { className: "wf-workbench__section-title", children: ["stderr\uFF08\u6700\u8FD1 ", Math.min(logs?.logs.length ?? 0, 20), " \u884C\uFF09"] }), (logs?.logs ?? []).slice(-20).map((line, index) => (_jsx("pre", { className: "wf-summary__pre", children: line }, `log-${index}`)))] })] }));
        }
        return (_jsxs("div", { className: "wf-workbench", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: "AUTOMATION \u00B7 \u81EA\u52A8\u5316" }), _jsxs("div", { className: "wf-workbench__empty", children: [_jsx("p", { className: "wf-workbench__empty-title", children: "\u9009\u62E9\u4E00\u9879\u4EFB\u52A1" }), _jsx("p", { children: "\u70B9\u51FB\u5DE6\u4FA7\u5B9A\u65F6\u6216\u76D1\u542C\u4EFB\u52A1\u67E5\u770B\u8BE6\u60C5\u4E0E\u64CD\u4F5C\u3002" })] })] }));
    };
    const rows = view === 'tasks'
        ? schedules.map((schedule) => {
            const ownRuns = runsBySchedule.get(schedule.id) ?? [];
            const latest = ownRuns[0];
            const running = runningId === schedule.id || schedule.running === true;
            return {
                key: `task:${schedule.id}`,
                title: schedule.name,
                statusText: running ? '运行中' : schedule.status === 'active' ? '已开启' : '已结束',
                statusClass: running ? 'running' : schedule.status === 'active' ? 'succeeded' : 'cancelled',
                meta: [
                    schedule.cron,
                    schedule.overdue === true ? `待补跑 · 原定 ${absolute(schedule.nextFire)}` : `下次 ${when(schedule.nextFire)}`,
                    `上次 ${when(latest?.startedAt ?? schedule.lastFired)}`,
                ],
                desc: schedule.input?.trim() ? schedule.input : `流程定义 ${schedule.workflowKey}`,
            };
        })
        : listeners.map((row) => ({
            key: listenerKey(row),
            title: row.label,
            statusText: row.status === 'running' ? `运行中${row.pid ? ` · ${row.pid}` : ''}` : row.status === 'error' ? '异常' : '已停止',
            statusClass: row.status === 'running' ? 'running' : row.status === 'error' ? 'failed' : 'cancelled',
            meta: [`触发 ${row.fireCount}`, `排队 ${row.queued}`, `丢弃 ${row.droppedCount}`, `上次 ${when(row.lastEventAt)}`],
            desc: row.readyLine ?? row.lastError ?? `${row.workflowId} · ${row.nodeId}`,
        }));
    const selectedRow = rows.find((row) => row.key === selectedKey) ?? null;
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const pagedRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    const batchSchedule = async (action) => {
        const targets = schedules.filter((schedule) => {
            if (!selection.selected.has(`task:${schedule.id}`))
                return false;
            if (action === 'clear')
                return schedule.status === 'active';
            if (action === 'delete')
                return schedule.status === 'ended';
            return !(schedule.running === true || runningId === schedule.id);
        });
        if (targets.length === 0)
            return;
        if (action === 'delete') {
            const ok = await dialogConfirm('批量删除定时任务', {
                detail: `确定删除选中的 ${targets.length} 个已结束定时任务吗？`,
                confirmText: '删除',
                danger: true,
            });
            if (!ok)
                return;
        }
        setBusy(true);
        setError('');
        const failures = [];
        for (const schedule of targets) {
            try {
                await postJson('/dsh-workflow/schedule', { action, id: schedule.id });
            }
            catch (err) {
                failures.push(`${schedule.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (failures.length > 0)
            setError(`部分操作失败：${failures.join('；')}`);
        selection.exit();
        setBusy(false);
        await refresh();
    };
    const batchListener = async (action) => {
        const targets = listeners.filter((row) => {
            if (!selection.selected.has(listenerKey(row)))
                return false;
            if (action === 'stop')
                return row.status === 'running';
            if (action === 'start')
                return row.status !== 'running';
            return true;
        });
        if (targets.length === 0)
            return;
        if (action === 'delete') {
            const ok = await dialogConfirm('批量删除监听', {
                detail: `确定停止并删除选中的 ${targets.length} 个监听任务吗（工作流里的节点保留）？`,
                confirmText: '删除',
                danger: true,
            });
            if (!ok)
                return;
        }
        setBusy(true);
        setError('');
        const failures = [];
        for (const row of targets) {
            try {
                await postJson(`/dsh-workflow/listener/${action}`, { workflowId: row.workflowId, nodeId: row.nodeId });
            }
            catch (err) {
                failures.push(`${row.label}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (failures.length > 0)
            setError(`部分操作失败：${failures.join('；')}`);
        if (action === 'delete' && selectedListener !== null && targets.some((row) => listenerKey(row) === listenerKey(selectedListener))) {
            closePreview();
        }
        selection.exit();
        setBusy(false);
        await refresh();
    };
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u81EA\u52A8\u5316" }), _jsx("div", { className: "wf-apppage__sub", children: "\u7BA1\u7406\u5B9A\u65F6\u4E0E\u76D1\u542C\u4EFB\u52A1\uFF1B\u6BCF\u6B21\u6267\u884C\u8BB0\u5F55\u53EF\u5728\u300C\u8FD0\u884C\u8BB0\u5F55\u300D\u4E2D\u67E5\u770B" })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void refresh(), disabled: busy, children: "\u5237\u65B0" }), !selection.selecting && (_jsx("button", { className: "wf-btn", onClick: selection.enter, disabled: rows.length === 0, children: "\u9009\u62E9" }))] })] }), _jsx(ResizableSplit, { open: selectedKey !== '', storageKey: "dsh-workflow:split:automation", right: renderWorkbench(), left: _jsxs(_Fragment, { children: [_jsx("div", { className: "wf-instfilters", children: _jsxs("div", { className: "wf-seg", role: "tablist", "aria-label": "\u81EA\u52A8\u5316\u7C7B\u578B", children: [_jsxs("button", { type: "button", className: view === 'tasks' ? 'wf-seg__btn is-active' : 'wf-seg__btn', onClick: () => {
                                            setView('tasks');
                                            setPage(1);
                                            selection.exit();
                                            closePreview();
                                        }, children: ["\u5B9A\u65F6\uFF08", schedules.length, "\uFF09"] }), _jsxs("button", { type: "button", className: view === 'listeners' ? 'wf-seg__btn is-active' : 'wf-seg__btn', onClick: () => {
                                            setView('listeners');
                                            setPage(1);
                                            selection.exit();
                                            closePreview();
                                        }, children: ["\u76D1\u542C\uFF08", listeners.length, "\uFF09"] })] }) }), selection.selecting && (_jsx(ListBatchBar, { totalOnPage: pagedRows.length, selectedCount: selection.selected.size, allOnPageSelected: pagedRows.length > 0 && pagedRows.every((row) => selection.selected.has(row.key)), onToggleAll: () => {
                                const ids = pagedRows.map((row) => row.key);
                                if (ids.length > 0 && ids.every((id) => selection.selected.has(id)))
                                    selection.remove(ids);
                                else
                                    selection.add(ids);
                            }, onExit: selection.exit, children: view === 'tasks' ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: busy || !schedules.some((s) => selection.selected.has(`task:${s.id}`) && !(s.running === true || runningId === s.id)), onClick: () => void batchSchedule('run'), children: "\u6279\u91CF\u521B\u5EFA\u5B9E\u4F8B" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: busy || !schedules.some((s) => selection.selected.has(`task:${s.id}`) && s.status === 'active'), onClick: () => void batchSchedule('clear'), children: "\u6279\u91CF\u53D6\u6D88\u5B9A\u65F6" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: busy || !schedules.some((s) => selection.selected.has(`task:${s.id}`) && s.status === 'ended'), onClick: () => void batchSchedule('delete'), children: "\u6279\u91CF\u5220\u9664" })] })) : (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: busy || !listeners.some((l) => selection.selected.has(listenerKey(l)) && l.status !== 'running'), onClick: () => void batchListener('start'), children: "\u6279\u91CF\u542F\u52A8" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: busy || !listeners.some((l) => selection.selected.has(listenerKey(l)) && l.status === 'running'), onClick: () => void batchListener('stop'), children: "\u6279\u91CF\u505C\u6B62" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: busy || selection.selected.size === 0, onClick: () => void batchListener('restart'), children: "\u6279\u91CF\u91CD\u542F" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: busy || selection.selected.size === 0, onClick: () => void batchListener('delete'), children: "\u6279\u91CF\u5220\u9664" })] })) })), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-instlist", children: busy && schedules.length === 0 && listeners.length === 0 ? (_jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" })) : rows.length === 0 ? (_jsx("div", { className: "wf-appempty", children: view === 'tasks' ? '还没有定时任务' : '还没有监听任务' })) : (pagedRows.map((row) => (_jsxs("div", { className: [
                                    'wf-instrow',
                                    selectedKey === row.key ? 'wf-instrow--selected' : '',
                                    selection.selecting ? 'wf-row--selecting' : '',
                                ]
                                    .filter(Boolean)
                                    .join(' '), role: "button", tabIndex: 0, onClick: () => {
                                    if (selection.selecting)
                                        selection.toggle(row.key);
                                    else
                                        selectRow(row.key);
                                }, onKeyDown: (e) => {
                                    if (e.key === 'Enter') {
                                        if (selection.selecting)
                                            selection.toggle(row.key);
                                        else
                                            selectRow(row.key);
                                    }
                                }, children: [_jsxs("div", { className: "wf-instrow__top", children: [selection.selecting && (_jsx("input", { type: "checkbox", className: "wf-row-checkbox", checked: selection.selected.has(row.key), onClick: (e) => e.stopPropagation(), onChange: () => selection.toggle(row.key), "aria-label": `选择 ${row.title}` })), _jsx("span", { className: "wf-instrow__title-group", children: _jsx("span", { className: "wf-instrow__title", title: row.title, children: row.title }) }), _jsx("span", { className: `wf-status wf-status--${row.statusClass}`, children: row.statusText })] }), _jsx("div", { className: "wf-instrow__meta", children: row.meta.map((item, index) => (_jsx("span", { children: item }, index))) }), _jsx("div", { className: "wf-instrow__desc", title: row.desc, children: row.desc })] }, row.key)))) }), _jsx(Pagination, { page: currentPage, pageSize: pageSize, total: rows.length, onPageChange: setPage, onPageSizeChange: (size) => {
                                setPageSize(size);
                                setPage(1);
                            } })] }) }), sheetOpen && selectedRow !== null && (_jsx("div", { className: "wf-sheet-backdrop", role: "presentation", onClick: (e) => {
                    if (e.target === e.currentTarget)
                        setSheetOpen(false);
                }, children: _jsxs("div", { className: "wf-sheet", role: "dialog", "aria-label": "\u81EA\u52A8\u5316\u8BE6\u60C5", children: [_jsx("div", { className: "wf-sheet__handle" }), _jsx("div", { className: "wf-sheet__head", children: _jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost", onClick: () => setSheetOpen(false), "aria-label": "\u5173\u95ED", children: _jsx(IconDismiss, { size: 16 }) }) }), renderWorkbench(true)] }) }))] }));
}
