import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Automation page: one row per schedule/listen node occurrence, showing the
 * workflow and instance it belongs to plus its runtime/instance state.
 *
 * @module components/AutomationView
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/app.js';
import { INSTANCE_STATUS_LABEL, formatTime, instanceHttpError } from './instanceUi.js';
import { ResizableSplit } from './ResizableSplit.js';
import { IconDismiss } from './FluentIcons.js';
import { dialogConfirm } from './Dialog.js';
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js';
import { ListBatchBar } from './ListBatchBar.js';
import { useListSelection } from './listSelection.js';
async function postJson(path, body) {
    const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({})));
    if (!response.ok)
        throw new Error(instanceHttpError(response.status, data.error));
    return data;
}
function isMobileViewport() {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
}
function kindLabel(kind) {
    return kind === 'schedule' ? tr("定时") : tr("监听");
}
function nodeStateLabel(status) {
    switch (status) {
        case 'working':
            return tr("运行中");
        case 'approved':
            return tr("已就绪");
        case 'failed':
            return tr("失败");
        case 'skipped':
            return tr("已跳过");
        case 'in_review':
            return tr("待评审");
        case 'changes_requested':
            return tr("需修改");
        default:
            return tr("未开始");
    }
}
function configSummary(item) {
    if (item.kind === 'schedule') {
        const parts = [item.cron.trim() === '' ? tr("未配置 Cron") : item.cron.trim()];
        if (item.timezone.trim() !== '')
            parts.push(item.timezone.trim());
        return parts.join(' · ');
    }
    const interval = item.minIntervalMs.trim() === '' ? '500' : item.minIntervalMs.trim();
    const firstLine = item.code.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
    const preview = firstLine === '' ? tr("未配置监听脚本") : firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;
    return tr('最小间隔 {interval}ms · {preview}', { interval, preview });
}
export function AutomationView() {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [view, setView] = useState('schedule');
    const [search, setSearch] = useState('');
    const [workflowFilter, setWorkflowFilter] = useState('');
    const [instanceFilter, setInstanceFilter] = useState('');
    const [instanceStatusFilter, setInstanceStatusFilter] = useState('');
    const [nodeStatusFilter, setNodeStatusFilter] = useState('');
    const [runtimeFilter, setRuntimeFilter] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
    const [selectedKey, setSelectedKey] = useState('');
    const [sheetOpen, setSheetOpen] = useState(false);
    const selection = useListSelection();
    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await postJson('/dsh-workflow/automations', {});
            setItems(Array.isArray(data.automations) ? data.automations : []);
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
    const workflowOptions = useMemo(() => [...new Set(items.map((item) => item.workflowName))].sort((a, b) => a.localeCompare(b)), [items]);
    const instanceOptions = useMemo(() => {
        const map = new Map();
        for (const item of items)
            map.set(item.instanceId, item.instanceName);
        return [...map.entries()].map(([id, name]) => ({ id, name }));
    }, [items]);
    const visibleItems = useMemo(() => {
        const q = search.trim().toLowerCase();
        return items.filter((item) => {
            if (item.kind !== view)
                return false;
            if (workflowFilter !== '' && item.workflowName !== workflowFilter)
                return false;
            if (instanceFilter !== '' && item.instanceId !== instanceFilter)
                return false;
            if (instanceStatusFilter !== '' && item.instanceStatus !== instanceStatusFilter)
                return false;
            if (nodeStatusFilter !== '' && item.nodeStatus !== nodeStatusFilter)
                return false;
            if (runtimeFilter === 'active' && !item.runtimeActive)
                return false;
            if (runtimeFilter === 'inactive' && item.runtimeActive)
                return false;
            if (q === '')
                return true;
            const haystack = `${item.label} ${item.workflowName} ${item.instanceName} ${item.instanceId} ${configSummary(item)}`;
            return haystack.toLowerCase().includes(q);
        });
    }, [items, view, search, workflowFilter, instanceFilter, instanceStatusFilter, nodeStatusFilter, runtimeFilter]);
    const totalPages = Math.max(1, Math.ceil(visibleItems.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const pagedItems = useMemo(() => visibleItems.slice((currentPage - 1) * pageSize, currentPage * pageSize), [visibleItems, currentPage, pageSize]);
    useEffect(() => {
        setPage(1);
    }, [view, search, workflowFilter, instanceFilter, instanceStatusFilter, nodeStatusFilter, runtimeFilter]);
    useEffect(() => {
        if (page > totalPages)
            setPage(totalPages);
    }, [page, totalPages]);
    const selectedItem = items.find((item) => item.key === selectedKey) ?? null;
    const selectedRow = pagedItems.find((item) => item.key === selectedKey) ?? selectedItem;
    useEffect(() => {
        if (selectedKey === '' || items.some((item) => item.key === selectedKey))
            return;
        setSelectedKey('');
        setSheetOpen(false);
    }, [items, selectedKey]);
    const selectItem = (key) => {
        setSelectedKey(key);
        if (isMobileViewport())
            setSheetOpen(true);
    };
    const closePreview = () => {
        setSelectedKey('');
        setSheetOpen(false);
    };
    const instanceAction = async (instanceId, action) => {
        setBusy(true);
        setError('');
        try {
            await postJson('/dsh-workflow/instances/action', {
                instanceId,
                action,
                ...(action === 'cancel' ? { payload: { reason: tr("用户在自动化页停止实例") } } : {}),
            });
            await load();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    const batchInstanceAction = async (action) => {
        const targets = items.filter((item) => selection.selected.has(item.key));
        const ids = [...new Set(targets.map((item) => item.instanceId))];
        const byId = new Map(items.map((item) => [item.instanceId, item]));
        const applicable = ids.filter((id) => {
            const status = byId.get(id)?.instanceStatus;
            if (action === 'run')
                return status !== undefined && status !== 'running' && status !== 'waiting';
            return status === 'running' || status === 'waiting';
        });
        if (applicable.length === 0)
            return;
        if (action === 'cancel') {
            const ok = await dialogConfirm(tr("批量停止实例"), {
                detail: tr('确定停止选中的 {count} 个实例吗？将停止其定时/监听运行时并从运行时移除。', { count: applicable.length }),
                confirmText: tr("停止"),
                danger: true,
            });
            if (!ok)
                return;
        }
        setBusy(true);
        setError('');
        const failures = [];
        for (const id of applicable) {
            try {
                await postJson('/dsh-workflow/instances/action', {
                    instanceId: id,
                    action,
                    ...(action === 'cancel' ? { payload: { reason: tr("用户在自动化页批量停止实例") } } : {}),
                });
            }
            catch (err) {
                failures.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (failures.length > 0)
            setError(tr('部分操作失败：{failures}', { failures: failures.join(tr('；')) }));
        selection.exit();
        setBusy(false);
        await load();
    };
    const renderWorkbench = (mobile = false) => {
        const item = selectedItem;
        if (item === null) {
            return (_jsxs("div", { className: "wf-workbench", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: tr("AUTOMATION · 自动化节点") }), _jsxs("div", { className: "wf-workbench__empty", children: [_jsx("p", { className: "wf-workbench__empty-title", children: tr("选择一个自动化节点") }), _jsx("p", { children: tr("点击左侧记录查看节点配置、所属流程与实例。") })] })] }));
        }
        const runtimeText = item.instanceStatus === 'running'
            ? item.runtimeActive
                ? tr("运行时已启动")
                : tr("实例运行中（节点未激活）")
            : tr('未启动（实例{status}）', { status: INSTANCE_STATUS_LABEL[item.instanceStatus] });
        return (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: tr("AUTOMATION · 自动化节点") }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": tr("关闭预览"), children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsxs("div", { className: "wf-workbench__title-row", children: [_jsx("h2", { className: "wf-workbench__title", children: item.label }), _jsx("span", { className: `wf-run-kind ${item.kind === 'schedule' ? 'wf-run-kind--trial' : 'wf-run-kind--instance'}`, children: kindLabel(item.kind) }), item.runtimeActive && _jsx("span", { className: "wf-runtime-badge", children: tr("运行中") })] }), _jsx("p", { className: "wf-workbench__desc", children: configSummary(item) }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("所属流程") }), _jsx("dd", { children: item.workflowName })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("所属实例") }), _jsx("dd", { children: item.instanceName })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("实例状态") }), _jsx("dd", { children: _jsx("span", { className: `wf-status wf-status--${item.instanceStatus}`, children: INSTANCE_STATUS_LABEL[item.instanceStatus] }) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("运行状态") }), _jsx("dd", { children: runtimeText })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("节点状态") }), _jsxs("dd", { children: [nodeStateLabel(item.nodeStatus), item.nodeError !== null && item.nodeError !== '' ? ` · ${item.nodeError}` : ''] })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("节点 ID") }), _jsx("dd", { children: item.nodeId })] }), _jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: tr("实例 ID") }), _jsx("dd", { children: item.instanceId })] }), item.kind === 'schedule' ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: "Cron" }), _jsx("dd", { children: item.cron.trim() === '' ? '—' : item.cron })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("时区") }), _jsx("dd", { children: item.timezone.trim() === '' ? tr("系统默认时区") : item.timezone })] }), item.text.trim() !== '' && (_jsxs("div", { className: "wf-workbench__kv wf-workbench__kv--wide", children: [_jsx("dt", { children: tr("任务文字") }), _jsx("dd", { children: item.text })] }))] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("最小触发间隔") }), _jsxs("dd", { children: [item.minIntervalMs.trim() === '' ? '500' : item.minIntervalMs, " ms"] })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("监听进程") }), _jsx("dd", { children: item.listenerPid === null ? tr("未启动") : tr('pid {pid} · 排队 {queued}', { pid: item.listenerPid, queued: item.listenerQueued }) })] })] })), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("创建时间") }), _jsx("dd", { children: formatTime(item.createdAt) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("更新时间") }), _jsx("dd", { children: formatTime(item.updatedAt) })] })] }), item.kind === 'listen' && item.code.trim() !== '' && (_jsx("pre", { className: "wf-summary__pre", children: item.code })), _jsxs("div", { className: "wf-actions wf-workbench__actions", children: [_jsx("button", { className: "wf-btn wf-btn--primary", onClick: () => useAppStore.getState().openInstance(item.instanceId), children: tr("打开实例") }), item.instanceStatus === 'running' ? (_jsx("button", { className: "wf-btn wf-btn--danger", disabled: busy, onClick: () => void instanceAction(item.instanceId, 'cancel'), children: tr("停止实例") })) : item.instanceStatus === 'waiting' ? null : (_jsx("button", { className: "wf-btn", disabled: busy, onClick: () => void instanceAction(item.instanceId, 'run'), children: tr("运行实例") }))] })] }));
    };
    const selectedInstances = items.filter((item) => selection.selected.has(item.key));
    const selectedInstanceIds = [...new Set(selectedInstances.map((item) => item.instanceId))];
    const selectedById = new Map(selectedInstances.map((item) => [item.instanceId, item]));
    const runnableSelected = selectedInstanceIds.some((id) => {
        const status = selectedById.get(id)?.instanceStatus;
        return status !== undefined && status !== 'running' && status !== 'waiting';
    });
    const stoppableSelected = selectedInstanceIds.some((id) => {
        const status = selectedById.get(id)?.instanceStatus;
        return status === 'running' || status === 'waiting';
    });
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: tr("自动化") }), _jsx("div", { className: "wf-apppage__sub", children: tr("展示各流程实例中的定时 / 监听节点及其所属流程、实例与运行状态") })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void load(), disabled: loading || busy, children: tr("刷新") }), !selection.selecting && (_jsx("button", { className: "wf-btn", onClick: selection.enter, disabled: visibleItems.length === 0, children: tr("选择") }))] })] }), _jsx(ResizableSplit, { open: selectedKey !== '', storageKey: "dsh-workflow:split:automation", right: renderWorkbench(), left: _jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-instfilters", children: [_jsxs("div", { className: "wf-seg", role: "tablist", "aria-label": tr("自动化节点类型"), children: [_jsxs("button", { type: "button", className: view === 'schedule' ? 'wf-seg__btn is-active' : 'wf-seg__btn', onClick: () => {
                                                setView('schedule');
                                                setPage(1);
                                                selection.exit();
                                                closePreview();
                                            }, children: [tr("定时（"), items.filter((item) => item.kind === 'schedule').length, "\uFF09"] }), _jsxs("button", { type: "button", className: view === 'listen' ? 'wf-seg__btn is-active' : 'wf-seg__btn', onClick: () => {
                                                setView('listen');
                                                setPage(1);
                                                selection.exit();
                                                closePreview();
                                            }, children: [tr("监听（"), items.filter((item) => item.kind === 'listen').length, "\uFF09"] })] }), _jsx("input", { className: "wf-input", placeholder: tr("搜索节点 / 流程 / 实例"), value: search, onChange: (e) => setSearch(e.target.value) }), _jsxs("select", { className: "wf-select", value: workflowFilter, onChange: (e) => setWorkflowFilter(e.target.value), "aria-label": tr("流程过滤"), children: [_jsx("option", { value: "", children: tr("全部流程") }), workflowOptions.map((name) => (_jsx("option", { value: name, children: name }, name)))] }), _jsxs("select", { className: "wf-select", value: instanceFilter, onChange: (e) => setInstanceFilter(e.target.value), "aria-label": tr("实例过滤"), children: [_jsx("option", { value: "", children: tr("全部实例") }), instanceOptions.map((instance) => (_jsx("option", { value: instance.id, children: instance.name }, instance.id)))] }), _jsxs("select", { className: "wf-select", value: instanceStatusFilter, onChange: (e) => setInstanceStatusFilter(e.target.value), "aria-label": tr("实例状态过滤"), children: [_jsx("option", { value: "", children: tr("全部实例状态") }), ['idle', 'running', 'waiting', 'succeeded', 'failed', 'cancelled'].map((status) => (_jsx("option", { value: status, children: INSTANCE_STATUS_LABEL[status] }, status)))] }), _jsxs("select", { className: "wf-select", value: nodeStatusFilter, onChange: (e) => setNodeStatusFilter(e.target.value), "aria-label": tr("节点状态过滤"), children: [_jsx("option", { value: "", children: tr("全部节点状态") }), ['pending', 'working', 'approved', 'failed', 'skipped', 'in_review', 'changes_requested'].map((status) => (_jsx("option", { value: status, children: nodeStateLabel(status) }, status)))] }), _jsxs("select", { className: "wf-select", value: runtimeFilter, onChange: (e) => setRuntimeFilter(e.target.value), "aria-label": tr("运行状态过滤"), children: [_jsx("option", { value: "", children: tr("全部运行状态") }), _jsx("option", { value: "active", children: tr("运行时已启动") }), _jsx("option", { value: "inactive", children: tr("未启动") })] })] }), selection.selecting && (_jsxs(ListBatchBar, { totalOnPage: pagedItems.length, selectedCount: selection.selected.size, allOnPageSelected: pagedItems.length > 0 && pagedItems.every((item) => selection.selected.has(item.key)), onToggleAll: () => {
                                const ids = pagedItems.map((item) => item.key);
                                if (ids.length > 0 && ids.every((id) => selection.selected.has(id)))
                                    selection.remove(ids);
                                else
                                    selection.add(ids);
                            }, onExit: selection.exit, children: [_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: busy || !runnableSelected, onClick: () => void batchInstanceAction('run'), children: tr("批量运行实例") }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: busy || !stoppableSelected, onClick: () => void batchInstanceAction('cancel'), children: tr("批量停止实例") })] })), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-instlist", children: loading ? (_jsx("div", { className: "wf-appempty", children: tr("加载中…") })) : visibleItems.length === 0 ? (_jsx("div", { className: "wf-appempty", children: view === 'schedule' ? tr("暂无定时节点") : tr("暂无监听节点") })) : (pagedItems.map((item) => (_jsxs("div", { className: [
                                    'wf-instrow',
                                    selectedKey === item.key ? 'wf-instrow--selected' : '',
                                    selection.selecting ? 'wf-row--selecting' : '',
                                ]
                                    .filter(Boolean)
                                    .join(' '), role: "button", tabIndex: 0, onClick: () => {
                                    if (selection.selecting)
                                        selection.toggle(item.key);
                                    else
                                        selectItem(item.key);
                                }, onKeyDown: (e) => {
                                    if (e.key === 'Enter') {
                                        if (selection.selecting)
                                            selection.toggle(item.key);
                                        else
                                            selectItem(item.key);
                                    }
                                }, children: [_jsxs("div", { className: "wf-instrow__top", children: [selection.selecting && (_jsx("input", { type: "checkbox", className: "wf-row-checkbox", checked: selection.selected.has(item.key), onClick: (e) => e.stopPropagation(), onChange: () => selection.toggle(item.key), "aria-label": tr('选择 {name}', { name: item.label }) })), _jsxs("span", { className: "wf-instrow__title-group", children: [_jsx("span", { className: "wf-instrow__title", title: item.label, children: item.label }), _jsx("span", { className: `wf-run-kind ${item.kind === 'schedule' ? 'wf-run-kind--trial' : 'wf-run-kind--instance'}`, children: kindLabel(item.kind) })] }), _jsx("span", { className: `wf-status wf-status--${item.instanceStatus === 'running' && item.runtimeActive
                                                    ? 'running'
                                                    : item.instanceStatus}`, children: item.instanceStatus === 'running' && item.runtimeActive
                                                    ? tr("运行中")
                                                    : INSTANCE_STATUS_LABEL[item.instanceStatus] })] }), _jsxs("div", { className: "wf-instrow__meta", children: [_jsxs("span", { children: [tr("流程："), item.workflowName] }), _jsxs("span", { children: [tr("实例："), item.instanceName] }), _jsx("span", { children: configSummary(item) })] }), _jsxs("div", { className: "wf-instrow__desc", children: [item.runtimeActive
                                                ? tr("运行时已启动")
                                                : item.instanceStatus === 'running'
                                                    ? tr("实例运行中（节点未激活）")
                                                    : tr('实例{status}', { status: INSTANCE_STATUS_LABEL[item.instanceStatus] }), item.nodeError !== null && item.nodeError !== '' ? ` · ${item.nodeError}` : ''] })] }, item.key)))) }), _jsx(Pagination, { page: currentPage, pageSize: pageSize, total: visibleItems.length, onPageChange: setPage, onPageSizeChange: (size) => {
                                setPageSize(size);
                                setPage(1);
                            } })] }) }), sheetOpen && selectedRow !== null && (_jsx("div", { className: "wf-sheet-backdrop", role: "presentation", onClick: (e) => {
                    if (e.target === e.currentTarget)
                        setSheetOpen(false);
                }, children: _jsxs("div", { className: "wf-sheet", role: "dialog", "aria-label": tr("自动化节点详情"), children: [_jsx("div", { className: "wf-sheet__handle" }), _jsx("div", { className: "wf-sheet__head", children: _jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost", onClick: () => setSheetOpen(false), "aria-label": tr("关闭"), children: _jsx(IconDismiss, { size: 16 }) }) }), renderWorkbench(true)] }) }))] }));
}
