import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
            setError('请选择要创建实例的工作流');
            return;
        }
        setBusy(true);
        try {
            const selectedWorkspace = await useWorkspaceStore.getState().ensureSelected();
            if (selectedWorkspace === null) {
                throw new Error('没有可用的执行工作区，请先在 DSH 侧边栏添加或连接一个工作区');
            }
            const body = {
                ...(name.trim() === '' ? {} : { name: name.trim() }),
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
    return createPortal(_jsx("div", { className: "wf-dialog-backdrop", role: "presentation", onMouseDown: (e) => e.target === e.currentTarget && onClose(), children: _jsxs("div", { className: "wf-modal", role: "dialog", "aria-label": "\u521B\u5EFA\u5B9E\u4F8B", children: [_jsxs("div", { className: "wf-modal__head", children: [_jsx("strong", { children: "\u521B\u5EFA\u5B9E\u4F8B" }), _jsx("button", { type: "button", className: "wf-modal__close", onClick: onClose, "aria-label": "\u5173\u95ED", children: _jsx(IconDismiss, { size: 16 }) })] }), _jsxs("div", { className: "wf-modal__body", children: [doc !== undefined ? (_jsxs("div", { className: "wf-field", children: [_jsx("span", { children: "\u5DE5\u4F5C\u6D41\uFF08\u5F53\u524D\u5B9A\u4E49\u5FEB\u7167\uFF09" }), _jsx("div", { className: "wf-readout", children: displayName })] })) : (_jsxs("label", { className: "wf-field", children: [_jsx("span", { children: "\u9009\u62E9\u5DE5\u4F5C\u6D41" }), _jsxs("select", { value: selectedWorkflow, disabled: loading || workflows.length === 0, onChange: (e) => setSelectedWorkflow(e.target.value), children: [workflows.length === 0 && _jsx("option", { value: "", children: loading ? '加载中…' : '暂无可用工作流' }), workflows.map((row) => (_jsxs("option", { value: row.id, children: [row.name, row.source === 'template' ? '（内置）' : ''] }, row.id)))] })] })), _jsxs("label", { className: "wf-field", children: [_jsx("span", { children: "\u5B9E\u4F8B\u540D\u79F0\uFF08\u53EF\u9009\uFF09" }), _jsx("input", { type: "text", className: "wf-input wf-modal__input", placeholder: "\u7559\u7A7A\u5219\u4E3A\u300C\u672A\u547D\u540D\u300D\uFF08\u91CD\u540D\u81EA\u52A8\u8FFD\u52A0 _1\uFF09", maxLength: 120, value: name, onChange: (e) => setName(e.target.value) })] }), _jsxs("div", { className: "wf-field", children: [_jsx("span", { children: "\u6267\u884C\u5DE5\u4F5C\u533A\uFF08\u521B\u5EFA\u540E\u4E0D\u53EF\u4FEE\u6539\uFF09" }), _jsx(WorkspacePicker, { options: workspaceOptions, value: executionWorkspaceId, error: workspaceError, onChange: setExecutionWorkspace })] }), _jsxs("label", { className: "wf-field", children: [_jsx("span", { children: "\u521D\u59CB\u8F93\u5165\uFF08\u53EF\u9009\uFF09" }), _jsx("textarea", { rows: 3, placeholder: "\u4F20\u7ED9\u6D41\u7A0B\u5165\u53E3\u7684\u6587\u672C\uFF1B\u7559\u7A7A\u4F7F\u7528\u6D41\u7A0B\u8282\u70B9\u81EA\u5E26\u7684\u8F93\u5165", value: input, onChange: (e) => setInput(e.target.value) })] }), _jsx("div", { className: "wf-muted", children: "\u521B\u5EFA\u540E\u5B9E\u4F8B\u5904\u4E8E\u300C\u672A\u8FD0\u884C\u300D\u72B6\u6001\uFF0C\u9700\u8FDB\u5165\u5B9E\u4F8B\u753B\u5E03\u70B9\u51FB\u300C\u8FD0\u884C\u300D\u624D\u5F00\u59CB\u6267\u884C\u3002" }), error !== '' && _jsx("div", { className: "wf-modal__error", children: error })] }), _jsxs("div", { className: "wf-modal__foot", children: [_jsx("button", { type: "button", className: "wf-btn", onClick: onClose, disabled: busy, children: "\u53D6\u6D88" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--primary", onClick: () => void submit(), disabled: busy || loading, children: busy ? '创建中…' : '创建实例' })] })] }) }), overlayHost());
}
