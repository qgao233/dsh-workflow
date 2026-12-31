import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Toolbar — add nodes, run/export the workflow.
 *
 * `Run` walks the compiled step list in order and executes each node kind:
 * agent/code nodes hit the host routes; output/condition nodes are evaluated
 * locally. Results flow downstream through a `lastOutput` variable (the most
 * recent agent/code output), available to output (`{{result}}`) and condition
 * nodes.
 *
 * @module components/Toolbar
 */
import { useEffect, useState } from 'react';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { useWorkspaceStore } from '../store/workspaces.js';
import { LaunchInstanceDialog } from './LaunchInstanceDialog.js';
import { WorkspacePicker } from './WorkspacePicker.js';
import { dialogAlert, dialogConfirm, dialogPrompt } from './Dialog.js';
const now = () => new Date().toLocaleTimeString();
/** Parse a per-node retry setting: missing/invalid/<=0 means "no retries". */
const retryCount = (raw, max) => {
    const value = parseInt(raw ?? '', 10);
    return Number.isFinite(value) && value > 0 ? Math.min(max, value) : 0;
};
/** Substitute `{{key}}` placeholders in an output template. */
function renderTemplate(template, vars) {
    return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key) => {
        const v = vars[key];
        return v === undefined ? match : typeof v === 'object' ? JSON.stringify(v) : String(v);
    });
}
/** Evaluate an expression against a `result` variable (best-effort). */
function evalExpr(expr, vars) {
    try {
        // eslint-disable-next-line no-new-func
        return new Function('result', `"use strict"; return (${expr});`)(vars.result);
    }
    catch {
        return undefined;
    }
}
/** Evaluate a condition expression to a boolean against a `result` variable. */
function evalCondition(expr, vars) {
    return Boolean(evalExpr(expr, vars));
}
/** Parse a route response as JSON, falling back to a readable text error. */
async function parseResponse(res) {
    try {
        return (await res.json());
    }
    catch {
        const text = await res.text().catch(() => '');
        return { ok: false, error: `HTTP ${res.status} - ${text.slice(0, 200)}` };
    }
}
export function Toolbar({ onExitNodeMode }) {
    const updateNodeData = useCanvasStore((s) => s.updateNodeData);
    const workflowName = useCanvasStore((s) => s.workflowName);
    const setWorkflowName = useCanvasStore((s) => s.setWorkflowName);
    const executionWorkspaceId = useCanvasStore((s) => s.executionWorkspaceId);
    const setExecutionWorkspace = useCanvasStore((s) => s.setExecutionWorkspace);
    const viewingRun = useCanvasStore((s) => s.viewingRun);
    const workspaces = useWorkspaceStore((s) => s.options);
    const workspaceError = useWorkspaceStore((s) => s.error);
    const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);
    const nodeCardsCollapsed = useCanvasStore((s) => s.nodeCardsCollapsed);
    const toggleNodeCardsCollapsed = useCanvasStore((s) => s.toggleNodeCardsCollapsed);
    const workflowSource = useCanvasStore((s) => s.workflowSource);
    const [saving, setSaving] = useState(false);
    const [savedAt, setSavedAt] = useState('');
    const [launch, setLaunch] = useState(null);
    useEffect(() => {
        void fetchWorkspaces();
    }, [fetchWorkspaces]);
    /** Local trial/debug run: runs nodes on this canvas without creating an instance or run record. */
    const onRun = async () => {
        const store = useCanvasStore.getState();
        const nodes = store.nodes;
        const edges = store.edges;
        if (nodes.length === 0) {
            await dialogAlert(tr("工作流为空"), { detail: tr("当前画布中没有可执行的节点。") });
            return;
        }
        // Agent nodes need a Workspace: that is what decides which runner session
        // (directory + sandbox boundary) the child belongs to. Auto-pick the
        // plugin default / first workspace before giving up.
        if (nodes.some((n) => n.data.kind === 'agent')) {
            const selected = await useWorkspaceStore.getState().ensureSelected();
            if (selected === null) {
                await dialogAlert(tr("没有可用的工作区"), {
                    detail: tr("请先在侧边栏添加一个工作区，再试运行子智能体节点。"),
                });
                return;
            }
        }
        const trialStartedAt = new Date().toISOString();
        const trialStartedMs = performance.now();
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const edgesFrom = (id) => edges.filter((e) => e.source === id);
        // Reset every node to a neutral (gray) border first.
        store.clearActiveEdges();
        for (const n of nodes)
            updateNodeData(n.id, { lastRun: undefined });
        let startIds = nodes
            .filter((n) => n.data.kind === 'trigger' || n.data.kind === 'schedule' || n.data.kind === 'listen')
            .map((n) => n.id);
        if (startIds.length === 0)
            startIds = nodes.map((n) => n.id);
        const visited = new Set();
        let ran = false;
        let budget = 0;
        // Run a single loop/while body iteration by walking from `iterateId`. The
        // body walk terminates (returns) the moment control flows back to `loopId`
        // via the `back` edge, so each iteration is a self-contained sub-walk.
        const runLoopBody = async (iterateId, loopId, input) => {
            if (!iterateId)
                return input;
            // Each iteration gets a FRESH clone of the outer visited (which does not
            // include body nodes), so body nodes re-run every time. The clone is what
            // executeNode mutates; the outer `visited` stays clean. executeNode's
            // `stopAt=loopId` ends the sub-walk the moment control flows back to the
            // loop node (the `back` edge), which is the iteration's terminal value.
            const bodyVisited = new Set(visited);
            return await executeNode(iterateId, input, bodyVisited, loopId);
        };
        // Execute ONE node. Returns the value flowing out of it. When `stopAt` is
        // supplied, reaching that id (the loop/while node) ends a body sub-walk.
        const executeNode = async (id, input, ctxVisited, stopAt) => {
            if (!byId.has(id))
                return input;
            if (id === stopAt)
                return input;
            if (ctxVisited.has(id))
                return input;
            ctxVisited.add(id);
            ran = true;
            budget += 1;
            if (budget > 100_000)
                throw new Error(tr("超过运行步数上限（可能死循环）"));
            const n = byId.get(id);
            const d = n.data;
            const t0 = performance.now();
            const dur = () => Math.round(performance.now() - t0);
            const setVal = (patch) => updateNodeData(id, { lastRun: { input, logs: [], ...patch, at: now(), duration: dur() } });
            const fail = (err) => updateNodeData(id, { lastRun: { input, logs: [], error: err instanceof Error ? err.message : String(err), at: now(), duration: dur() } });
            // Non-branch fan-out: follow every outgoing edge; the value that flows
            // back to the loop boundary (stopAt) is what the last executed downstream
            // node produced, so loop/while see the branch's end value, not the first.
            const fanOut = async (value) => {
                let last = value;
                for (const e of edgesFrom(id)) {
                    store.markEdgeActive(e.id);
                    last = await executeNode(e.target, value, ctxVisited, stopAt);
                }
                return last;
            };
            try {
                if (d.kind === 'trigger' || d.kind === 'schedule' || d.kind === 'listen') {
                    const value = d.text ?? '';
                    setVal({ value });
                    return await fanOut(value);
                }
                else if (d.kind === 'code') {
                    setVal({ running: true });
                    const onError = d.onError === 'continue' ? 'continue' : 'stop';
                    const retries = retryCount(d.retries, 5);
                    const delayMs = retryCount(d.retryDelayMs, 10_000);
                    const attempts = [];
                    let nodeError;
                    let val = '';
                    let logs = [];
                    for (let attempt = 1; attempt <= retries + 1; attempt++) {
                        const started = performance.now();
                        const ms = () => Math.round(performance.now() - started);
                        try {
                            const res = await fetch('/dsh-workflow/run', {
                                method: 'POST',
                                headers: { 'content-type': 'application/json' },
                                body: JSON.stringify({ program: d.code ?? '', language: 'esm-js', input, timeout: parseInt(d.timeout ?? '', 10) || 0 }),
                            });
                            const data = await parseResponse(res);
                            if (!res.ok)
                                throw new Error(data.error ?? `HTTP ${res.status}`);
                            const failure = data.failure?.message ?? data.error;
                            if (failure)
                                throw new Error(failure);
                            const value = data.value;
                            logs = data.logs ?? [];
                            val = value !== undefined ? (typeof value === 'object' ? JSON.stringify(value) : String(value)) : logs.join('\n');
                            nodeError = undefined;
                            if (attempts.length > 0)
                                attempts.push({ attempt, status: 'ok', ms: ms() });
                            break;
                        }
                        catch (err) {
                            nodeError = err instanceof Error ? err.message : String(err);
                            attempts.push({ attempt, status: 'error', ms: ms(), error: nodeError });
                            if (attempt <= retries) {
                                if (delayMs > 0)
                                    await new Promise((resolve) => setTimeout(resolve, delayMs));
                                continue;
                            }
                            fail(err);
                        }
                    }
                    updateNodeData(id, {
                        lastRun: {
                            input,
                            logs,
                            value: nodeError === undefined ? val : undefined,
                            error: nodeError,
                            at: now(),
                            duration: dur(),
                            ...(attempts.length > 0 ? { attempts } : {}),
                        },
                    });
                    if (nodeError) {
                        if (onError === 'continue')
                            return await fanOut('');
                        return input;
                    }
                    return await fanOut(val);
                }
                else if (d.kind === 'agent') {
                    const received = input;
                    const prompt = [received, d.prompt ?? ''].map((s) => s.trim()).filter(Boolean).join('\n\n');
                    // Optional per-node model route, stored as "provider|modelId".
                    const modelRoute = d.model ?? '';
                    const sep = modelRoute.indexOf('|');
                    const agentOptions = sep > 0 ? { provider: modelRoute.slice(0, sep), model: modelRoute.slice(sep + 1) } : undefined;
                    setVal({ running: true });
                    const onError = d.onError === 'continue' ? 'continue' : 'stop';
                    const retries = retryCount(d.retries, 5);
                    const delayMs = retryCount(d.retryDelayMs, 10_000);
                    const attempts = [];
                    let nodeError;
                    let out = '';
                    let runLogs = [];
                    for (let attempt = 1; attempt <= retries + 1; attempt++) {
                        const started = performance.now();
                        const ms = () => Math.round(performance.now() - started);
                        try {
                            const res = await fetch('/dsh-workflow/run-agent', {
                                method: 'POST',
                                headers: { 'content-type': 'application/json' },
                                body: JSON.stringify({
                                    prompt,
                                    timeout: parseInt(d.timeout ?? '', 10) || 0,
                                    agentOptions,
                                    // The Workspace decides the runner session (and therefore this
                                    // child's directory and sandbox boundary).
                                    workspaceId: useCanvasStore.getState().executionWorkspaceId ?? undefined,
                                }),
                            });
                            const data = await parseResponse(res);
                            if (!res.ok)
                                throw new Error(data.error ?? `HTTP ${res.status}`);
                            if (data.error)
                                throw new Error(String(data.error));
                            out = data.output ?? '';
                            runLogs = data.createdSession
                                ? [tr('为「{workspace}」创建了运行会话 {session}', { workspace: data.workspaceTitle ?? tr('工作区'), session: data.sessionId ?? '' }).trim()]
                                : [];
                            nodeError = undefined;
                            if (attempts.length > 0)
                                attempts.push({ attempt, status: 'ok', ms: ms() });
                            break;
                        }
                        catch (err) {
                            nodeError = err instanceof Error ? err.message : String(err);
                            attempts.push({ attempt, status: 'error', ms: ms(), error: nodeError });
                            if (attempt <= retries) {
                                if (delayMs > 0)
                                    await new Promise((resolve) => setTimeout(resolve, delayMs));
                                continue;
                            }
                            fail(err);
                        }
                    }
                    updateNodeData(id, {
                        lastRun: {
                            input: received,
                            logs: runLogs,
                            value: nodeError === undefined ? out : undefined,
                            error: nodeError,
                            at: now(),
                            duration: dur(),
                            ...(attempts.length > 0 ? { attempts } : {}),
                        },
                    });
                    if (nodeError) {
                        if (onError === 'continue')
                            return await fanOut('');
                        return received;
                    }
                    return await fanOut(out);
                }
                else if (d.kind === 'output') {
                    const template = (d.template ?? '').trim() ? d.template : '{{result}}';
                    const rendered = renderTemplate(template, { result: input });
                    updateNodeData(id, { lastRun: { input, logs: [], value: rendered, at: now(), duration: dur() } });
                    return await fanOut(rendered);
                }
                else if (d.kind === 'if') {
                    const ok = evalCondition(d.condition ?? '', { result: input });
                    updateNodeData(id, { lastRun: { input, logs: [], value: String(ok), at: now(), duration: dur() } });
                    const want = ok ? 'true' : 'false';
                    const edge = edgesFrom(id).find((e) => (e.sourceHandle ?? 'true') === want);
                    if (edge) {
                        store.markEdgeActive(edge.id);
                        return await executeNode(edge.target, input, ctxVisited, stopAt);
                    }
                    return input;
                }
                else if (d.kind === 'switch') {
                    const val = evalExpr(d.condition ?? '', { result: input });
                    updateNodeData(id, { lastRun: { input, logs: [], value: String(val), at: now(), duration: dur() } });
                    const cases = (d.cases ?? '').split(',').map((s) => s.trim()).filter(Boolean);
                    const sval = String(val);
                    let edge = edgesFrom(id).find((e) => e.sourceHandle && cases.includes(e.sourceHandle) && e.sourceHandle === sval);
                    if (!edge)
                        edge = edgesFrom(id).find((e) => e.sourceHandle === 'default');
                    if (edge) {
                        store.markEdgeActive(edge.id);
                        return await executeNode(edge.target, input, ctxVisited, stopAt);
                    }
                    return input;
                }
                else if (d.kind === 'loop' || d.kind === 'while') {
                    const value = await runLoopOrWhile(id, d, input);
                    updateNodeData(id, { lastRun: { input, logs: [], value, at: now(), duration: dur() } });
                    const doneEdge = edgesFrom(id).find((e) => e.sourceHandle === 'done' || (!e.sourceHandle && e.sourceHandle !== 'iterate'));
                    if (doneEdge) {
                        store.markEdgeActive(doneEdge.id);
                        return await executeNode(doneEdge.target, value, ctxVisited, stopAt);
                    }
                    return value;
                }
                return input;
            }
            catch (err) {
                fail(err);
                return input;
            }
        };
        // Evaluate the loop/while node itself: run its body across iterations, then
        // produce the `done` value (collected array or the last iteration result).
        const runLoopOrWhile = async (id, d, input) => {
            const loopId = id;
            const iterateEdge = edgesFrom(id).find((e) => e.sourceHandle === 'iterate');
            const maxIters = parseInt(d.maxIters ?? '', 10) || 100;
            const collect = Boolean(d.collect);
            const results = [];
            let count = 0;
            if (d.kind === 'loop') {
                let items = [];
                if ((d.mode ?? 'items') === 'count') {
                    const c = parseInt(d.count ?? '', 10) || 0;
                    items = Array.from({ length: c }, (_, i) => String(i + 1));
                }
                else {
                    const arr = evalExpr(d.itemsExpr ?? '', { result: input });
                    items = Array.isArray(arr) ? arr : [];
                }
                for (const it of items) {
                    if (count >= maxIters)
                        break;
                    count += 1;
                    const item = typeof it === 'string' ? it : JSON.stringify(it);
                    const r = await runLoopBody(iterateEdge?.target ?? '', loopId, item);
                    if (collect)
                        results.push(r);
                }
                return collect ? JSON.stringify(results) : String(results.length ? results[results.length - 1] : input);
            }
            // while: keep going while the condition (against the current value) is true.
            let cond = input;
            while (true) {
                if (count >= maxIters)
                    break;
                const ok = evalCondition(d.condition ?? '', { result: cond });
                if (!ok)
                    break;
                count += 1;
                const r = await runLoopBody(iterateEdge?.target ?? '', loopId, cond);
                cond = r;
                if (collect)
                    results.push(r);
            }
            return collect ? JSON.stringify(results) : String(cond);
        };
        for (const sid of startIds) {
            await executeNode(sid, '', visited);
        }
        if (!ran) {
            await dialogAlert(tr("工作流没有可执行的节点"));
            return;
        }
        const afterState = useCanvasStore.getState();
        const trialNodes = afterState.nodes.flatMap((node) => {
            const run = node.data.lastRun;
            if (run === undefined)
                return [];
            return [
                {
                    id: node.id,
                    kind: node.data.kind,
                    label: node.data.label,
                    status: run.error !== undefined ? 'error' : 'ok',
                    ms: run.duration ?? 0,
                    ...(run.value === undefined ? {} : { output: run.value }),
                    ...(run.error === undefined ? {} : { error: run.error }),
                    ...(run.logs.length > 0 ? { logs: run.logs } : {}),
                    ...(run.attempts !== undefined && run.attempts.length > 0 ? { attempts: run.attempts } : {}),
                },
            ];
        });
        if (trialNodes.length > 0) {
            void fetch('/dsh-workflow/record-run', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    workflowName: afterState.workflowName,
                    ...(afterState.workflowId !== null ? { workflowId: afterState.workflowId } : {}),
                    doc: afterState.exportDocument(),
                    nodes: trialNodes,
                    startedAt: trialStartedAt,
                    durationMs: Math.round(performance.now() - trialStartedMs),
                    runKind: 'trial',
                }),
            }).catch((err) => console.warn('[dsh-workflow] record trial run failed:', err));
        }
        afterState.setTrialRunAt(new Date().toLocaleTimeString());
    };
    /**
     * Save the canvas into `workflows/<workflowId>.json`. The first save of an
     * unsaved canvas lets the host mint the id and remembers it afterwards, so
     * later saves overwrite the same file. `asNew` always lets the host mint a
     * fresh id (另存为), and `name` overrides the title written to that file.
     */
    const persistWorkflow = async (options = {}) => {
        const store = useCanvasStore.getState();
        if (options.asNew !== true && store.workflowSource === 'template') {
            await dialogAlert(tr("无法保存内置流程"), {
                detail: tr("内置流程无法直接保存。请使用「另存为」将其保存成你自己的流程。"),
            });
            return;
        }
        const doc = options.name === undefined ? store.exportDocument() : { ...store.exportDocument(), name: options.name };
        setSaving(true);
        try {
            const res = await fetch('/dsh-workflow/workflow', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    id: options.asNew === true ? undefined : (store.workflowId ?? undefined),
                    doc,
                }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || typeof data.id !== 'string')
                throw new Error(data.error ?? `HTTP ${res.status}`);
            store.setWorkflowId(data.id);
            useAppStore.getState().openDesigner(data.id);
            // The host de-duplicates names (`X` → `X (2)`); follow whatever it stored
            // so the toolbar title and the library row cannot disagree.
            if (typeof data.name === 'string' && data.name !== '')
                store.setWorkflowName(data.name);
            // Reload the library list when it is open: a fresh save must show up now.
            store.bumpWorkflows();
            setSavedAt(new Date().toLocaleTimeString());
        }
        catch (err) {
            await dialogAlert(options.asNew === true ? tr('另存为失败') : tr('保存失败'), {
                detail: err instanceof Error ? err.message : String(err),
            });
        }
        finally {
            setSaving(false);
        }
    };
    const onSave = () => persistWorkflow();
    const onSaveAs = async () => {
        const store = useCanvasStore.getState();
        const suggested = tr('{name} 副本', { name: store.workflowName.trim() || tr('Untitled workflow') });
        const input = await dialogPrompt(tr("另存为新工作流"), suggested, {
            detail: tr("请输入新工作流的名称。"),
            confirmText: tr("另存为"),
        });
        if (input === null)
            return;
        const name = input.trim();
        if (name === '') {
            await dialogAlert(tr("工作流名称不能为空"));
            return;
        }
        await persistWorkflow({ asNew: true, name });
    };
    const onNew = async () => {
        const store = useCanvasStore.getState();
        const pristine = store.workflowId === null &&
            store.workflowName === 'Untitled workflow' &&
            store.edges.length === 0 &&
            store.nodes.length === 1 &&
            store.nodes[0]?.data.kind === 'trigger';
        if (!pristine) {
            const ok = await dialogConfirm(tr("新建工作流"), {
                detail: tr("新建会清空当前画布，未保存的修改将丢失。继续？"),
                confirmText: tr("新建"),
                danger: true,
            });
            if (!ok)
                return;
        }
        store.newWorkflow();
        setSavedAt('');
    };
    const saveWorkflow = async () => {
        const doc = useCanvasStore.getState().exportDocument();
        const json = JSON.stringify(doc, null, 2);
        const filename = `${workflowName.replace(/\s+/g, '-').toLowerCase()}.workflow.json`;
        const picker = window.showSaveFilePicker;
        if (picker) {
            try {
                // Always show a fresh "Save as" dialog so the user picks the location.
                const handle = await picker({
                    suggestedName: filename,
                    types: [{ description: 'DSH workflow', accept: { 'application/json': ['.json'] } }],
                });
                const writable = await handle.createWritable();
                await writable.write(json);
                await writable.close();
                return;
            }
            catch (err) {
                if (err?.name === 'AbortError')
                    return;
            }
        }
        // Fallback: download to the user's default location.
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    };
    const onExport = () => {
        void saveWorkflow();
    };
    const onImportFile = (file) => {
        if (!file)
            return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const doc = JSON.parse(String(reader.result));
                useCanvasStore.getState().importDocument(doc);
            }
            catch (err) {
                void dialogAlert(tr("导入失败"), { detail: err instanceof Error ? err.message : String(err) });
            }
        };
        reader.readAsText(file);
    };
    return (_jsxs("div", { className: "wf-toolbar", children: [_jsxs("div", { className: "wf-toolbar__brand", children: [_jsx("button", { className: "wf-btn wf-btn--ghost", onClick: () => useAppStore.getState().openWorkflowList(), title: tr("返回工作流列表"), children: tr("← 工作流列表") }), _jsx("span", { className: "wf-toolbar__divider", "aria-hidden": "true" }), _jsx("input", { className: "wf-name", value: workflowName, onChange: (e) => setWorkflowName(e.target.value), "aria-label": "Workflow name" }), workflowSource === 'template' && (_jsx("span", { className: "wf-builtin-badge", title: tr("内置流程模板：无法直接保存，请使用「另存为」保存成自己的流程"), children: tr("内置模板") })), _jsx("span", { className: "wf-toolbar__divider", "aria-hidden": "true" }), _jsx(WorkspacePicker, { options: workspaces, value: executionWorkspaceId, error: workspaceError, onChange: setExecutionWorkspace })] }), _jsxs("div", { className: "wf-toolbar__actions", children: [_jsxs("div", { className: "wf-toolbar__utilities", children: [_jsx("button", { className: "wf-btn", onClick: () => void onNew(), title: tr("新建空白工作流"), children: tr("新建") }), _jsx("button", { className: "wf-btn", onClick: () => void onSave(), disabled: saving, title: workflowSource === 'template'
                                    ? tr("内置流程无法直接保存，请使用「另存为」保存成自己的流程")
                                    : savedAt
                                        ? tr('上次保存 {time}', { time: savedAt })
                                        : tr("保存到 dsh-workflow/workflows"), children: saving ? tr("保存中…") : tr("保存") }), _jsx("button", { className: "wf-btn", onClick: () => void onSaveAs(), disabled: saving || viewingRun !== null, title: viewingRun !== null ? tr("正在回放某次运行，返回编辑后再另存为") : tr("把当前画布另存为一份新工作流"), children: tr("另存为") }), _jsxs("label", { className: "wf-btn", children: [tr("导入"), _jsx("input", { type: "file", accept: "application/json,.json", style: { display: 'none' }, onChange: (e) => {
                                            onImportFile(e.target.files?.[0]);
                                            e.target.value = '';
                                        } })] }), _jsx("button", { className: "wf-btn", onClick: onExport, children: tr("导出") }), _jsx("button", { className: "wf-btn", onClick: toggleNodeCardsCollapsed, title: nodeCardsCollapsed ? tr("展开全部节点内容") : tr("折叠全部节点内容"), children: nodeCardsCollapsed ? tr("展开全部") : tr("折叠全部") })] }), _jsxs("div", { className: "wf-toolbar__primary-actions", children: [_jsxs("button", { className: "wf-btn wf-btn--create", onClick: () => void onRun(), disabled: viewingRun !== null, title: viewingRun !== null ? tr("正在回放某次运行，先返回编辑再试运行") : tr("试运行（不创建实例、不写入运行记录）"), children: [_jsx("svg", { className: "wf-btn__icon", viewBox: "0 0 24 24", width: "14", height: "14", fill: "currentColor", "aria-hidden": "true", children: _jsx("path", { d: "M8 5v14l11-7z" }) }), tr("试运行")] }), _jsxs("button", { className: "wf-btn wf-btn--primary wf-btn--run", onClick: () => setLaunch({
                                    doc: useCanvasStore.getState().exportDocument(),
                                    workflowId: useCanvasStore.getState().workflowId,
                                }), disabled: viewingRun !== null, title: viewingRun !== null ? tr("正在回放某次运行，先返回编辑再创建实例") : tr("创建一条新的流程实例（创建后为未运行状态）"), children: [_jsxs("svg", { className: "wf-btn__icon", viewBox: "0 0 24 24", width: "14", height: "14", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("rect", { x: "4", y: "4", width: "16", height: "16", rx: "3" }), _jsx("path", { d: "M12 8v8M8 12h8" })] }), tr("创建实例")] })] })] }), launch !== null && (_jsx(LaunchInstanceDialog, { onClose: () => setLaunch(null), doc: launch.doc, workflowId: launch.workflowId, workflowName: workflowName }))] }));
}
