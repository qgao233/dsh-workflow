import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Read-only node inspector for the instance canvas.
 *
 * Mirrors the workflow canvas Inspector per node kind: shows the selected
 * node's configuration fields read-only, its instance run result (from the
 * linked RunFile / node state), and — only when the node kind actually is
 * `chat` or `review` — the extra review-gate data sections for that kind.
 *
 * @module components/InstanceNodeInspector
 */
import { useEffect, useState } from 'react';
const KIND_LABELS = {
    trigger: 'Trigger',
    schedule: 'Schedule',
    listen: 'Listen',
    agent: 'Sub-agent',
    if: 'If',
    switch: 'Switch',
    loop: 'Loop',
    while: 'While',
    code: 'Code',
    output: 'Output',
    note: 'Note',
    chat: 'Chat',
    review: 'Review',
};
function textOf(value) {
    if (value === undefined || value === null)
        return '（未设置）';
    if (typeof value === 'string')
        return value === '' ? '（未设置）' : value;
    if (typeof value === 'boolean')
        return value ? '是' : '否';
    try {
        return JSON.stringify(value);
    }
    catch {
        return String(value);
    }
}
function outputText(value) {
    if (value === undefined)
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
function ReadonlyField({ label, value, mono = false }) {
    const text = textOf(value);
    return (_jsxs("label", { className: "wf-field", children: [_jsx("span", { children: label }), mono ? (_jsx("pre", { className: "wf-json", children: text })) : (_jsx("div", { className: "wf-readout", children: text }))] }));
}
function Section({ title, children }) {
    return (_jsxs("div", { className: "wf-workbench__section", children: [_jsx("h4", { children: title }), children] }));
}
/** Only review-gate kinds carry these fields; ordinary nodes never show them. */
function ChatSections({ state }) {
    return (_jsxs(_Fragment, { children: [_jsx(Section, { title: "\u4F1A\u8BDD", children: state?.conversations !== undefined && state.conversations.length > 0 ? (_jsx("ul", { className: "wf-workbench__list", children: state.conversations.map((conv) => (_jsxs("li", { children: [conv.title, " \u00B7 ", conv.presetId, " \u00B7 ", conv.sessionId] }, conv.sessionId))) })) : (_jsx("div", { className: "wf-muted", children: "\u5C1A\u65E0\u7ED1\u5B9A\u4F1A\u8BDD" })) }), _jsx(Section, { title: "\u84DD\u56FE", children: state?.blueprint !== undefined ? (_jsx("pre", { className: "wf-json", children: JSON.stringify(state.blueprint, null, 2) })) : (_jsx("div", { className: "wf-muted", children: "\u5C1A\u65E0\u84DD\u56FE\u6570\u636E" })) }), state?.feedback !== undefined && (_jsx(Section, { title: "\u53CD\u9988", children: _jsx("div", { className: "wf-readout", children: state.feedback }) }))] }));
}
function ReviewSections({ state }) {
    return (_jsxs(_Fragment, { children: [_jsx(Section, { title: "\u9884\u5BA1\u7ED3\u679C", children: state?.preReview !== undefined ? (_jsx("pre", { className: "wf-json", children: JSON.stringify(state.preReview, null, 2) })) : (_jsx("div", { className: "wf-muted", children: "\u5C1A\u65E0\u9884\u5BA1\u7ED3\u679C" })) }), _jsx(Section, { title: "\u4EBA\u786E\u8BA4", children: state?.confirmation !== undefined ? (_jsx("pre", { className: "wf-json", children: JSON.stringify(state.confirmation, null, 2) })) : (_jsx("div", { className: "wf-muted", children: "\u5C1A\u65E0\u4EBA\u786E\u8BA4\u8BB0\u5F55" })) }), _jsx(Section, { title: "\u8D44\u6E90\u8981\u6C42", children: state?.resourceValues !== undefined || state?.resourceMissing !== undefined ? (_jsx("pre", { className: "wf-json", children: JSON.stringify({ values: state?.resourceValues, missing: state?.resourceMissing }, null, 2) })) : (_jsx("div", { className: "wf-muted", children: "\u65E0\u8D44\u6E90\u8981\u6C42\u6570\u636E" })) }), _jsx(Section, { title: "\u8BC4\u5BA1\u8F6E\u6B21", children: state?.rounds !== undefined && state.rounds.length > 0 ? (_jsx("pre", { className: "wf-json", children: JSON.stringify(state.rounds, null, 2) })) : (_jsx("div", { className: "wf-muted", children: "\u5C1A\u65E0\u8BC4\u5BA1\u8F6E\u6B21" })) })] }));
}
export function InstanceNodeInspector({ node, state, events }) {
    const d = node.data;
    const kind = String(d.kind ?? '');
    const [runNode, setRunNode] = useState(null);
    const [runLoading, setRunLoading] = useState(false);
    const [runError, setRunError] = useState('');
    useEffect(() => {
        const runId = state?.lastRunId;
        if (runId === undefined || runId === '') {
            setRunNode(null);
            setRunLoading(false);
            setRunError('');
            return;
        }
        let cancelled = false;
        setRunLoading(true);
        setRunError('');
        void (async () => {
            try {
                const res = await fetch('/dsh-workflow/run-detail', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ runId }),
                });
                const data = (await res.json().catch(() => ({})));
                if (cancelled)
                    return;
                if (!res.ok || data.run === undefined) {
                    setRunNode(null);
                    setRunError(data.error ?? `HTTP ${res.status}`);
                    return;
                }
                setRunNode(data.run.nodes.find((entry) => entry.id === node.id) ?? null);
            }
            catch (err) {
                if (!cancelled) {
                    setRunNode(null);
                    setRunError(err instanceof Error ? err.message : String(err));
                }
            }
            finally {
                if (!cancelled)
                    setRunLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [node.id, state?.lastRunId]);
    const raw = d;
    const nodeEvents = events.filter((event) => event.nodeId === node.id);
    const errorText = runNode?.error ?? state?.error ?? runError;
    const logs = runNode?.logs ?? [];
    return (_jsxs("aside", { className: "wf-inspector", children: [_jsxs("header", { className: "wf-inspector__head", children: [_jsx("strong", { children: KIND_LABELS[kind] ?? kind }), _jsx("span", { className: `wf-nodestatus wf-nodestatus--${state?.status ?? 'pending'}`, children: state?.status ?? 'pending' })] }), _jsx(ReadonlyField, { label: "Label", value: d.label }), kind === 'note' && _jsx(ReadonlyField, { label: "\u5907\u6CE8", value: d.text }), kind === 'trigger' && _jsx(ReadonlyField, { label: "Trigger text", value: d.text }), kind === 'schedule' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u4EFB\u52A1\u6587\u5B57\uFF08\u53EF\u9009\uFF09", value: d.text }), _jsx(ReadonlyField, { label: "\u5B9A\u65F6 Cron\uFF08\u79D2 \u5206 \u65F6 \u65E5 \u6708 \u5468\uFF0C\u652F\u6301 5/6 \u6BB5\uFF09", value: d.cron }), _jsx(ReadonlyField, { label: "\u65F6\u533A", value: d.timezone })] })), kind === 'agent' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u6A21\u578B", value: d.model === undefined || d.model === '' ? '官方默认（继承）' : d.model }), _jsx(ReadonlyField, { label: "system prompt", value: d.prompt, mono: true }), _jsx(ReadonlyField, { label: "\u8FD0\u884C\u8D85\u65F6\uFF08\u79D2\uFF0C\u7559\u7A7A=\u4E0D\u9650\u5236\uFF09", value: d.timeout }), _jsx(ReadonlyField, { label: "\u5931\u8D25\u65F6\u884C\u4E3A", value: d.onError === 'continue' ? '继续用空值' : '停止分支' })] })), kind === 'if' && _jsx(ReadonlyField, { label: "Condition", value: d.condition }), kind === 'switch' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u5224\u65AD\u8868\u8FBE\u5F0F\uFF08\u503C\uFF09", value: d.condition }), _jsx(ReadonlyField, { label: "Case\uFF08\u9017\u53F7\u5206\u9694\uFF0C\u5BF9\u5E94\u53F3\u4FA7\u8F93\u51FA\u53E3\uFF09", value: d.cases })] })), kind === 'output' && _jsx(ReadonlyField, { label: "Template", value: d.template }), kind === 'loop' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u5FAA\u73AF\u65B9\u5F0F", value: (d.mode ?? 'items') === 'count' ? '固定次数 (count)' : '遍历数组 (items)' }), (d.mode ?? 'items') === 'count' ? (_jsx(ReadonlyField, { label: "\u6B21\u6570", value: d.count })) : (_jsx(ReadonlyField, { label: "\u6570\u7EC4\u8868\u8FBE\u5F0F\uFF08\u7528 result \u8868\u793A\u4E0A\u6E38\u7ED3\u679C\uFF09", value: d.itemsExpr })), _jsx(ReadonlyField, { label: "\u6B21\u6570\u4E0A\u9650 maxIters", value: d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters }), _jsx(ReadonlyField, { label: "\u6536\u96C6\u6BCF\u8F6E\u7ED3\u679C\u6210\u6570\u7EC4", value: d.collect ?? false })] })), kind === 'while' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u7EE7\u7EED\u6761\u4EF6\uFF08\u7528 result \u8868\u793A\u5F53\u524D\u503C\uFF09", value: d.condition }), _jsx(ReadonlyField, { label: "\u6B21\u6570\u4E0A\u9650 maxIters", value: d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters }), _jsx(ReadonlyField, { label: "\u6536\u96C6\u6BCF\u8F6E\u7ED3\u679C\u6210\u6570\u7EC4", value: d.collect ?? false })] })), kind === 'listen' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u6700\u5C0F\u89E6\u53D1\u95F4\u9694\uFF08\u6BEB\u79D2\uFF09", value: d.minIntervalMs }), _jsx(ReadonlyField, { label: "\u76D1\u542C\u811A\u672C", value: d.code, mono: true }), d.maxConcurrent !== undefined && d.maxConcurrent !== '' && (_jsx(ReadonlyField, { label: "\u5B9E\u4F8B\u5E76\u53D1\u4E0A\u9650", value: d.maxConcurrent }))] })), kind === 'code' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u8FD0\u884C\u8D85\u65F6\uFF08\u79D2\uFF0C\u7559\u7A7A=\u6700\u957F 10 \u5206\u949F\uFF09", value: d.timeout }), _jsx(ReadonlyField, { label: "\u5931\u8D25\u65F6\u884C\u4E3A", value: d.onError === 'continue' ? '继续用空值' : '停止分支' }), _jsx(ReadonlyField, { label: "Code", value: d.code, mono: true })] })), kind === 'chat' && (_jsxs(_Fragment, { children: ['systemPrompt' in raw && _jsx(ReadonlyField, { label: "system prompt", value: raw.systemPrompt, mono: true }), 'presetId' in raw && _jsx(ReadonlyField, { label: "\u9884\u8BBE", value: raw.presetId }), _jsx(ChatSections, { state: state })] })), kind === 'review' && (_jsxs(_Fragment, { children: ['prompt' in raw && _jsx(ReadonlyField, { label: "\u8BC4\u5BA1\u63D0\u793A\u8BCD", value: raw.prompt, mono: true }), 'maxRounds' in raw && _jsx(ReadonlyField, { label: "\u6700\u5927\u8FD4\u5DE5\u8F6E\u6570", value: raw.maxRounds }), 'revertTargetNodeId' in raw && (_jsx(ReadonlyField, { label: "\u6253\u56DE\u76EE\u6807\u8282\u70B9", value: raw.revertTargetNodeId })), _jsx(ReviewSections, { state: state })] })), kind !== 'note' && kind !== 'chat' && kind !== 'review' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: "\u5931\u8D25\u91CD\u8BD5\u6B21\u6570\uFF080~5\uFF09", value: d.retries === undefined || d.retries === '' ? '0' : d.retries }), _jsx(ReadonlyField, { label: "\u91CD\u8BD5\u95F4\u9694\uFF08\u6BEB\u79D2\uFF0C0~10000\uFF09", value: d.retryDelayMs === undefined || d.retryDelayMs === '' ? '0' : d.retryDelayMs })] })), state !== undefined && (_jsxs(Section, { title: "\u8FD0\u884C\u7ED3\u679C", children: [state.lastRunId !== undefined && state.lastRunId !== '' && (_jsx(ReadonlyField, { label: "\u5173\u8054\u6267\u884C\u8BB0\u5F55", value: state.lastRunId })), runLoading && _jsx("div", { className: "wf-muted", children: "\u52A0\u8F7D\u8FD0\u884C\u7ED3\u679C\u2026" }), runNode !== null && (_jsxs(_Fragment, { children: [runNode.status !== 'ok' && (_jsx(ReadonlyField, { label: "\u8282\u70B9\u72B6\u6001", value: runNode.status === 'error' ? '失败' : '跳过' })), runNode.output !== undefined && (_jsx(ReadonlyField, { label: "\u8F93\u51FA Output", value: outputText(runNode.output), mono: true })), logs.length > 0 && _jsx(ReadonlyField, { label: "\u65E5\u5FD7 Logs", value: logs.join('\n'), mono: true }), runNode.attempts !== undefined && runNode.attempts.length > 0 && (_jsx(ReadonlyField, { label: "\u91CD\u8BD5\u5386\u53F2", value: runNode.attempts
                                    .map((attempt) => `第 ${attempt.attempt} 次 · ${attempt.status === 'ok' ? '成功' : '失败'} · ${attempt.ms}ms${attempt.error !== undefined && attempt.error !== '' ? ` · ${attempt.error}` : ''}`)
                                    .join('\n'), mono: true }))] })), errorText !== '' && _jsx(ReadonlyField, { label: "\u9519\u8BEF Error", value: errorText, mono: true }), !runLoading &&
                        state.lastRunId === undefined &&
                        state.error === undefined &&
                        state.status !== 'pending' && _jsx("div", { className: "wf-muted", children: "\u65E0\u5173\u8054\u8FD0\u884C\u7ED3\u679C" })] })), nodeEvents.length > 0 && (_jsx(Section, { title: "\u8282\u70B9\u4E8B\u4EF6", children: _jsx("ol", { className: "wf-timeline", children: nodeEvents
                        .slice()
                        .reverse()
                        .map((event) => (_jsxs("li", { className: "wf-timeline__row", children: [_jsx("span", { className: "wf-timeline__time", children: event.at }), _jsx("span", { className: "wf-timeline__type", children: event.type })] }, event.seq))) }) })), _jsx(ReadonlyField, { label: "Notes", value: d.notes })] }));
}
