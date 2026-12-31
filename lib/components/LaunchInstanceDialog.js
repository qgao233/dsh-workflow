import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Launch-instance dialog: freezes the current workflow definition into a new
 * instance. Opening it from the designer passes the live canvas document;
 * opening it from the instance list lets the user pick a saved/built-in workflow.
 *
 * @module components/LaunchInstanceDialog
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { useWorkspaceStore } from '../store/workspaces.js';
import { WorkspacePicker } from './WorkspacePicker.js';
import { instanceHttpError } from './instanceUi.js';
import { IconDismiss } from './FluentIcons.js';
import { overlayHost } from './overlayHost.js';
export function LaunchInstanceDialog({ onClose, doc, workflowId, workflowName }) {
    const executionWorkspaceId = useCanvasStore((s) => s.executionWorkspaceId);
    const setExecutionWorkspace = useCanvasStore((s) => s.setExecutionWorkspace);
    const workspaceOptions = useWorkspaceStore((s) => s.options);
    const workspaceError = useWorkspaceStore((s) => s.error);
    const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);
    const [workflows, setWorkflows] = useState([]);
    const [selectedWorkflow, setSelectedWorkflow] = useState('');
    const [name, setName] = useState('');
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(doc === undefined);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        void fetchWorkspaces();
    }, [fetchWorkspaces]);
    useEffect(() => {
        if (doc !== undefined)
            return;
        let cancelled = false;
        void (async () => {
            try {
                const res = await fetch('/dsh-workflow/workflows', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: '{}',
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok)
                    throw new Error(data.error ?? `HTTP ${res.status}`);
                if (cancelled)
                    return;
                const list = Array.isArray(data.workflows) ? data.workflows : [];
                setWorkflows(list);
                if (list.length > 0)
                    setSelectedWorkflow(list[0].id);
            }
            catch (err) {
                if (!cancelled)
                    setError(err instanceof Error ? err.message : String(err));
            }
            finally {
                if (!cancelled)
                    setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [doc]);
    const displayName = doc !== undefined ? workflowName?.trim() || doc.name?.trim() || 'Untitled workflow' : workflows.find((w) => w.id === selectedWorkflow)?.name ?? '';
    const submit = async () => {
        setError('');
        if (doc === undefined && selectedWorkflow === '') {
            setError(tr("请选择要创建实例的工作流"));
            return;
        }
        setBusy(true);
        try {
            const selectedWorkspace = await useWorkspaceStore.getState().ensureSelected();
            if (selectedWorkspace === null) {
                throw new Error(tr("没有可用的执行工作区，请先在 DSH 侧边栏添加或连接一个工作区"));
            }
            const body = {
                name: name.trim() === '' ? tr('未命名') : name.trim(),
                ...(input.trim() === '' ? {} : { input }),
                workspaceId: selectedWorkspace,
            };
            if (doc !== undefined) {
                body.doc = doc;
                if (workflowId)
                    body.workflowId = workflowId;
            }
            else {
                body.workflowId = selectedWorkflow;
            }
            const res = await fetch('/dsh-workflow/instances', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || typeof data.instanceId !== 'string')
                throw new Error(instanceHttpError(res.status, data.error));
            useAppStore.getState().openInstance(data.instanceId);
            onClose();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    return createPortal(_jsx("div", { className: "wf-dialog-backdrop", role: "presentation", onMouseDown: (e) => e.target === e.currentTarget && onClose(), children: _jsxs("div", { className: "wf-modal", role: "dialog", "aria-label": tr("创建实例"), children: [_jsxs("div", { className: "wf-modal__head", children: [_jsx("strong", { children: tr("创建实例") }), _jsx("button", { type: "button", className: "wf-modal__close", onClick: onClose, "aria-label": tr("关闭"), children: _jsx(IconDismiss, { size: 16 }) })] }), _jsxs("div", { className: "wf-modal__body", children: [doc !== undefined ? (_jsxs("div", { className: "wf-field", children: [_jsx("span", { children: tr("工作流（当前定义快照）") }), _jsx("div", { className: "wf-readout", children: displayName })] })) : (_jsxs("label", { className: "wf-field", children: [_jsx("span", { children: tr("选择工作流") }), _jsxs("select", { value: selectedWorkflow, disabled: loading || workflows.length === 0, onChange: (e) => setSelectedWorkflow(e.target.value), children: [workflows.length === 0 && _jsx("option", { value: "", children: loading ? tr("加载中…") : tr("暂无可用工作流") }), workflows.map((row) => (_jsxs("option", { value: row.id, children: [row.name, row.source === 'template' ? tr("（内置）") : ''] }, row.id)))] })] })), _jsxs("label", { className: "wf-field", children: [_jsx("span", { children: tr("实例名称（可选）") }), _jsx("input", { type: "text", className: "wf-input wf-modal__input", placeholder: tr("留空则为「未命名」（重名自动追加 _1）"), maxLength: 120, value: name, onChange: (e) => setName(e.target.value) })] }), _jsxs("div", { className: "wf-field", children: [_jsx("span", { children: tr("执行工作区（创建后不可修改）") }), _jsx(WorkspacePicker, { options: workspaceOptions, value: executionWorkspaceId, error: workspaceError, onChange: setExecutionWorkspace })] }), _jsxs("label", { className: "wf-field", children: [_jsx("span", { children: tr("初始输入（可选）") }), _jsx("textarea", { rows: 3, placeholder: tr("传给流程入口的文本；留空使用流程节点自带的输入"), value: input, onChange: (e) => setInput(e.target.value) })] }), _jsx("div", { className: "wf-muted", children: tr("创建后实例处于「未运行」状态，需进入实例画布点击「运行」才开始执行。") }), error !== '' && _jsx("div", { className: "wf-modal__error", children: error })] }), _jsxs("div", { className: "wf-modal__foot", children: [_jsx("button", { type: "button", className: "wf-btn", onClick: onClose, disabled: busy, children: tr("取消") }), _jsx("button", { type: "button", className: "wf-btn wf-btn--primary", onClick: () => void submit(), disabled: busy || loading, children: busy ? tr("创建中…") : tr("创建实例") })] })] }) }), overlayHost());
}
