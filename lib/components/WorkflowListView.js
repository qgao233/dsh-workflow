import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Workflow list page: saved workflows (rename / delete / copy) plus read-only
 * built-in templates. Opening a row loads it into the designer.
 *
 * @module components/WorkflowListView
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { loadWorkflowFile } from './WorkflowLibrary.js';
import { formatTime } from './instanceUi.js';
export function WorkflowListView() {
    const openDesigner = useAppStore((s) => s.openDesigner);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [source, setSource] = useState('');
    const [busyId, setBusyId] = useState('');
    const refresh = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/workflows', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            setRows(Array.isArray(data.workflows) ? data.workflows : []);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rows.filter((r) => {
            if (source !== '' && (r.source ?? 'user') !== source)
                return false;
            if (q === '')
                return true;
            const haystack = `${r.name} ${r.id} ${r.description ?? ''}`;
            return haystack.toLowerCase().includes(q);
        });
    }, [rows, search, source]);
    const newWorkflow = () => {
        useCanvasStore.getState().newWorkflow();
        openDesigner(null);
    };
    const open = async (row) => {
        setBusyId(row.id);
        setError('');
        try {
            await loadWorkflowFile(row.id);
            openDesigner(row.id);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const copy = async (row) => {
        setBusyId(row.id);
        setError('');
        try {
            const res = await fetch(`/dsh-workflow/workflow?id=${encodeURIComponent(row.id)}`);
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || data.doc === undefined)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            const store = useCanvasStore.getState();
            store.importDocument({ ...data.doc, name: `${data.doc.name} 副本` }, null);
            openDesigner(null);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const rename = async (row) => {
        const next = window.prompt('重命名工作流', row.name);
        if (next === null)
            return;
        const trimmed = next.trim();
        if (trimmed === '')
            return;
        setBusyId(row.id);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/workflow/rename', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ id: row.id, name: trimmed }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const remove = async (row) => {
        if (!window.confirm(`删除工作流「${row.name}」？该操作不可恢复。`))
            return;
        setBusyId(row.id);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/workflow/delete', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ id: row.id }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(data.error ?? `HTTP ${res.status}`);
            if (useCanvasStore.getState().workflowId === row.id)
                useCanvasStore.getState().setWorkflowId(null);
            await refresh();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusyId('');
        }
    };
    const onImportFile = (file) => {
        if (!file)
            return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const doc = JSON.parse(String(reader.result));
                if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges))
                    throw new Error('文件缺少 nodes/edges');
                const store = useCanvasStore.getState();
                store.importDocument(doc, null);
                openDesigner(null);
            }
            catch (err) {
                setError('导入失败：' + (err instanceof Error ? err.message : String(err)));
            }
        };
        reader.readAsText(file);
    };
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: "\u5DE5\u4F5C\u6D41" }), _jsx("div", { className: "wf-apppage__sub", children: "\u7F16\u8F91\u6D41\u7A0B\u5B9A\u4E49\uFF1B\u5185\u7F6E\u793A\u4F8B\u53EA\u8BFB\uFF0C\u6253\u5F00\u540E\u53EF\u53E6\u5B58\u4E3A\u81EA\u5DF1\u7684\u5DE5\u4F5C\u6D41" })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void refresh(), disabled: loading, children: "\u5237\u65B0" }), _jsxs("label", { className: "wf-btn", children: ["\u5BFC\u5165", _jsx("input", { type: "file", accept: "application/json,.json", style: { display: 'none' }, onChange: (e) => {
                                            onImportFile(e.target.files?.[0]);
                                            e.target.value = '';
                                        } })] }), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: newWorkflow, children: "\u521B\u5EFA\u5DE5\u4F5C\u6D41" })] })] }), _jsxs("div", { className: "wf-instfilters", children: [_jsx("input", { className: "wf-input", placeholder: "\u641C\u7D22\u5DE5\u4F5C\u6D41\u540D\u79F0 / ID / \u63CF\u8FF0", value: search, onChange: (e) => setSearch(e.target.value) }), _jsxs("select", { className: "wf-select", value: source, onChange: (e) => setSource(e.target.value), "aria-label": "\u6765\u6E90\u8FC7\u6EE4", children: [_jsx("option", { value: "", children: "\u5168\u90E8\u6765\u6E90" }), _jsx("option", { value: "user", children: "\u7528\u6237\u5DE5\u4F5C\u6D41" }), _jsx("option", { value: "template", children: "\u5185\u7F6E\u793A\u4F8B" })] })] }), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-wflist wf-wftable", children: loading ? (_jsx("div", { className: "wf-appempty", children: "\u52A0\u8F7D\u4E2D\u2026" })) : filtered.length === 0 ? (_jsxs("div", { className: "wf-appempty", children: [_jsx("div", { children: "\u8FD8\u6CA1\u6709\u5DE5\u4F5C\u6D41" }), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: newWorkflow, children: "\u521B\u5EFA\u5DE5\u4F5C\u6D41" })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-wftable__head", children: [_jsx("span", { children: "\u5DE5\u4F5C\u6D41\u540D\u79F0" }), _jsx("span", { children: "\u6765\u6E90" }), _jsx("span", { children: "\u8282\u70B9 / \u8FDE\u7EBF" }), _jsx("span", { children: "\u63CF\u8FF0" }), _jsx("span", { children: "\u521B\u5EFA\u65F6\u95F4" }), _jsx("span", { children: "\u66F4\u65B0\u65F6\u95F4" }), _jsx("span", { children: "\u64CD\u4F5C" })] }), filtered.map((row) => (_jsxs("div", { className: "wf-wftrow", role: "button", tabIndex: 0, onClick: () => void open(row), children: [_jsx("span", { className: "wf-wftrow__name", title: `${row.name} · ${row.id}`, children: row.name }), _jsx("span", { className: "wf-wftrow__cell", children: _jsx("span", { className: row.source === 'template' ? 'wf-badge wf-badge--builtin' : 'wf-badge wf-badge--user', children: row.source === 'template' ? '内置' : '用户' }) }), _jsxs("span", { className: "wf-wftrow__cell", children: [row.nodeCount, " / ", row.edgeCount === undefined ? '—' : row.edgeCount] }), _jsx("span", { className: "wf-wftrow__cell", title: row.description, children: row.description !== undefined && row.description !== '' ? row.description : '—' }), _jsx("span", { className: "wf-wftrow__cell", children: formatTime(row.createdAt) }), _jsx("span", { className: "wf-wftrow__cell", children: formatTime(row.updatedAt) }), _jsxs("span", { className: "wf-wftrow__actions", onClick: (e) => e.stopPropagation(), children: [row.source !== 'template' && (_jsxs(_Fragment, { children: [_jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => void rename(row), disabled: busyId === row.id, children: "\u91CD\u547D\u540D" }), _jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => void copy(row), disabled: busyId === row.id, children: "\u590D\u5236" }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => void remove(row), disabled: busyId === row.id, children: "\u5220\u9664" })] })), row.source === 'template' && (_jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => void copy(row), disabled: busyId === row.id, children: "\u590D\u5236" }))] })] }, row.id)))] })) })] }));
}
