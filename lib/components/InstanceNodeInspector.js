import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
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
    get trigger() { return tr('触发器'); },
    get schedule() { return tr('定时'); },
    get listen() { return tr('监听'); },
    get agent() { return tr('子智能体'); },
    if: 'If',
    switch: 'Switch',
    loop: 'Loop',
    while: 'While',
    get code() { return tr('脚本'); },
    get output() { return tr('输出'); },
    get note() { return tr('备注'); },
    chat: 'Chat',
    review: 'Review',
};
function textOf(value) {
    if (value === undefined || value === null)
        return tr("（未设置）");
    if (typeof value === 'string')
        return value === '' ? tr("（未设置）") : value;
    if (typeof value === 'boolean')
        return value ? tr("是") : tr("否");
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
/** Review-gate workbench sections, shown only for chat / review nodes. */
function ChatSections({ state, nodeId, onAction, busyAction }) {
    const call = (action, payload = {}) => {
        void onAction?.(action, { ...payload, nodeId });
    };
    const blueprint = state?.blueprint;
    const canSubmit = state?.status === 'working' || state?.status === 'changes_requested';
    return (_jsxs(_Fragment, { children: [_jsxs(Section, { title: tr("会话"), children: [state?.conversations !== undefined && state.conversations.length > 0 ? (_jsx("ul", { className: "wf-workbench__list", children: state.conversations.map((conv) => (_jsxs("li", { children: [_jsxs("div", { children: [conv.title, " \u00B7 ", conv.presetId, " \u00B7 ", conv.sessionId, state.activeConversationId === conv.sessionId ? ' · ' + tr("当前") : ''] }), _jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction !== '', onClick: () => call('select-conversation', { sessionId: conv.sessionId }), children: tr("设为当前") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction !== '', onClick: () => call('update-conversation', { sessionId: conv.sessionId, includeInSummary: conv.includeInSummary === false }), children: conv.includeInSummary === false ? tr("参与汇总") : tr("仅记录") })] })] }, conv.sessionId))) })) : (_jsx("div", { className: "wf-muted", children: tr("尚无绑定会话") })), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'add-conversation', onClick: () => call('add-conversation', {}), children: tr("新建会话") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: !canSubmit || busyAction === 'submit-review', onClick: () => call('submit-review', {}), children: tr("提交评审") })] }), _jsx(Section, { title: tr("蓝图"), children: blueprint !== undefined && blueprint !== null ? (_jsxs("div", { className: "wf-readout", children: [_jsxs("div", { children: ["revision ", String(blueprint.revision ?? '—'), " \u00B7 ", String(blueprint.status ?? ''), blueprint.templateId !== undefined ? ` · ${blueprint.templateId}` : '', blueprint.source !== undefined ? ` · ${blueprint.source}` : ''] }), Array.isArray(blueprint.ends) && (_jsx("ul", { className: "wf-workbench__list", children: blueprint.ends.map((end, index) => (_jsxs("li", { children: [end.role, " \u00B7 ", end.framework] }, `${end.id ?? index}`))) })), blueprint.changeNote !== undefined && blueprint.changeNote !== '' && _jsx("div", { className: "wf-muted", children: blueprint.changeNote }), blueprint.status === 'pending_confirmation' && (_jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'confirm-blueprint', onClick: () => call('confirm-blueprint', { decision: 'confirm' }), children: tr("确认蓝图") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'confirm-blueprint', onClick: () => call('confirm-blueprint', { decision: 'request-changes' }), children: tr("要求修改") })] }))] })) : (_jsx("div", { className: "wf-muted", children: tr("尚无蓝图数据") })) }), state?.feedback !== undefined && (_jsx(Section, { title: tr("反馈"), children: _jsx("div", { className: "wf-readout", children: state.feedback }) }))] }));
}
function ReviewSections({ state, nodeId, onAction, busyAction }) {
    const [comment, setComment] = useState('');
    const call = (action, payload = {}) => {
        void onAction?.(action, { ...payload, nodeId });
    };
    const pre = state?.preReview;
    const confirmation = state?.confirmation;
    const rounds = (state?.rounds ?? []);
    const canConfirm = state?.status === 'in_review' && pre !== undefined && pre.error === undefined;
    return (_jsxs(_Fragment, { children: [_jsxs(Section, { title: tr("预审结果"), children: [pre !== undefined ? (_jsx("div", { className: "wf-readout", children: pre.error !== undefined ? (_jsxs("div", { children: ["\u9884\u5BA1\u5931\u8D25\uFF1A", pre.error] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { children: [String(pre.verdict ?? ''), " \u00B7 ", String(pre.summary ?? '')] }), Array.isArray(pre.issues) && pre.issues.length > 0 && (_jsx("ul", { className: "wf-workbench__list", children: pre.issues.map((issue, index) => (_jsxs("li", { children: ["[", issue.severity, "] ", issue.category, ": ", issue.detail, issue.suggestion !== undefined ? `（${issue.suggestion}）` : ''] }, index))) })), Array.isArray(pre.missingResources) && pre.missingResources.length > 0 && (_jsxs("div", { children: [tr("缺失资源"), "\uFF1A", pre.missingResources.join(', ')] }))] })) })) : (_jsx("div", { className: "wf-muted", children: tr("尚无预审结果") })), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'run-pre-review', onClick: () => call('run-pre-review', {}), children: tr("重新预审") })] }), _jsxs(Section, { title: tr("人确认"), children: [confirmation !== undefined && confirmation !== null && (_jsxs("div", { className: "wf-readout", children: [String(confirmation.verdict ?? ''), " \u00B7 ", String(confirmation.confirmedAt ?? ''), confirmation.comment !== undefined ? ` · ${confirmation.comment}` : ''] })), _jsx("input", { className: "wf-input", value: comment, placeholder: tr("确认意见（可选）"), onChange: (e) => setComment(e.target.value) }), _jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: !canConfirm || busyAction === 'confirm-review', onClick: () => {
                                    call('confirm-review', { verdict: 'pass', comment: comment.trim() });
                                    setComment('');
                                }, children: tr("通过") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: !canConfirm || busyAction === 'confirm-review', onClick: () => {
                                    call('confirm-review', { verdict: 'revise', comment: comment.trim() });
                                    setComment('');
                                }, children: tr("打回") })] })] }), _jsx(Section, { title: tr("资源要求"), children: state?.resourceValues !== undefined || state?.resourceMissing !== undefined ? (_jsx("pre", { className: "wf-json", children: JSON.stringify({ values: state?.resourceValues, missing: state?.resourceMissing }, null, 2) })) : (_jsx("div", { className: "wf-muted", children: tr("无资源要求数据") })) }), _jsx(Section, { title: tr("评审轮次"), children: rounds.length > 0 ? (_jsx("ol", { className: "wf-timeline", children: rounds.map((round, index) => (_jsxs("li", { className: "wf-timeline__row", children: [_jsxs("span", { className: "wf-timeline__type", children: ["#", String(round.round ?? index + 1), " ", String(round.verdict ?? '')] }), _jsxs("span", { className: "wf-timeline__time", children: [String(round.targetNodeId ?? ''), " ", String(round.timestamp ?? '')] })] }, index))) })) : (_jsx("div", { className: "wf-muted", children: tr("尚无评审轮次") })) })] }));
}
export function InstanceNodeInspector({ node, state, events, busyAction, onAction }) {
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
    return (_jsxs("aside", { className: "wf-inspector", children: [_jsxs("header", { className: "wf-inspector__head", children: [_jsx("strong", { children: KIND_LABELS[kind] ?? kind }), _jsx("span", { className: `wf-nodestatus wf-nodestatus--${state?.status ?? 'pending'}`, children: state?.status ?? 'pending' })] }), _jsx(ReadonlyField, { label: "Label", value: d.label }), kind === 'note' && _jsx(ReadonlyField, { label: tr("备注"), value: d.text }), kind === 'trigger' && _jsx(ReadonlyField, { label: "Trigger text", value: d.text }), kind === 'schedule' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("任务文字（可选）"), value: d.text }), _jsx(ReadonlyField, { label: tr("定时 Cron（秒 分 时 日 月 周，支持 5/6 段）"), value: d.cron }), _jsx(ReadonlyField, { label: tr("时区"), value: d.timezone })] })), kind === 'agent' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("模型"), value: d.model === undefined || d.model === '' ? tr("官方默认（继承）") : d.model }), _jsx(ReadonlyField, { label: "system prompt", value: d.prompt, mono: true }), _jsx(ReadonlyField, { label: tr("运行超时（秒，留空=不限制）"), value: d.timeout }), _jsx(ReadonlyField, { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") })] })), kind === 'if' && _jsx(ReadonlyField, { label: "Condition", value: d.condition }), kind === 'switch' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("判断表达式（值）"), value: d.condition }), _jsx(ReadonlyField, { label: tr("Case（逗号分隔，对应右侧输出口）"), value: d.cases })] })), kind === 'output' && _jsx(ReadonlyField, { label: "Template", value: d.template }), kind === 'loop' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("循环方式"), value: (d.mode ?? 'items') === 'count' ? tr("固定次数 (count)") : tr("遍历数组 (items)") }), (d.mode ?? 'items') === 'count' ? (_jsx(ReadonlyField, { label: tr("次数"), value: d.count })) : (_jsx(ReadonlyField, { label: tr("数组表达式（用 result 表示上游结果）"), value: d.itemsExpr })), _jsx(ReadonlyField, { label: tr("次数上限 maxIters"), value: d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters }), _jsx(ReadonlyField, { label: tr("收集每轮结果成数组"), value: d.collect ?? false })] })), kind === 'while' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("继续条件（用 result 表示当前值）"), value: d.condition }), _jsx(ReadonlyField, { label: tr("次数上限 maxIters"), value: d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters }), _jsx(ReadonlyField, { label: tr("收集每轮结果成数组"), value: d.collect ?? false })] })), kind === 'listen' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("最小触发间隔（毫秒）"), value: d.minIntervalMs }), _jsx(ReadonlyField, { label: tr("语言类型"), value: "ESM JS" }), _jsx(ReadonlyField, { label: tr("监听脚本"), value: d.code, mono: true }), d.maxConcurrent !== undefined && d.maxConcurrent !== '' && (_jsx(ReadonlyField, { label: tr("实例并发上限"), value: d.maxConcurrent }))] })), kind === 'code' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("语言类型"), value: "ESM JS" }), _jsx(ReadonlyField, { label: tr("代码"), value: d.code, mono: true }), _jsx(ReadonlyField, { label: tr("运行超时（秒，留空=最长 10 分钟）"), value: d.timeout }), _jsx(ReadonlyField, { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") })] })), kind === 'chat' && (_jsxs(_Fragment, { children: ['systemPrompt' in raw && _jsx(ReadonlyField, { label: "system prompt", value: raw.systemPrompt, mono: true }), 'presetId' in raw && _jsx(ReadonlyField, { label: tr("预设"), value: raw.presetId }), _jsx(ChatSections, { state: state, nodeId: node.id, onAction: onAction, busyAction: busyAction })] })), kind === 'review' && (_jsxs(_Fragment, { children: ['prompt' in raw && _jsx(ReadonlyField, { label: tr("评审提示词"), value: raw.prompt, mono: true }), 'maxRounds' in raw && _jsx(ReadonlyField, { label: tr("最大返工轮数"), value: raw.maxRounds }), 'revertTargetNodeId' in raw && (_jsx(ReadonlyField, { label: tr("打回目标节点"), value: raw.revertTargetNodeId })), _jsx(ReviewSections, { state: state, nodeId: node.id, onAction: onAction, busyAction: busyAction })] })), kind !== 'note' && kind !== 'chat' && kind !== 'review' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("失败重试次数（0~5）"), value: d.retries === undefined || d.retries === '' ? '0' : d.retries }), _jsx(ReadonlyField, { label: tr("重试间隔（毫秒，0~10000）"), value: d.retryDelayMs === undefined || d.retryDelayMs === '' ? '0' : d.retryDelayMs })] })), state !== undefined && (_jsxs(Section, { title: tr("运行结果"), children: [state.lastRunId !== undefined && state.lastRunId !== '' && (_jsx(ReadonlyField, { label: tr("关联执行记录"), value: state.lastRunId })), runLoading && _jsx("div", { className: "wf-muted", children: tr("加载运行结果…") }), runNode !== null && (_jsxs(_Fragment, { children: [runNode.status !== 'ok' && (_jsx(ReadonlyField, { label: tr("节点状态"), value: runNode.status === 'error' ? tr("失败") : tr("跳过") })), runNode.output !== undefined && (_jsx(ReadonlyField, { label: tr("输出 Output"), value: outputText(runNode.output), mono: true })), logs.length > 0 && _jsx(ReadonlyField, { label: tr("日志 Logs"), value: logs.join('\n'), mono: true }), runNode.attempts !== undefined && runNode.attempts.length > 0 && (_jsx(ReadonlyField, { label: tr("重试历史"), value: runNode.attempts
                                    .map((attempt) => tr('第 {attempt} 次 · {status} · {ms}ms{error}', {
                                    attempt: attempt.attempt,
                                    status: attempt.status === 'ok' ? tr('成功') : tr('失败'),
                                    ms: attempt.ms,
                                    error: attempt.error !== undefined && attempt.error !== '' ? ` · ${attempt.error}` : '',
                                }))
                                    .join('\n'), mono: true }))] })), errorText !== '' && _jsx(ReadonlyField, { label: tr("错误 Error"), value: errorText, mono: true }), !runLoading &&
                        state.lastRunId === undefined &&
                        state.error === undefined &&
                        state.status !== 'pending' && _jsx("div", { className: "wf-muted", children: tr("无关联运行结果") })] })), nodeEvents.length > 0 && (_jsx(Section, { title: tr("节点事件"), children: _jsx("ol", { className: "wf-timeline", children: nodeEvents
                        .slice()
                        .reverse()
                        .map((event) => (_jsxs("li", { className: "wf-timeline__row", children: [_jsx("span", { className: "wf-timeline__time", children: event.at }), _jsx("span", { className: "wf-timeline__type", children: event.type })] }, event.seq))) }) })), _jsx(ReadonlyField, { label: "Notes", value: d.notes })] }));
}
