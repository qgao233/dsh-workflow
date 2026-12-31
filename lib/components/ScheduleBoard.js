import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Scheduled tasks — tasks first, their runs underneath.
 *
 * The layout follows the shell's own automation page (title row with the primary
 * action, status tabs, a search field, then cards). The difference is what a
 * card expands into: every stored run of that task, newest first, because each
 * run keeps its own immutable record — the canvas itself only holds each node's
 * latest result, so a run would otherwise be gone the moment the next one starts.
 *
 * Mounted through `overlayHost()` like the other page windows.
 *
 * @module components/ScheduleBoard
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { overlayHost } from './overlayHost.js';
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
        return tr("刚刚");
    if (diff > 0 && diff < 6 * 60 * 60 * 1000)
        return tr('{label}（{n} 分钟后）', { label, n: Math.round(diff / 60_000) });
    if (diff < 0 && diff > -6 * 60 * 60 * 1000)
        return tr('{label}（{n} 分钟前）', { label, n: Math.round(-diff / 60_000) });
    return label;
}
function seconds(ms) {
    if (ms <= 0)
        return '0s';
    if (ms < 1000)
        return `${ms}ms`;
    return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}
function nodeOutputText(output) {
    if (output === undefined || output === null)
        return '';
    if (typeof output === 'string')
        return output;
    try {
        return JSON.stringify(output);
    }
    catch {
        return String(output);
    }
}
export function ScheduleBoard({ onClose, embedded = false }) {
    const [schedules, setSchedules] = useState([]);
    const [runs, setRuns] = useState([]);
    const [view, setView] = useState('tasks');
    const [listeners, setListeners] = useState([]);
    const [listenerOpen, setListenerOpen] = useState(null);
    const [listenerLogs, setListenerLogs] = useState({});
    const [listenerRuns, setListenerRuns] = useState({});
    const [expanded, setExpanded] = useState(null);
    const [detail, setDetail] = useState(null);
    const [busy, setBusy] = useState(false);
    /** Task whose "create instance" request is still pending, so its button can say so. */
    const [runningId, setRunningId] = useState(null);
    const [error, setError] = useState('');
    const refresh = async () => {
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
    };
    /** Start / stop / restart / test one resident listener. */
    const listenerAction = async (action, row) => {
        setError('');
        try {
            await postJson(`/dsh-workflow/listener/${action}`, { workflowId: row.workflowId, nodeId: row.nodeId });
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    const loadListenerLogs = async (row) => {
        const key = `${row.workflowId}::${row.nodeId}`;
        const open = listenerOpen === key;
        setListenerOpen(open ? null : key);
        if (open)
            return;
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
    };
    /** Delete this listener's stored run records (workflow untouched). */
    const clearRuns = async (row) => {
        setError('');
        try {
            await postJson('/dsh-workflow/listener/runs/clear', { workflowId: row.workflowId, nodeId: row.nodeId });
            const key = `${row.workflowId}::${row.nodeId}`;
            setListenerRuns((prev) => ({ ...prev, [key]: [] }));
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    /** Forget this listener: stop it and drop its record from the board. */
    const deleteListenerRow = async (row) => {
        setError('');
        try {
            await postJson('/dsh-workflow/listener/delete', { workflowId: row.workflowId, nodeId: row.nodeId });
            const key = `${row.workflowId}::${row.nodeId}`;
            setListenerOpen((prev) => (prev === key ? null : prev));
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    useEffect(() => {
        void refresh();
    }, []);
    // Only runs that belong to a task through `scheduleId` are listed under it.
    // A canvas ▶ run carries no task id, so it is not a scheduled run and never
    // shows up in a task's history (it stays persisted for 回放).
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
    const visible = schedules;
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
    /**
     * Run one task once.
     *
     * The request stays open for the whole workflow run, so the row keeps the task
     * marked as running (button disabled and labelled) until it settles; the host
     * also refuses a second start with 409, which covers cron occurrences and a
     * board opened in another window.
     */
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
    const openRun = async (runId) => {
        setBusy(true);
        setError('');
        try {
            const data = await postJson('/dsh-workflow/run-detail', { runId });
            setDetail(data.run);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    /** Load this run's graph + per-node results onto the canvas, read-only. */
    const replay = (run) => {
        useCanvasStore.getState().showRun(run);
        if (embedded)
            useAppStore.getState().openDesigner(useCanvasStore.getState().workflowId ?? null);
        else
            onClose?.();
    };
    const content = (_jsxs("div", { className: embedded ? 'wf-schedule-board wf-schedule-board--embedded' : 'wf-schedule-board', role: embedded ? undefined : 'dialog', "aria-label": tr("定时 / 监听"), children: [_jsxs("div", { className: "wf-board__head", children: [_jsxs("div", { className: "wf-board__title", children: [_jsx("button", { className: `wf-task__tab${view === 'tasks' ? ' wf-task__tab--active' : ''}`, onClick: () => setView('tasks'), children: tr("定时") }), _jsx("button", { className: `wf-task__tab${view === 'listeners' ? ' wf-task__tab--active' : ''}`, onClick: () => setView('listeners'), children: tr("监听") })] }), _jsx("div", { className: "wf-board__headActions", children: !embedded && onClose !== undefined && (_jsx("button", { className: "wf-schedule-board__close", onClick: onClose, "aria-label": tr("关闭"), children: "\u2715" })) })] }), detail !== null ? (_jsx(RunDetailView, { run: detail, onBack: () => setDetail(null), onReplay: () => replay(detail) })) : view === 'listeners' ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-board__tabs", children: [_jsxs("span", { className: "wf-task__meta", style: { flex: 1, paddingLeft: 6 }, children: [listeners.filter((row) => row.status === 'running').length, " ", tr("个运行中 · 共"), " ", listeners.length, " ", tr("个")] }), _jsx("button", { className: "wf-board__refresh", onClick: () => void refresh(), disabled: busy, title: tr("刷新"), children: "\u21BB" })] }), error !== '' && _jsx("div", { className: "wf-schedule-board__err", children: error }), _jsxs("div", { className: "wf-board__body", children: [listeners.length === 0 && (_jsx("div", { className: "wf-schedule-board__empty", children: tr("还没有监听。在画布上添加「监听」节点、写好脚本并保存工作流，然后在节点属性里点「开启监听」。") })), listeners.map((row) => {
                                const key = `${row.workflowId}::${row.nodeId}`;
                                const open = listenerOpen === key;
                                const logs = listenerLogs[key];
                                return (_jsxs("div", { className: "wf-task", children: [_jsxs("div", { className: "wf-task__head", style: { cursor: 'default' }, children: [_jsx("span", { className: `wf-listener__dot wf-listener__dot--${row.status}`, "aria-hidden": "true" }), _jsx("span", { className: "wf-task__name", children: row.label }), _jsx("span", { className: `wf-task__badge wf-task__badge--${row.status === 'running' ? 'active' : 'ended'}`, children: row.status === 'running' ? tr('运行中{pid}', { pid: row.pid ? ` · ${row.pid}` : '' }) : row.status === 'error' ? tr("异常") : tr("已停止") }), _jsxs("span", { className: "wf-task__meta", children: [tr("触发"), " ", row.fireCount, " ", tr("· 排队"), " ", row.queued, " ", tr("· 丢弃"), " ", row.droppedCount, _jsx("span", { className: "wf-task__sep", children: " \u00B7 " }), tr("上次"), " ", when(row.lastEventAt)] }), row.readyLine ? _jsx("span", { className: "wf-task__meta wf-task__cron", children: row.readyLine }) : null, row.status === 'error' && row.lastError ? (_jsx("span", { className: "wf-task__meta", children: row.lastError })) : null] }), _jsxs("div", { className: "wf-task__actions", children: [row.status === 'running' ? (_jsx("button", { className: "wf-btn", onClick: () => void listenerAction('stop', row), disabled: busy, children: tr("停止") })) : (_jsx("button", { className: "wf-btn wf-btn--primary", onClick: () => void listenerAction('start', row), disabled: busy, children: tr("启动") })), _jsx("button", { className: "wf-btn", onClick: () => void listenerAction('restart', row), disabled: busy, children: tr("重启") }), _jsx("button", { className: "wf-btn", onClick: () => void loadListenerLogs(row), children: open ? tr("收起详情") : tr("详情") }), _jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void deleteListenerRow(row), disabled: busy, title: tr("停止并从看板移除这条监听（工作流里的节点保留）"), children: tr("删除") })] }), open && (_jsx("div", { className: "wf-task__runs", children: logs === undefined ? (_jsx("div", { className: "wf-task__noRuns", children: tr("加载中…") })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-runHead", children: [_jsxs("span", { children: [tr("运行记录（"), (listenerRuns[key] ?? []).length, tr("）· 点一行查看节点结果 / 在画布回放")] }), _jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void clearRuns(row), disabled: busy || (listenerRuns[key] ?? []).length === 0, title: tr("删除这条监听的全部运行记录（只删记录，不删工作流）"), children: tr("清空记录") })] }), (listenerRuns[key] ?? []).length === 0 && (_jsx("div", { className: "wf-task__noRuns", children: tr("还没有运行记录。") })), (listenerRuns[key] ?? []).map((run) => (_jsxs("button", { className: "wf-runRow", onClick: () => void openRun(run.runId), title: tr("查看这次运行的节点结果"), children: [_jsx("span", { className: `wf-runRow__status wf-runRow__status--${run.status}`, children: run.status === 'ok' ? '✓' : '✕' }), _jsx("span", { className: "wf-runRow__when", children: when(run.startedAt) }), _jsx("span", { className: "wf-runRow__trigger", children: tr("监听") }), _jsxs("span", { className: "wf-runRow__nodes", children: [run.nodeCount, " ", tr("节点"), run.failed > 0 ? tr(' · {n} 失败', { n: run.failed }) : ''] }), _jsx("span", { className: "wf-runRow__ms", children: seconds(run.durationMs) })] }, run.runId))), _jsxs("div", { className: "wf-task__noRuns", children: [tr("最近事件（"), logs.events.length, "\uFF09"] }), logs.events.slice(-5).map((event, index) => (_jsx("pre", { className: "wf-run__box", children: event }, `ev-${index}`))), _jsxs("div", { className: "wf-task__noRuns", children: [tr("stderr（最近"), " ", Math.min(logs.logs.length, 20), " ", tr("行）")] }), logs.logs.slice(-20).map((line, index) => (_jsx("pre", { className: "wf-run__box", children: line }, `log-${index}`)))] })) }))] }, key));
                            })] })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-board__tabs", children: [_jsxs("span", { className: "wf-task__meta", style: { flex: 1, paddingLeft: 6 }, children: [schedules.filter((schedule) => schedule.status === 'active').length, " ", tr("个已开启 · 共"), " ", schedules.length, " ", tr("个")] }), _jsx("button", { className: "wf-board__refresh", onClick: () => void refresh(), disabled: busy, title: tr("刷新"), children: "\u21BB" })] }), error !== '' && _jsx("div", { className: "wf-schedule-board__err", children: error }), _jsxs("div", { className: "wf-board__body", children: [visible.length === 0 && (_jsx("div", { className: "wf-schedule-board__empty", children: tr("还没有定时任务。在画布上添加「定时」节点、填好 Cron，再点「保存定时」。") })), visible.map((schedule) => {
                                const ownRuns = runsBySchedule.get(schedule.id) ?? [];
                                const latest = ownRuns[0];
                                const open = expanded === schedule.id;
                                const running = runningId === schedule.id || schedule.running === true;
                                return (_jsxs("div", { className: "wf-task", children: [_jsxs("div", { className: "wf-task__head", style: { cursor: 'default' }, children: [_jsx("span", { className: "wf-task__name", children: schedule.name }), _jsx("code", { className: "wf-task__cron", children: schedule.cron }), _jsx("span", { className: `wf-task__badge wf-task__badge--${schedule.status}`, children: schedule.status === 'active' ? tr("已开启") : tr("已结束") }), _jsxs("span", { className: "wf-task__meta", children: [schedule.overdue === true ? (_jsxs("span", { className: "wf-task__overdue", children: [tr("待补跑 · 原定"), " ", absolute(schedule.nextFire)] })) : (_jsxs(_Fragment, { children: [tr("下次"), " ", when(schedule.nextFire)] })), _jsx("span", { className: "wf-task__sep", children: " \u00B7 " }), tr("上次"), " ", when(latest?.startedAt ?? schedule.lastFired)] }), running ? (_jsx("span", { className: "wf-task__status wf-task__status--running", children: tr("● 运行中…") })) : latest !== undefined ? (_jsx("span", { className: `wf-task__status wf-task__status--${latest.status}`, children: latest.status === 'ok' ? tr("✓ 成功") : tr('✕ {n} 个节点失败', { n: latest.failed }) })) : null] }), _jsxs("div", { className: "wf-task__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void runTask(schedule), disabled: busy || running, title: running ? tr("正在创建实例…") : tr("按已保存的快照创建实例（创建后需在实例画布手动运行）"), "aria-busy": running, children: running ? tr("创建中…") : tr("创建实例") }), _jsx("button", { className: "wf-btn", onClick: () => setExpanded(open ? null : schedule.id), "aria-expanded": open, children: open ? tr("收起详情") : tr("详情") }), schedule.status === 'active' ? (_jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void taskAction('clear', schedule.id), disabled: busy || running, title: tr("停止定时，但保留任务和运行记录"), children: tr("取消定时") })) : (_jsxs(_Fragment, { children: [_jsx("button", { className: "wf-btn", onClick: () => void taskAction('resume', schedule.id), disabled: busy || running, children: tr("恢复定时") }), _jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void taskAction('delete', schedule.id), disabled: busy || running, title: tr("彻底删除任务记录（运行历史仍保留在运行记录里）"), children: tr("删除") })] }))] }), open && (_jsxs("div", { className: "wf-task__runs", children: [ownRuns.length === 0 && _jsx("div", { className: "wf-task__noRuns", children: tr("还没有运行记录。") }), ownRuns.map((run) => (_jsxs("button", { className: "wf-runRow", onClick: () => void openRun(run.runId), title: tr("查看这次运行的节点结果"), children: [_jsx("span", { className: `wf-runRow__status wf-runRow__status--${run.status}`, children: run.status === 'ok' ? '✓' : '✕' }), _jsx("span", { className: "wf-runRow__when", children: when(run.startedAt) }), _jsx("span", { className: "wf-runRow__trigger", children: run.trigger === 'cron' ? tr("定时") : run.trigger === 'listen' ? tr("监听") : tr("手动") }), _jsxs("span", { className: "wf-runRow__nodes", children: [run.nodeCount, " ", tr("节点"), run.failed > 0 ? tr(' · {n} 失败', { n: run.failed }) : ''] }), _jsx("span", { className: "wf-runRow__ms", children: seconds(run.durationMs) })] }, run.runId)))] }))] }, schedule.id));
                            })] })] }))] }));
    return embedded ? content : createPortal(content, overlayHost());
}
/** One stored run: its per-node results, its output, and a replay entry. */
function RunDetailView({ run, onBack, onReplay, }) {
    const ok = run.status === 'ok';
    return (_jsxs("div", { className: "wf-run-detail", children: [_jsxs("div", { className: "wf-run-detail__head", children: [_jsx("button", { className: "wf-btn", onClick: onBack, children: tr("← 返回") }), _jsxs("div", { className: "wf-run-detail__titleBlock", children: [_jsxs("div", { className: "wf-run-detail__title", children: [run.workflowName, _jsx("span", { className: `wf-run-detail__badge wf-run-detail__badge--${run.status}`, children: ok ? tr("成功") : tr("有失败节点") })] }), _jsxs("div", { className: "wf-run-detail__meta", children: [when(run.startedAt), " \u00B7 ", run.trigger === 'cron' ? tr("定时") : tr("手动触发"), " \u00B7 ", seconds(run.durationMs)] })] }), run.instanceId !== undefined && (_jsx("button", { className: "wf-btn", onClick: () => useAppStore.getState().openInstance(run.instanceId ?? null), children: tr("打开实例") })), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: onReplay, disabled: run.doc === null, children: tr("在画布回放") })] }), _jsxs("div", { className: "wf-run-detail__body", children: [_jsxs("table", { className: "wf-run-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: tr("节点") }), _jsx("th", { children: tr("类型") }), _jsx("th", { children: tr("状态") }), _jsx("th", { children: tr("耗时") }), _jsx("th", { children: tr("输出 / 错误") })] }) }), _jsx("tbody", { children: run.nodes.map((node) => {
                                    const text = node.error ?? nodeOutputText(node.output);
                                    const logs = (node.logs ?? []).join('\n');
                                    return (_jsxs("tr", { children: [_jsx("td", { className: "wf-run-table__label", children: node.label ?? node.id }), _jsx("td", { className: "wf-run-table__kind", children: node.kind }), _jsxs("td", { children: [_jsx("span", { className: `wf-run-table__status wf-run-table__status--${node.status}`, children: node.status === 'ok' ? tr("成功") : node.status === 'error' ? tr("失败") : tr("跳过") }), node.attempts !== undefined && node.attempts.length > 0 && (_jsxs("span", { className: "wf-run-table__retries", children: [tr("重试"), " ", node.attempts.length, " ", tr("次")] }))] }), _jsx("td", { className: "wf-run-table__ms", children: seconds(node.ms) }), _jsxs("td", { className: "wf-run-table__out", children: [text !== '' && (_jsx("pre", { className: node.error === undefined ? 'wf-run-table__pre' : 'wf-run-table__pre wf-run-table__pre--error', children: text.length > 600 ? `${text.slice(0, 600)}…` : text })), logs !== '' && (_jsx("pre", { className: "wf-run-table__pre wf-run-table__pre--log", children: logs.length > 600 ? `${logs.slice(0, 600)}…` : logs })), text === '' && logs === '' && _jsx("span", { className: "wf-run-table__muted", children: "\u2014" }), node.attempts !== undefined && node.attempts.length > 0 && (_jsx("div", { className: "wf-run-table__attempts", children: node.attempts.map((attempt) => (_jsxs("div", { className: `wf-run-table__attempt wf-run-table__attempt--${attempt.status}`, children: [tr("第"), " ", attempt.attempt, " ", tr("次 ·"), " ", attempt.status === 'ok' ? tr("成功") : tr("失败"), " \u00B7 ", seconds(attempt.ms), attempt.error !== undefined && attempt.error !== ''
                                                                    ? ` · ${attempt.error.length > 140 ? `${attempt.error.slice(0, 140)}…` : attempt.error}`
                                                                    : ''] }, attempt.attempt))) }))] })] }, node.id));
                                }) })] }), _jsxs("div", { className: "wf-run-detail__output", children: [_jsx("div", { className: "wf-run-detail__outputTitle", children: tr("最终输出") }), _jsx("pre", { className: "wf-run-detail__pre", children: nodeOutputText(run.output) || tr("（这次运行没有返回值）") })] })] })] }));
}
