import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Legacy run history page: read-only list/detail of stored `runs/` records
 * (including runs before the instance layer and instance auto-node runs).
 *
 * @module components/OldRunsView
 */
import { useCallback, useEffect, useState } from 'react';
import { formatTime } from './instanceUi.js';
function valueText(value) {
    if (value === undefined)
        return '';
    if (typeof value === 'string')
        return value;
    try {
        return JSON.stringify(value);
    }
    catch {
        return String(value);
    }
}
export function OldRunsView() {
    const [runs, setRuns] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [detail, setDetail] = useState(null);
    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/runs', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ limit: 100 }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            setRuns(Array.isArray(data.runs) ? data.runs : []);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => {
        void load();
    }, [load]);
    const open = async (runId) => {
        setError('');
        try {
            const res = await fetch('/dsh-workflow/run-detail', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ runId }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || data.run === undefined)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            setDetail(data.run);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    if (detail !== null) {
        return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u8FD0\u884C\u8BB0\u5F55" }), _jsxs("div", { className: "wf-apppage__sub", children: [detail.workflowName, " \u00B7 ", detail.runId] })] }), _jsx("button", { className: "wf-btn", onClick: () => setDetail(null), children: "\u2190 \u8FD4\u56DE\u8FD0\u884C\u5217\u8868" })] }), _jsxs("div", { className: "wf-run-detail__meta", children: [formatTime(detail.startedAt), " \u00B7 ", detail.trigger === 'cron' ? '定时' : detail.trigger === 'listen' ? '监听' : '手动', " \u00B7", ' ', detail.status === 'ok' ? '成功' : '有失败节点', " \u00B7 ", (detail.durationMs / 1000).toFixed(1), "s"] }), _jsxs("div", { className: "wf-run-detail__body", children: [_jsxs("table", { className: "wf-run-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "\u8282\u70B9" }), _jsx("th", { children: "\u7C7B\u578B" }), _jsx("th", { children: "\u72B6\u6001" }), _jsx("th", { children: "\u8017\u65F6" }), _jsx("th", { children: "\u8F93\u51FA / \u9519\u8BEF" })] }) }), _jsx("tbody", { children: detail.nodes.map((node) => (_jsxs("tr", { children: [_jsx("td", { className: "wf-run-table__label", children: node.label ?? node.id }), _jsx("td", { className: "wf-run-table__kind", children: node.kind }), _jsx("td", { children: node.status === 'ok' ? '成功' : node.status === 'error' ? '失败' : '跳过' }), _jsxs("td", { className: "wf-run-table__ms", children: [node.ms, "ms"] }), _jsxs("td", { className: "wf-run-table__out", children: [(node.error ?? valueText(node.output)) !== '' && (_jsx("pre", { className: "wf-run-table__pre", children: node.error ?? valueText(node.output) })), (node.logs ?? []).length > 0 && (_jsx("pre", { className: "wf-run-table__pre wf-run-table__pre--log", children: node.logs.join('\n') }))] })] }, node.id))) })] }), _jsxs("div", { className: "wf-run-detail__output", children: [_jsx("div", { className: "wf-run-detail__outputTitle", children: "\u6700\u7EC8\u8F93\u51FA" }), _jsx("pre", { className: "wf-run-detail__pre", children: valueText(detail.output) || '（没有返回值）' })] })] })] }));
    }
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u65E7\u8FD0\u884C\u8BB0\u5F55" }), _jsx("div", { className: "wf-apppage__sub", children: "\u5386\u53F2 runs/ \u8BB0\u5F55\u53EA\u8BFB\u67E5\u770B\uFF08\u517C\u5BB9\u65E7\u7248\u672C\u4E0E\u81EA\u52A8\u8282\u70B9\u6267\u884C\u65E5\u5FD7\uFF09" })] }), _jsx("button", { className: "wf-btn", onClick: () => void load(), disabled: loading, children: "\u5237\u65B0" })] }), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-runlist", children: loading ? (_jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" })) : runs.length === 0 ? (_jsx("div", { className: "wf-appempty", children: "\u8FD8\u6CA1\u6709\u8FD0\u884C\u8BB0\u5F55" })) : (runs.map((run) => (_jsxs("button", { className: "wf-runrow-card", onClick: () => void open(run.runId), children: [_jsx("span", { className: "wf-task__name", children: run.workflowName }), _jsx("span", { className: "wf-runRow__trigger", children: run.trigger === 'cron' ? '定时' : run.trigger === 'listen' ? '监听' : '手动' }), _jsx("span", { className: `wf-task__status wf-task__status--${run.status === 'ok' ? 'ok' : 'error'}`, children: run.status === 'ok' ? '成功' : `${run.failed} 节点失败` }), _jsxs("span", { className: "wf-task__meta", children: [formatTime(run.startedAt), " \u00B7 ", run.nodeCount, " \u8282\u70B9 \u00B7 ", (run.durationMs / 1000).toFixed(1), "s", run.instanceId !== undefined ? ` · 实例 ${run.instanceId.slice(-6)}` : ''] })] }, run.runId)))) })] }));
}
