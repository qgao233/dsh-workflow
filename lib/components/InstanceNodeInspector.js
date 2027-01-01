import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Node inspector for the instance canvas.
 *
 * Mirrors the workflow canvas Inspector per node kind, shows the instance run
 * result, and — for `chat` / `review` nodes — the review-gate workbench:
 * conversations (new / existing / summary selection), blueprint confirm &
 * history, structured resource requirements, pre-review, human confirmation,
 * full review rounds and the effective preset snapshot.
 *
 * @module components/InstanceNodeInspector
 */
import { useEffect, useState } from 'react';
import { maskResourceValue, reviewRequiredResources, upstreamChatCandidates, } from '../reviewCatalog.js';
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
/** Latest frozen blueprint of a chat node, falling back to history during a pending revision. */
function frozenBlueprintOfClient(instance, chatNodeId) {
    if (instance === undefined || chatNodeId === undefined)
        return undefined;
    const state = instance.nodeStates[chatNodeId];
    const current = state?.blueprint;
    if (current !== undefined && current !== null && current.status === 'frozen')
        return current;
    const history = (state?.blueprintHistory ?? []);
    for (let index = history.length - 1; index >= 0; index -= 1) {
        const item = history[index];
        if (item !== undefined && item.status === 'frozen')
            return item;
    }
    return undefined;
}
function ConversationsSection({ instance, state, nodeId, onAction, onSessionAction, busyAction, children, }) {
    const [sessions, setSessions] = useState([]);
    const [attachId, setAttachId] = useState('');
    const [attachError, setAttachError] = useState('');
    const [mismatch, setMismatch] = useState(null);
    const [loadingSessions, setLoadingSessions] = useState(false);
    const conversations = state?.conversations ?? [];
    const call = (action, payload = {}) => {
        void onAction?.(action, { ...payload, nodeId });
    };
    const loadSessions = async () => {
        if (instance === undefined)
            return;
        setLoadingSessions(true);
        try {
            const res = await fetch('/dsh-workflow/instances/action', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ instanceId: instance.id, action: 'list-sessions', nodeId, payload: {} }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || data.ok !== true)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            setSessions(Array.isArray(data.sessions) ? data.sessions : []);
            setAttachError('');
        }
        catch (err) {
            setAttachError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoadingSessions(false);
        }
    };
    useEffect(() => {
        void loadSessions();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instance?.id, nodeId, instance?.revision, conversations.length]);
    const attach = async (allowBaseOnly) => {
        if (attachId === '')
            return;
        setAttachError('');
        setMismatch(null);
        const result = onSessionAction !== undefined
            ? await onSessionAction('attach-conversation', {
                nodeId,
                sessionId: attachId,
                ...(allowBaseOnly ? { allowBaseOnly: true } : {}),
            })
            : (await onAction?.('attach-conversation', {
                nodeId,
                sessionId: attachId,
                ...(allowBaseOnly ? { allowBaseOnly: true } : {}),
            }))
                ? { ok: true }
                : { ok: false, error: tr("绑定失败") };
        if (!result.ok) {
            if (result.code === 'preset-mismatch')
                setMismatch(result.error ?? tr("当前会话预设与节点宿主组成覆盖不一致"));
            else
                setAttachError(result.error ?? tr("绑定失败"));
            return;
        }
        setAttachId('');
    };
    const available = sessions.filter((session) => !conversations.some((conv) => conv.sessionId === session.sessionId));
    const boundId = state?.activeConversationId ?? undefined;
    return (_jsxs(Section, { title: tr("会话"), children: [conversations.length > 0 ? (_jsx("ul", { className: "wf-workbench__list", children: conversations.map((conv) => (_jsxs("li", { children: [_jsxs("div", { children: [conv.title, " \u00B7 ", conv.presetId, " \u00B7 ", conv.sessionId, boundId === conv.sessionId ? ' · ' + tr("当前") : '', conv.source === 'existing' ? ' · ' + tr("已有会话") : '', conv.presetApplied === 'base-only' && (_jsx("span", { className: "wf-badge wf-badge--warn", children: tr("未应用节点宿主组成覆盖") }))] }), _jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction !== '', onClick: () => call('select-conversation', { sessionId: conv.sessionId }), children: tr("设为当前") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction !== '', onClick: () => call('update-conversation', { sessionId: conv.sessionId, includeInSummary: conv.includeInSummary === false }), children: conv.includeInSummary === false ? tr("参与汇总") : tr("仅记录") }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", disabled: busyAction !== '', onClick: () => call('remove-conversation', { sessionId: conv.sessionId }), children: tr("移除") })] })] }, conv.sessionId))) })) : (_jsx("div", { className: "wf-muted", children: tr("尚无绑定会话") })), _jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'add-conversation', onClick: () => call('add-conversation', {}), children: tr("新建会话") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: loadingSessions, onClick: () => void loadSessions(), children: translateRefresh(loadingSessions) })] }), _jsxs("div", { className: "wf-btnrow wf-attach-row", children: [_jsxs("select", { className: "wf-select", value: attachId, "aria-label": tr("选择已有会话"), onChange: (e) => {
                            setAttachId(e.target.value);
                            setMismatch(null);
                            setAttachError('');
                        }, children: [_jsx("option", { value: "", children: tr("选择已有会话…") }), available.map((session) => (_jsxs("option", { value: session.sessionId, children: [session.title, " \u00B7 ", session.presetId ?? tr("未记录预设"), " \u00B7 ", session.sessionId] }, session.sessionId)))] }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: attachId === '' || busyAction === 'attach-conversation', onClick: () => void attach(false), children: tr("绑定已有会话") })] }), attachError !== '' && _jsx("div", { className: "wf-apperror", children: attachError }), mismatch !== null && (_jsxs("div", { className: "wf-mismatch", children: [_jsx("div", { className: "wf-muted", children: mismatch }), _jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs wf-btn--primary", onClick: () => {
                                    call('add-conversation', {});
                                    setMismatch(null);
                                }, children: tr("新建会话并应用当前覆盖") }), _jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => void attach(true), children: tr("继续使用该会话（不应用提示词/skills/tools 覆盖）") }), _jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => setMismatch(null), children: tr("取消") })] })] })), children] }));
}
function translateRefresh(loading) {
    return loading ? tr("加载中…") : tr("刷新已有会话");
}
/** Chat-node sections: conversations, blueprint confirm/history, feedback. */
function ChatSections({ instance, node, state, onAction, onSessionAction, busyAction, }) {
    const nodeId = node.id;
    const call = (action, payload = {}) => {
        void onAction?.(action, { ...payload, nodeId });
    };
    const blueprint = state?.blueprint;
    const history = (state?.blueprintHistory ?? []);
    const canSubmit = state?.status === 'working' || state?.status === 'changes_requested';
    return (_jsxs(_Fragment, { children: [_jsx(ConversationsSection, { instance: instance, state: state, nodeId: nodeId, onAction: onAction, onSessionAction: onSessionAction, busyAction: busyAction, children: _jsx("button", { className: "wf-btn wf-btn--xs", disabled: !canSubmit || busyAction === 'submit-review', onClick: () => call('submit-review', {}), children: tr("提交评审") }) }), _jsxs(Section, { title: tr("蓝图"), children: [blueprint !== undefined && blueprint !== null ? (_jsxs("div", { className: "wf-readout", children: [_jsxs("div", { children: ["revision ", String(blueprint.revision ?? '—'), " \u00B7 ", String(blueprint.status ?? ''), blueprint.templateId !== undefined ? ` · ${blueprint.templateId}` : '', blueprint.source !== undefined ? ` · ${blueprint.source}` : ''] }), Array.isArray(blueprint.ends) && (_jsx("ul", { className: "wf-workbench__list", children: blueprint.ends.map((end, index) => (_jsxs("li", { children: [end.role, " \u00B7 ", end.framework] }, `${end.id ?? index}`))) })), Array.isArray(blueprint.resources) && blueprint.resources.length > 0 && (_jsxs("details", { children: [_jsxs("summary", { children: [tr("资源清单"), "\uFF08", blueprint.resources.length, "\uFF09"] }), _jsx("ul", { className: "wf-workbench__list", children: blueprint.resources.map((res, index) => (_jsxs("li", { children: [res.key, " \u00B7 ", res.label, res.required === true ? ` · ${tr("必填")}` : ''] }, res.key ?? index))) })] })), blueprint.confirmedAt !== undefined && blueprint.confirmedAt !== '' && (_jsxs("div", { className: "wf-muted", children: [tr("确认时间"), "\uFF1A", blueprint.confirmedAt, blueprint.messageRef !== undefined ? ` · ${blueprint.messageRef}` : ''] })), blueprint.changeNote !== undefined && blueprint.changeNote !== '' && _jsx("div", { className: "wf-muted", children: blueprint.changeNote }), blueprint.status === 'pending_confirmation' && (_jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'confirm-blueprint', onClick: () => call('confirm-blueprint', { decision: 'confirm' }), children: tr("确认蓝图") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'confirm-blueprint', onClick: () => call('confirm-blueprint', { decision: 'request-changes' }), children: tr("要求修改") })] }))] })) : (_jsx("div", { className: "wf-muted", children: tr("尚无蓝图数据") })), history.length > 0 && (_jsxs("details", { className: "wf-inspector__details", children: [_jsxs("summary", { children: [tr("历史版本"), "\uFF08", history.length, "\uFF09"] }), _jsx("ol", { className: "wf-timeline", children: history.map((item, index) => (_jsxs("li", { className: "wf-timeline__row", children: [_jsxs("span", { className: "wf-timeline__type", children: ["revision ", String(item.revision ?? '—'), " \u00B7 ", String(item.status ?? ''), " \u00B7 ", String(item.source ?? '')] }), _jsxs("span", { className: "wf-timeline__time", children: [String(item.confirmedAt ?? ''), item.messageRef !== undefined ? ` · ${item.messageRef}` : ''] })] }, index))) })] }))] }), state?.feedback !== undefined && (_jsx(Section, { title: tr("反馈"), children: _jsx("div", { className: "wf-readout", children: state.feedback }) }))] }));
}
function ResourceRequirements({ defs, state, events, nodeId, onAction, busyAction, }) {
    const [values, setValues] = useState({});
    const stored = state?.resourceValues ?? {};
    const provided = defs.filter((def) => {
        const value = stored[def.key];
        return value !== undefined && value.trim() !== '' && value !== 'secretRef:';
    });
    const missing = defs
        .filter((def) => def.required === true)
        .filter((def) => !provided.some((item) => item.key === def.key))
        .map((def) => def.key);
    const resourceEvents = events.filter((event) => event.nodeId === nodeId && event.type === 'resource/provided');
    const submit = async () => {
        const payload = {};
        for (const def of defs) {
            const raw = values[def.key];
            if (raw === undefined || raw.trim() === '')
                continue;
            payload[def.key] = raw.trim();
        }
        if (Object.keys(payload).length === 0)
            return;
        const ok = await onAction?.('provide-resources', { nodeId, values: payload });
        if (ok === true)
            setValues({});
    };
    if (defs.length === 0) {
        return _jsx("div", { className: "wf-muted", children: tr("无资源要求数据") });
    }
    return (_jsxs("div", { className: "wf-resources", children: [_jsxs("div", { className: "wf-muted", children: [tr("已提供 {provided}/{total}", { provided: provided.length, total: defs.length }), missing.length > 0 && ` · ${tr("缺失")}：${missing.join(', ')}`] }), defs.map((def) => {
                const current = stored[def.key];
                return (_jsxs("label", { className: "wf-field", children: [_jsxs("span", { children: [def.label, "\uFF08", def.key, "\uFF09", def.required === true ? ` · ${tr("必填")}` : ` · ${tr("可选")}`, current !== undefined && current !== '' && _jsx("span", { className: "wf-badge", children: tr("已提供") })] }), def.kind === 'choice' && def.options !== undefined && def.options.length > 0 ? (_jsxs("select", { className: "wf-select", value: values[def.key] ?? '', onChange: (e) => setValues({ ...values, [def.key]: e.target.value }), children: [_jsx("option", { value: "", children: tr("请选择") }), def.options.map((option) => (_jsx("option", { value: option, children: option }, option)))] })) : (_jsx("input", { className: "wf-input wf-preset-field__control", type: def.kind === 'url' ? 'url' : 'text', value: values[def.key] ?? '', placeholder: def.kind === 'secret-ref' ? tr("密钥引用（如 vault://... 或环境变量名）") : (def.placeholder ?? tr("填写值")), onChange: (e) => setValues({ ...values, [def.key]: e.target.value }) })), def.description !== undefined && _jsx("small", { className: "wf-muted", children: def.description }), current !== undefined && current !== '' && (_jsxs("small", { className: "wf-muted", children: [tr("当前值"), "\uFF1A", maskResourceValue(def, current)] }))] }, def.key));
            }), _jsx("div", { className: "wf-btnrow", children: _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'provide-resources' || Object.keys(values).length === 0, onClick: () => void submit(), children: tr("保存资源") }) }), resourceEvents.length > 0 && (_jsxs("details", { className: "wf-inspector__details", children: [_jsxs("summary", { children: [tr("资源修改记录"), "\uFF08", resourceEvents.length, "\uFF09"] }), _jsx("ol", { className: "wf-timeline", children: resourceEvents.map((event) => (_jsxs("li", { className: "wf-timeline__row", children: [_jsx("span", { className: "wf-timeline__time", children: event.at }), _jsx("span", { className: "wf-timeline__type", children: JSON.stringify(event.data ?? {}) })] }, event.seq))) })] }))] }));
}
/** Review-node sections: conversations, pre-review, confirmation, resources, rounds. */
function ReviewSections({ instance, node, state, events, onAction, onSessionAction, busyAction, }) {
    const nodeId = node.id;
    const [comment, setComment] = useState('');
    const call = (action, payload = {}) => {
        void onAction?.(action, { ...payload, nodeId });
    };
    const pre = state?.preReview;
    const confirmation = state?.confirmation;
    const rounds = (state?.rounds ?? []);
    const canConfirm = state?.status === 'in_review' && pre !== undefined && pre.error === undefined;
    const snapshot = instance?.definitionSnapshot;
    const candidates = snapshot === undefined
        ? []
        : upstreamChatCandidates({
            nodes: snapshot.nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
            edges: snapshot.edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
        }, nodeId);
    const upstreamId = candidates[0]?.id;
    const upstreamBlueprint = frozenBlueprintOfClient(instance, upstreamId);
    const defs = reviewRequiredResources({ data: node.data }, upstreamBlueprint);
    const effective = state?.effectivePresetConfig;
    return (_jsxs(_Fragment, { children: [_jsx(ConversationsSection, { instance: instance, state: state, nodeId: nodeId, onAction: onAction, onSessionAction: onSessionAction, busyAction: busyAction }), _jsxs(Section, { title: tr("预审结果"), children: [pre !== undefined ? (_jsx("div", { className: "wf-readout", children: pre.error !== undefined ? (_jsxs("div", { children: ["\u9884\u5BA1\u5931\u8D25\uFF1A", pre.error] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { children: [String(pre.verdict ?? ''), " \u00B7 ", String(pre.summary ?? '')] }), Array.isArray(pre.issues) && pre.issues.length > 0 && (_jsx("ul", { className: "wf-workbench__list", children: pre.issues.map((issue, index) => (_jsxs("li", { children: ["[", issue.severity, "] ", issue.category, ": ", issue.detail, issue.suggestion !== undefined ? `（${issue.suggestion}）` : ''] }, index))) })), Array.isArray(pre.missingResources) && pre.missingResources.length > 0 && (_jsxs("div", { children: [tr("缺失资源"), "\uFF1A", pre.missingResources.join(', ')] }))] })) })) : (_jsx("div", { className: "wf-muted", children: tr("尚无预审结果") })), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: busyAction === 'run-pre-review', onClick: () => call('run-pre-review', {}), children: tr("重新预审") })] }), _jsxs(Section, { title: tr("人确认"), children: [confirmation !== undefined && confirmation !== null && (_jsxs("div", { className: "wf-readout", children: [String(confirmation.verdict ?? ''), " \u00B7 ", String(confirmation.confirmedAt ?? ''), confirmation.comment !== undefined ? ` · ${confirmation.comment}` : ''] })), _jsx("input", { className: "wf-input", value: comment, placeholder: tr("确认意见（可选）"), onChange: (e) => setComment(e.target.value) }), _jsxs("div", { className: "wf-btnrow", children: [_jsx("button", { className: "wf-btn wf-btn--xs", disabled: !canConfirm || busyAction === 'confirm-review', onClick: () => {
                                    call('confirm-review', { verdict: 'pass', comment: comment.trim() });
                                    setComment('');
                                }, children: tr("通过") }), _jsx("button", { className: "wf-btn wf-btn--xs", disabled: !canConfirm || busyAction === 'confirm-review', onClick: () => {
                                    call('confirm-review', { verdict: 'revise', comment: comment.trim() });
                                    setComment('');
                                }, children: tr("打回") })] })] }), _jsx(Section, { title: tr("资源要求"), children: _jsx(ResourceRequirements, { defs: defs, state: state, events: events, nodeId: nodeId, onAction: onAction, busyAction: busyAction }) }), _jsx(Section, { title: tr("评审轮次"), children: rounds.length > 0 ? (_jsx("ol", { className: "wf-timeline", children: rounds.map((round, index) => {
                        const roundPre = round.preReview ?? {};
                        const roundConfirm = round.confirmation ?? {};
                        return (_jsx("li", { className: "wf-timeline__row wf-round-row", children: _jsxs("details", { children: [_jsxs("summary", { children: ["#", String(round.round ?? index + 1), " \u00B7 ", String(roundConfirm.verdict ?? roundPre.verdict ?? ''), " \u00B7 ", String(round.targetNodeId ?? ''), " \u00B7 ", String(round.timestamp ?? '')] }), _jsxs("div", { className: "wf-readout", children: [roundPre.summary !== undefined && _jsxs("div", { children: [tr("预审摘要"), "\uFF1A", roundPre.summary] }), Array.isArray(roundPre.issues) && roundPre.issues.length > 0 && (_jsxs("details", { children: [_jsxs("summary", { children: [tr("预审问题"), "\uFF08", roundPre.issues.length, "\uFF09"] }), _jsx("ul", { className: "wf-workbench__list", children: roundPre.issues.map((issue, issueIndex) => (_jsxs("li", { children: ["[", issue.severity, "] ", issue.category, ": ", issue.detail, issue.suggestion !== undefined ? `（${issue.suggestion}）` : ''] }, issueIndex))) })] })), roundConfirm.verdict !== undefined && (_jsxs("div", { children: [tr("人确认"), "\uFF1A", roundConfirm.verdict, " \u00B7 ", String(roundConfirm.confirmedAt ?? ''), roundConfirm.comment !== undefined ? ` · ${roundConfirm.comment}` : ''] })), round.blueprintRevision !== undefined && round.blueprintRevision !== null && (_jsxs("div", { children: [tr("评审依据蓝图版本"), "\uFF1Arevision ", String(round.blueprintRevision)] })), round.feedback !== undefined && round.feedback !== '' && (_jsxs("details", { children: [_jsx("summary", { children: tr("注入的反馈") }), _jsx("pre", { className: "wf-json", children: round.feedback })] })), Array.isArray(round.sessions) && round.sessions.length > 0 && (_jsxs("div", { children: [tr("反馈目标会话"), "\uFF1A", round.sessions.join(', ')] })), _jsxs("details", { className: "wf-inspector__details", children: [_jsx("summary", { children: tr("查看本轮 JSON") }), _jsx("pre", { className: "wf-json", children: JSON.stringify(round, null, 2) })] })] })] }) }, index));
                    }) })) : (_jsx("div", { className: "wf-muted", children: tr("尚无评审轮次") })) }), effective?.stageKey !== undefined && effective.stageKey !== '' && (_jsxs("div", { className: "wf-muted", children: [tr("本次评审使用的阶段"), "\uFF1A", effective.stageKey] }))] }));
}
export function InstanceNodeInspector({ instance, node, state, events, busyAction, onAction, onSessionAction }) {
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
    const logs = runNode?.logs ?? state?.logs ?? [];
    return (_jsxs("aside", { className: "wf-inspector", children: [_jsxs("header", { className: "wf-inspector__head", children: [_jsx("strong", { children: KIND_LABELS[kind] ?? kind }), _jsx("span", { className: `wf-nodestatus wf-nodestatus--${state?.status ?? 'pending'}`, children: state?.status ?? 'pending' })] }), _jsx(ReadonlyField, { label: "Label", value: d.label }), kind === 'note' && _jsx(ReadonlyField, { label: tr("备注"), value: d.text }), kind === 'trigger' && _jsx(ReadonlyField, { label: "Trigger text", value: d.text }), kind === 'schedule' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("任务文字（可选）"), value: d.text }), _jsx(ReadonlyField, { label: tr("定时 Cron（秒 分 时 日 月 周，支持 5/6 段）"), value: d.cron }), _jsx(ReadonlyField, { label: tr("时区"), value: d.timezone })] })), kind === 'agent' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("模型"), value: d.model === undefined || d.model === '' ? tr("官方默认（继承）") : d.model }), _jsx(ReadonlyField, { label: "system prompt", value: d.prompt, mono: true }), _jsx(ReadonlyField, { label: tr("运行超时（秒，留空=不限制）"), value: d.timeout }), _jsx(ReadonlyField, { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") })] })), kind === 'if' && _jsx(ReadonlyField, { label: "Condition", value: d.condition }), kind === 'switch' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("判断表达式（值）"), value: d.condition }), _jsx(ReadonlyField, { label: tr("Case（逗号分隔，对应右侧输出口）"), value: d.cases })] })), kind === 'output' && _jsx(ReadonlyField, { label: "Template", value: d.template }), kind === 'loop' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("循环方式"), value: (d.mode ?? 'items') === 'count' ? tr("固定次数 (count)") : tr("遍历数组 (items)") }), (d.mode ?? 'items') === 'count' ? (_jsx(ReadonlyField, { label: tr("次数"), value: d.count })) : (_jsx(ReadonlyField, { label: tr("数组表达式（用 result 表示上游结果）"), value: d.itemsExpr })), _jsx(ReadonlyField, { label: tr("次数上限 maxIters"), value: d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters }), _jsx(ReadonlyField, { label: tr("收集每轮结果成数组"), value: d.collect ?? false })] })), kind === 'while' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("继续条件（用 result 表示当前值）"), value: d.condition }), _jsx(ReadonlyField, { label: tr("次数上限 maxIters"), value: d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters }), _jsx(ReadonlyField, { label: tr("收集每轮结果成数组"), value: d.collect ?? false })] })), kind === 'listen' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("最小触发间隔（毫秒）"), value: d.minIntervalMs }), _jsx(ReadonlyField, { label: tr("语言类型"), value: "ESM JS" }), _jsx(ReadonlyField, { label: tr("监听脚本"), value: d.code, mono: true }), d.maxConcurrent !== undefined && d.maxConcurrent !== '' && (_jsx(ReadonlyField, { label: tr("实例并发上限"), value: d.maxConcurrent }))] })), kind === 'code' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("语言类型"), value: "ESM JS" }), _jsx(ReadonlyField, { label: tr("代码"), value: d.code, mono: true }), _jsx(ReadonlyField, { label: tr("运行超时（秒，留空=最长 10 分钟）"), value: d.timeout }), _jsx(ReadonlyField, { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") })] })), kind === 'chat' && (_jsxs(_Fragment, { children: ['systemPrompt' in raw && _jsx(ReadonlyField, { label: "system prompt", value: raw.systemPrompt, mono: true }), _jsx(ReadonlyField, { label: tr("预设"), value: raw.presetId ?? tr("开发者模式") }), 'stageKey' in raw && _jsx(ReadonlyField, { label: tr("阶段"), value: raw.stageKey }), 'presetOverrides' in raw && _jsx(ReadonlyField, { label: tr("预设默认项覆盖"), value: raw.presetOverrides, mono: true }), _jsx(ChatSections, { instance: instance, node: node, state: state, onAction: onAction, onSessionAction: onSessionAction, busyAction: busyAction })] })), kind === 'review' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("预设"), value: raw.presetId ?? tr("开发者模式") }), 'stageKey' in raw && _jsx(ReadonlyField, { label: tr("阶段"), value: raw.stageKey }), 'prompt' in raw && _jsx(ReadonlyField, { label: tr("评审提示词"), value: raw.prompt, mono: true }), 'maxRounds' in raw && _jsx(ReadonlyField, { label: tr("最大返工轮数"), value: raw.maxRounds }), 'revertTargetNodeId' in raw && (_jsx(ReadonlyField, { label: tr("打回目标节点"), value: raw.revertTargetNodeId })), _jsx(ReviewSections, { instance: instance, node: node, state: state, events: events, onAction: onAction, onSessionAction: onSessionAction, busyAction: busyAction })] })), (state?.derivedPresetId !== undefined || state?.effectivePresetConfig !== undefined) && (_jsxs(Section, { title: tr("生效预设快照"), children: [state?.derivedPresetId !== undefined && _jsx(ReadonlyField, { label: tr("派生预设"), value: state.derivedPresetId }), state?.effectivePresetConfig !== undefined && (_jsxs("details", { className: "wf-inspector__details", children: [_jsx("summary", { children: tr("查看生效预设配置") }), _jsx("pre", { className: "wf-json", children: JSON.stringify(state.effectivePresetConfig, null, 2) })] }))] })), kind !== 'note' && kind !== 'chat' && kind !== 'review' && (_jsxs(_Fragment, { children: [_jsx(ReadonlyField, { label: tr("失败重试次数（0~5）"), value: d.retries === undefined || d.retries === '' ? '0' : d.retries }), _jsx(ReadonlyField, { label: tr("重试间隔（毫秒，0~10000）"), value: d.retryDelayMs === undefined || d.retryDelayMs === '' ? '0' : d.retryDelayMs })] })), state !== undefined && (_jsxs(Section, { title: tr("运行结果"), children: [state.lastRunId !== undefined && state.lastRunId !== '' && (_jsx(ReadonlyField, { label: tr("关联执行记录"), value: state.lastRunId })), state.output !== undefined && _jsx(ReadonlyField, { label: tr("输出 Output"), value: outputText(state.output), mono: true }), state.durationMs !== undefined && _jsx(ReadonlyField, { label: tr("耗时"), value: `${state.durationMs}ms` }), runLoading && _jsx("div", { className: "wf-muted", children: tr("加载运行结果…") }), runNode !== null && (_jsxs(_Fragment, { children: [runNode.status !== 'ok' && (_jsx(ReadonlyField, { label: tr("节点状态"), value: runNode.status === 'error' ? tr("失败") : tr("跳过") })), runNode.output !== undefined && (_jsx(ReadonlyField, { label: tr("输出 Output"), value: outputText(runNode.output), mono: true })), runNode.logs !== undefined && runNode.logs.length > 0 && _jsx(ReadonlyField, { label: tr("日志 Logs"), value: runNode.logs.join('\n'), mono: true }), runNode.attempts !== undefined && runNode.attempts.length > 0 && (_jsx(ReadonlyField, { label: tr("重试历史"), value: runNode.attempts
                                    .map((attempt) => tr('第 {attempt} 次 · {status} · {ms}ms{error}', {
                                    attempt: attempt.attempt,
                                    status: attempt.status === 'ok' ? tr('成功') : tr('失败'),
                                    ms: attempt.ms,
                                    error: attempt.error !== undefined && attempt.error !== '' ? ` · ${attempt.error}` : '',
                                }))
                                    .join('\n'), mono: true }))] })), logs.length > 0 && _jsx(ReadonlyField, { label: tr("日志 Logs"), value: logs.join('\n'), mono: true }), errorText !== '' && _jsx(ReadonlyField, { label: tr("错误 Error"), value: errorText, mono: true }), !runLoading &&
                        state.lastRunId === undefined &&
                        state.error === undefined &&
                        state.output === undefined &&
                        state.status !== 'pending' && _jsx("div", { className: "wf-muted", children: tr("无关联运行结果") })] })), nodeEvents.length > 0 && (_jsx(Section, { title: tr("节点事件"), children: _jsx("ol", { className: "wf-timeline", children: nodeEvents
                        .slice()
                        .reverse()
                        .map((event) => (_jsxs("li", { className: "wf-timeline__row", children: [_jsx("span", { className: "wf-timeline__time", children: event.at }), _jsx("span", { className: "wf-timeline__type", children: event.type })] }, event.seq))) }) })), _jsx(ReadonlyField, { label: "Notes", value: d.notes })] }));
}
