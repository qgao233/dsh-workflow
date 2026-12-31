import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Instance canvas: same shell/header layout as the workflow designer, but the
 * structure graph is read-only and the instance's own data (node run results,
 * conversations, blueprint, reviews, timeline) is what the page manages.
 *
 * Header actions: back to instance list, editable instance name, read-only
 * workspace, import/export (structure / data / bundle), Run (only when idle),
 * Reset (clear runtime data), Cancel (non-terminal). No refresh/focus modes.
 *
 * @module components/InstanceDetailView
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/app.js';
import { useWorkspaceStore } from '../store/workspaces.js';
import { InstanceGraphView } from './InstanceGraphView.js';
import { dialogConfirm } from './Dialog.js';
import { InstanceNodeInspector } from './InstanceNodeInspector.js';
import { INSTANCE_STATUS_LABEL, INSTANCE_TRIGGER_LABEL, formatTime, instanceHttpError, runtimeBadgeLabel, runtimeBadgeTitle, runtimeKindsOfNodes, } from './instanceUi.js';
function safeFilePart(text) {
    const cleaned = text.trim().replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
    return cleaned === '' ? 'instance' : cleaned;
}
function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
}
function runtimeDataOf(instance) {
    return {
        status: instance.status,
        currentNodeIds: instance.currentNodeIds,
        nodeStates: instance.nodeStates,
        events: instance.events,
        ...(instance.input === undefined ? {} : { input: instance.input }),
    };
}
export function InstanceDetailView() {
    const instanceId = useAppStore((s) => s.instanceId);
    const openInstance = useAppStore((s) => s.openInstance);
    const selectedNodeId = useAppStore((s) => s.selectedInstanceNodeId);
    const selectNode = useAppStore((s) => s.selectInstanceNode);
    const workspaceOptions = useWorkspaceStore((s) => s.options);
    const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);
    const [instance, setInstance] = useState(null);
    const [fingerprint, setFingerprint] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [busyAction, setBusyAction] = useState('');
    const [draftName, setDraftName] = useState('');
    const [menu, setMenu] = useState(null);
    const [pendingImport, setPendingImport] = useState(null);
    const [nodeCardsCollapsed, setNodeCardsCollapsed] = useState(false);
    const menuRef = useRef(null);
    const fileRef = useRef(null);
    const load = useCallback(async () => {
        if (instanceId === null)
            return;
        setError('');
        try {
            const res = await fetch('/dsh-workflow/instances/detail', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ instanceId }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || data.instance === undefined)
                throw new Error(instanceHttpError(res.status, data.error));
            setInstance(data.instance);
            setFingerprint(typeof data.structureFingerprint === 'string' ? data.structureFingerprint : null);
            setDraftName(data.instance.name);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
        }
    }, [instanceId]);
    useEffect(() => {
        setLoading(true);
        setInstance(null);
        setFingerprint(null);
        setMenu(null);
        void load();
    }, [load]);
    useEffect(() => {
        void fetchWorkspaces();
    }, [fetchWorkspaces]);
    useEffect(() => {
        if (menu === null)
            return;
        const onPointerDown = (event) => {
            if (menuRef.current !== null && !menuRef.current.contains(event.target))
                setMenu(null);
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [menu]);
    useEffect(() => {
        if (instance !== null)
            setDraftName(instance.name);
    }, [instance?.name]);
    const applyResult = (data) => {
        if (data.instance !== undefined)
            setInstance(data.instance);
        if (typeof data.structureFingerprint === 'string')
            setFingerprint(data.structureFingerprint);
    };
    const callAction = async (action, payload = {}, busyKey = action) => {
        if (instance === null)
            return false;
        setBusyAction(busyKey);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/instances/action', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    instanceId: instance.id,
                    action,
                    expectedRevision: instance.revision,
                    payload,
                }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(instanceHttpError(res.status, data.error));
            applyResult(data);
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
            return false;
        }
        finally {
            setBusyAction('');
        }
    };
    const commitRename = async () => {
        if (instance === null)
            return;
        const next = draftName.trim();
        if (next === '') {
            setError('实例名称不能为空');
            setDraftName(instance.name);
            return;
        }
        if (next === instance.name)
            return;
        const ok = await callAction('rename', { name: next }, 'rename');
        if (!ok)
            setDraftName(instance.name);
    };
    const onRun = () => {
        if (instance === null || instance.status === 'running' || instance.status === 'waiting')
            return;
        void callAction('run');
    };
    const onReset = async () => {
        if (instance === null)
            return;
        const ok = await dialogConfirm('重置实例', {
            detail: '确定重置实例吗？将清空用户手动输入的数据与运行数据，恢复到刚创建时的状态（保留实例名称、流程定义和工作区）。',
            confirmText: '重置',
            danger: true,
        });
        if (!ok)
            return;
        void callAction('reset');
    };
    const onCancel = async () => {
        if (instance === null)
            return;
        const runningInstance = instance.status === 'running';
        const text = runningInstance
            ? `确定停止实例「${instance.name}」吗？将停止其定时/监听运行时并从运行时移除。`
            : '确定取消这个实例吗？';
        const ok = await dialogConfirm(runningInstance ? '停止实例' : '取消实例', {
            detail: text,
            confirmText: runningInstance ? '停止' : '取消',
            danger: true,
        });
        if (!ok)
            return;
        void callAction('cancel', {
            reason: runningInstance ? '用户在实例画布停止' : '用户在实例画布取消',
        });
    };
    const onDelete = async () => {
        if (instance === null)
            return;
        const confirmed = await dialogConfirm('删除实例', {
            detail: `确定删除实例「${instance.name}」吗？删除后不可恢复（不影响流程定义）。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed)
            return;
        const ok = await callAction('delete');
        if (ok)
            openInstance(null);
    };
    const pickImport = (mode) => {
        setMenu(null);
        setPendingImport(mode);
        fileRef.current?.click();
    };
    const onImportFile = async (file) => {
        if (file === undefined || instance === null || pendingImport === null)
            return;
        const mode = pendingImport;
        setPendingImport(null);
        setError('');
        let payload;
        try {
            payload = JSON.parse(await file.text());
        }
        catch {
            setError('导入失败：文件不是有效的 JSON');
            return;
        }
        const confirmText = mode === 'structure'
            ? '确定导入流程定义吗？将替换当前实例的冻结流程定义（仅未运行且无数据的实例允许）。'
            : mode === 'data'
                ? '确定覆盖当前实例的运行数据吗？实例名称、工作区与流程定义保持不变，运行数据将被导入文件覆盖。'
                : '确定导入吗？当前实例的流程定义与运行数据都将被导入文件覆盖（实例名称与工作区保持不变）。';
        const confirmed = await dialogConfirm('导入实例', {
            detail: confirmText,
            confirmText: '导入',
            danger: true,
        });
        if (!confirmed)
            return;
        setBusyAction('import');
        try {
            const res = await fetch('/dsh-workflow/instances/import', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    instanceId: instance.id,
                    mode,
                    payload,
                    expectedRevision: instance.revision,
                }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(instanceHttpError(res.status, data.error));
            applyResult(data);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyAction('');
        }
    };
    const exportStructure = () => {
        if (instance === null)
            return;
        setMenu(null);
        downloadJson(`${safeFilePart(instance.name)}-流程定义.workflow.json`, instance.definitionSnapshot);
    };
    const exportData = () => {
        if (instance === null || fingerprint === null) {
            setMenu(null);
            setError('缺少流程定义指纹，无法导出实例数据');
            return;
        }
        setMenu(null);
        downloadJson(`${safeFilePart(instance.name)}-实例数据.workflow-instance-data.json`, {
            format: 'dsh-workflow-instance-data',
            version: 1,
            structureFingerprint: fingerprint,
            workflowName: instance.workflowName,
            data: runtimeDataOf(instance),
        });
    };
    const exportBundle = () => {
        if (instance === null || fingerprint === null) {
            setMenu(null);
            setError('缺少流程定义指纹，无法导出流程定义和数据');
            return;
        }
        setMenu(null);
        downloadJson(`${safeFilePart(instance.name)}-流程定义和数据.workflow-instance.json`, {
            format: 'dsh-workflow-instance-bundle',
            version: 1,
            structureFingerprint: fingerprint,
            structure: instance.definitionSnapshot,
            data: runtimeDataOf(instance),
        });
    };
    if (instanceId === null)
        return null;
    if (loading) {
        return (_jsx("div", { className: "wf-apppage", children: _jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" }) }));
    }
    if (instance === null) {
        return (_jsxs("div", { className: "wf-apppage", children: [_jsx("div", { className: "wf-apperror", children: error || '实例不存在' }), _jsx("button", { className: "wf-btn", onClick: () => openInstance(null), children: "\u8FD4\u56DE\u5B9E\u4F8B\u5217\u8868" })] }));
    }
    const nodesById = new Map();
    for (const node of instance.definitionSnapshot.nodes)
        nodesById.set(node.id, node);
    const selectedNode = selectedNodeId === null ? undefined : nodesById.get(selectedNodeId);
    const selectedState = selectedNodeId === null ? undefined : instance.nodeStates[selectedNodeId];
    const canCancel = instance.status === 'running' || instance.status === 'waiting';
    const runtimeKinds = runtimeKindsOfNodes(instance.definitionSnapshot.nodes);
    const runtimeLabel = runtimeBadgeLabel(runtimeKinds);
    const workspaceTitle = instance.workspaceId === null
        ? '未指定'
        : (workspaceOptions.find((w) => w.id === instance.workspaceId)?.title ?? instance.workspaceId);
    const sourceLabel = INSTANCE_TRIGGER_LABEL[instance.trigger];
    const sourceDetail = instance.sourceRef?.scheduleId !== undefined
        ? ` · ${instance.sourceRef.scheduleId}`
        : instance.sourceRef?.listenerNodeId !== undefined
            ? ` · ${instance.sourceRef.listenerNodeId}`
            : '';
    const running = instance.status === 'running' || busyAction === 'run';
    return (_jsxs("div", { className: "wf-shell wf-designer wf-instanceview", children: [_jsxs("div", { className: "wf-toolbar", children: [_jsxs("div", { className: "wf-toolbar__brand", children: [_jsx("button", { className: "wf-btn wf-btn--ghost", onClick: () => openInstance(null), title: "\u8FD4\u56DE\u5B9E\u4F8B\u5217\u8868", children: "\u2190 \u5B9E\u4F8B\u5217\u8868" }), _jsx("span", { className: "wf-toolbar__divider", "aria-hidden": "true" }), _jsx("input", { className: "wf-name", value: draftName, onChange: (e) => setDraftName(e.target.value), onBlur: () => void commitRename(), onKeyDown: (e) => {
                                    if (e.key === 'Enter')
                                        e.currentTarget.blur();
                                    if (e.key === 'Escape') {
                                        setDraftName(instance.name);
                                        e.currentTarget.blur();
                                    }
                                }, "aria-label": "\u5B9E\u4F8B\u540D\u79F0", maxLength: 120, disabled: busyAction !== '' }), _jsx("span", { className: "wf-toolbar__divider", "aria-hidden": "true" }), _jsxs("span", { className: "wf-wsreadonly", title: "\u5DE5\u4F5C\u533A\u5728\u521B\u5EFA\u5B9E\u4F8B\u65F6\u56FA\u5B9A\uFF0C\u4E0D\u53EF\u4FEE\u6539", children: [_jsx("svg", { viewBox: "0 0 20 16", width: "14", height: "14", fill: "none", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: _jsx("path", { d: "M3 5.5a2 2 0 0 1 2-2h3.2c.5 0 1 .2 1.4.6l1 1h6.4a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }) }), _jsx("span", { className: "wf-wsreadonly__label", children: workspaceTitle })] })] }), _jsxs("div", { className: "wf-toolbar__actions", children: [_jsxs("div", { className: "wf-toolbar__utilities", ref: menuRef, children: [_jsx("button", { className: "wf-btn", onClick: () => setNodeCardsCollapsed((v) => !v), title: nodeCardsCollapsed ? '展开全部节点内容' : '折叠全部节点内容', children: nodeCardsCollapsed ? '展开全部' : '折叠全部' }), _jsxs("div", { className: "wf-dropdown", children: [_jsx("button", { className: "wf-btn", onClick: () => setMenu(menu === 'import' ? null : 'import'), disabled: busyAction !== '' || instance.status === 'running', children: "\u5BFC\u5165 \u25BE" }), menu === 'import' && (_jsxs("div", { className: "wf-dropdown__menu", role: "menu", children: [_jsx("button", { className: "wf-dropdown__item", role: "menuitem", onClick: () => pickImport('structure'), children: "\u6D41\u7A0B\u5B9A\u4E49" }), _jsx("button", { className: "wf-dropdown__item", role: "menuitem", onClick: () => pickImport('data'), children: "\u5B9E\u4F8B\u6570\u636E" }), _jsx("button", { className: "wf-dropdown__item", role: "menuitem", onClick: () => pickImport('bundle'), children: "\u6D41\u7A0B\u5B9A\u4E49\u548C\u6570\u636E" })] }))] }), _jsxs("div", { className: "wf-dropdown", children: [_jsx("button", { className: "wf-btn", onClick: () => setMenu(menu === 'export' ? null : 'export'), children: "\u5BFC\u51FA \u25BE" }), menu === 'export' && (_jsxs("div", { className: "wf-dropdown__menu", role: "menu", children: [_jsx("button", { className: "wf-dropdown__item", role: "menuitem", onClick: exportStructure, children: "\u6D41\u7A0B\u5B9A\u4E49" }), _jsx("button", { className: "wf-dropdown__item", role: "menuitem", onClick: exportData, children: "\u5B9E\u4F8B\u6570\u636E" }), _jsx("button", { className: "wf-dropdown__item", role: "menuitem", onClick: exportBundle, children: "\u6D41\u7A0B\u5B9A\u4E49\u548C\u6570\u636E" })] }))] })] }), _jsxs("div", { className: "wf-toolbar__primary-actions", children: [_jsxs("button", { className: "wf-btn", onClick: () => void onReset(), disabled: busyAction !== '' || instance.status === 'running', title: "\u91CD\u7F6E\u7528\u6237\u624B\u52A8\u8F93\u5165\u7684\u6570\u636E\u4E0E\u8FD0\u884C\u6570\u636E\uFF0C\u6062\u590D\u6210\u521A\u521B\u5EFA\u5B9E\u4F8B\u65F6\u7684\u72B6\u6001\uFF08\u4FDD\u7559\u540D\u79F0\u3001\u6D41\u7A0B\u5B9A\u4E49\u3001\u5DE5\u4F5C\u533A\uFF09", children: [_jsxs("svg", { className: "wf-btn__icon", viewBox: "0 0 24 24", width: "14", height: "14", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("path", { d: "M4 4v6h6" }), _jsx("path", { d: "M4.5 15a8 8 0 1 0 2.2-8.6L4 10" })] }), "\u91CD\u7F6E"] }), _jsxs("button", { className: "wf-btn wf-btn--primary wf-btn--run", onClick: onRun, disabled: instance.status === 'running' || instance.status === 'waiting' || busyAction !== '', title: instance.status === 'running'
                                            ? '实例正在运行'
                                            : instance.status === 'waiting'
                                                ? '实例正在等待人工处理，暂不能直接运行'
                                                : instance.status === 'idle'
                                                    ? '开始运行该实例'
                                                    : '直接重新运行该实例（保留已输入的数据，重新生成运行结果）', children: [_jsx("svg", { className: "wf-btn__icon", viewBox: "0 0 24 24", width: "14", height: "14", fill: "currentColor", "aria-hidden": "true", children: _jsx("path", { d: "M8 5v14l11-7z" }) }), running ? '运行中…' : '运行'] }), canCancel ? (_jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void onCancel(), disabled: busyAction !== '', title: instance.status === 'running'
                                            ? '停止该实例并移出定时/监听运行时'
                                            : '取消等待人工处理的实例', children: instance.status === 'running' ? '停止实例' : '取消实例' })) : (_jsx("button", { className: "wf-btn wf-btn--danger", onClick: () => void onDelete(), disabled: busyAction !== '', title: "\u6C38\u4E45\u5220\u9664\u8BE5\u5B9E\u4F8B\uFF08\u4E0D\u5F71\u54CD\u6D41\u7A0B\u5B9A\u4E49\uFF09", children: "\u5220\u9664\u5B9E\u4F8B" }))] })] })] }), _jsxs("div", { className: "wf-instmetarow", children: [_jsxs("span", { className: "wf-instmetarow__item", children: [_jsx("b", { children: "\u6D41\u7A0B\u5B9A\u4E49" }), instance.workflowName] }), _jsxs("span", { className: "wf-instmetarow__item", children: [_jsx("b", { children: "\u5B9E\u4F8B ID" }), instance.id] }), _jsxs("span", { className: "wf-instmetarow__item", children: [_jsx("b", { children: "\u6765\u6E90" }), sourceLabel, sourceDetail] }), _jsxs("span", { className: "wf-instmetarow__item", children: [_jsx("b", { children: "\u521B\u5EFA" }), formatTime(instance.createdAt)] }), _jsxs("span", { className: "wf-instmetarow__item", children: [_jsx("b", { children: "\u66F4\u65B0" }), formatTime(instance.updatedAt)] }), _jsx("span", { className: `wf-status wf-status--${instance.status}`, children: INSTANCE_STATUS_LABEL[instance.status] })] }), error !== '' && _jsx("div", { className: "wf-instanceerror wf-apperror", children: error }), runtimeLabel !== '' && (_jsxs("div", { className: "wf-runtime-banner", role: "status", title: runtimeBadgeTitle(), children: [_jsx("span", { className: "wf-runtime-badge", children: runtimeLabel }), _jsx("span", { className: "wf-runtime-banner__text", children: "\u8BE5\u5B9E\u4F8B\u5305\u542B\u5B9A\u65F6/\u76D1\u542C\u8282\u70B9\uFF1A\u8FD0\u884C\u540E\u6301\u7EED\u751F\u6548\u5E76\u8FDB\u5165\u8FD0\u884C\u65F6\uFF0C\u9700\u4EBA\u5DE5\u70B9\u51FB\u300C\u505C\u6B62\u5B9E\u4F8B\u300D\u505C\u6B62\u5E76\u4ECE\u8FD0\u884C\u65F6\u79FB\u51FA\u3002" })] })), _jsxs("div", { className: "wf-main wf-instancemain", children: [_jsx(InstanceGraphView, { instance: instance, selectedNodeId: selectedNodeId, onSelectNode: (id) => selectNode(id), nodesCollapsed: nodeCardsCollapsed }), selectedNode !== undefined && (_jsx(InstanceNodeInspector, { node: selectedNode, state: selectedState, events: instance.events }))] }), _jsx("input", { ref: fileRef, type: "file", accept: "application/json,.json", style: { display: 'none' }, onChange: (e) => {
                    void onImportFile(e.target.files?.[0]);
                    e.target.value = '';
                } })] }));
}
