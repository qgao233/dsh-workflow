import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Run history page: master-detail list/workbench aligned with the workflow and
 * instance list pages.
 *
 * @module components/RunsView
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCanvasStore } from '../store/canvas.js';
import { useAppStore } from '../store/app.js';
import { formatTime, instanceHttpError } from './instanceUi.js';
import { ResizableSplit } from './ResizableSplit.js';
import { IconDismiss } from './FluentIcons.js';
import { dialogConfirm } from './Dialog.js';
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js';
import { ListBatchBar } from './ListBatchBar.js';
import { useListSelection } from './listSelection.js';
function seconds(ms) {
    if (ms <= 0)
        return '0s';
    if (ms < 1000)
        return `${ms}ms`;
    return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}
function valueText(value) {
    if (value === undefined || value === null)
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
function triggerLabel(trigger) {
    if (trigger === 'cron')
        return tr("定时");
    if (trigger === 'listen')
        return tr("监听");
    return tr("手动");
}
function runSourceLabel(run) {
    if (run.runKind === 'trial')
        return tr("试运行");
    if (run.runKind === 'instance') {
        const trigger = triggerLabel(run.trigger);
        return trigger === tr("手动") ? tr("实例运行") : tr('实例运行 · {trigger}', { trigger });
    }
    return triggerLabel(run.trigger);
}
function isMobileViewport() {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
}
export function RunsView() {
    const [runs, setRuns] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [trigger, setTrigger] = useState('');
    const [runKind, setRunKind] = useState('');
    const [archiveFilter, setArchiveFilter] = useState('unarchived');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
    const selection = useListSelection();
    const [selectedId, setSelectedId] = useState('');
    const [sheetOpen, setSheetOpen] = useState(false);
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState('');
    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/dsh-workflow/runs', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ limit: 200 }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(instanceHttpError(res.status, data.error));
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
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return runs.filter((run) => {
            if (trigger !== '' && run.trigger !== trigger)
                return false;
            if (runKind !== '' && (run.runKind ?? 'workflow') !== runKind)
                return false;
            const archived = run.archived === true;
            if (archiveFilter === 'unarchived' && archived)
                return false;
            if (archiveFilter === 'archived' && !archived)
                return false;
            if (q === '')
                return true;
            return (run.workflowName.toLowerCase().includes(q) ||
                run.runId.toLowerCase().includes(q) ||
                (run.instanceId ?? '').toLowerCase().includes(q) ||
                runSourceLabel(run).toLowerCase().includes(q));
        });
    }, [runs, search, trigger, runKind, archiveFilter]);
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const pagedRuns = useMemo(() => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize), [filtered, currentPage, pageSize]);
    useEffect(() => {
        setPage(1);
    }, [search, trigger, runKind, archiveFilter]);
    useEffect(() => {
        if (page > totalPages)
            setPage(totalPages);
    }, [page, totalPages]);
    const selectedRow = runs.find((run) => run.runId === selectedId) ?? null;
    useEffect(() => {
        if (selectedId === '') {
            setDetail(null);
            setDetailError('');
            return;
        }
        let cancelled = false;
        setDetail(null);
        setDetailLoading(true);
        setDetailError('');
        void (async () => {
            try {
                const res = await fetch('/dsh-workflow/run-detail', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ runId: selectedId }),
                });
                const data = (await res.json().catch(() => ({})));
                if (!res.ok || data.run === undefined)
                    throw new Error(instanceHttpError(res.status, data.error));
                if (!cancelled)
                    setDetail(data.run);
            }
            catch (err) {
                if (!cancelled)
                    setDetailError(err instanceof Error ? err.message : String(err));
            }
            finally {
                if (!cancelled)
                    setDetailLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [selectedId]);
    useEffect(() => {
        if (selectedId === '')
            return;
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                setSelectedId('');
                setSheetOpen(false);
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
                return;
            const index = filtered.findIndex((run) => run.runId === selectedId);
            if (index < 0)
                return;
            const next = event.key === 'ArrowDown' ? Math.min(filtered.length - 1, index + 1) : Math.max(0, index - 1);
            if (next !== index && filtered[next] !== undefined) {
                event.preventDefault();
                setSelectedId(filtered[next].runId);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [filtered, selectedId]);
    const selectRow = (runId) => {
        setSelectedId(runId);
        if (isMobileViewport())
            setSheetOpen(true);
    };
    const closePreview = () => {
        setSelectedId('');
        setSheetOpen(false);
    };
    const replay = () => {
        if (detail === null || detail.doc === null)
            return;
        useCanvasStore.getState().showRun(detail);
        useAppStore.getState().openDesigner(useCanvasStore.getState().workflowId ?? null);
    };
    const archiveRuns = async (runIds, archived, finishSelection) => {
        if (runIds.length === 0)
            return;
        setError('');
        try {
            const res = await fetch('/dsh-workflow/runs/archive', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ runIds, archived }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(instanceHttpError(res.status, data.error));
            if (selectedId !== '' && runIds.includes(selectedId)) {
                if (archiveFilter !== 'all') {
                    setSelectedId('');
                    setDetail(null);
                    setSheetOpen(false);
                }
                else if (detail !== null && detail.runId === selectedId) {
                    setDetail({ ...detail, archived });
                }
            }
            if (finishSelection)
                selection.exit();
            await load();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    const batchDelete = async () => {
        const runIds = [...selection.selected];
        if (runIds.length === 0)
            return;
        const ok = await dialogConfirm(tr("批量删除运行记录"), {
            detail: tr('确定删除选中的 {count} 条运行记录吗？删除后不可恢复。', { count: runIds.length }),
            confirmText: tr("删除"),
            danger: true,
        });
        if (!ok)
            return;
        setError('');
        try {
            const res = await fetch('/dsh-workflow/runs/delete', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ runIds }),
            });
            const data = (await res.json().catch(() => ({})));
            if (!res.ok)
                throw new Error(instanceHttpError(res.status, data.error));
            if (runIds.includes(selectedId)) {
                setSelectedId('');
                setDetail(null);
                setSheetOpen(false);
            }
            selection.exit();
            await load();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    const renderWorkbench = (row, mobile = false) => {
        if (row === null) {
            return (_jsxs("div", { className: "wf-workbench", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: tr("RUN · 运行记录") }), _jsxs("div", { className: "wf-workbench__empty", children: [_jsx("p", { className: "wf-workbench__empty-title", children: tr("选择一个运行记录") }), _jsx("p", { children: tr("点击左侧列表项打开详情，按 ↑ / ↓ 可切换记录。") })] })] }));
        }
        const current = detail !== null && detail.runId === row.runId ? detail : null;
        return (_jsxs("div", { className: "wf-workbench", children: [_jsxs("div", { className: "wf-workbench__head", children: [_jsx("div", { className: "wf-workbench__eyebrow", children: tr("RUN · 运行记录") }), !mobile && (_jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close", onClick: closePreview, "aria-label": tr("关闭预览"), title: tr("关闭预览"), children: _jsx(IconDismiss, { size: 16 }) }))] }), _jsxs("div", { className: "wf-workbench__title-row", children: [_jsx("h2", { className: "wf-workbench__title", children: row.workflowName }), row.archived === true && _jsx("span", { className: "wf-run-kind wf-run-kind--archived", children: tr("已归档") })] }), _jsx("p", { className: "wf-workbench__desc", children: row.runId }), _jsxs("dl", { className: "wf-workbench__meta", children: [_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("状态") }), _jsx("dd", { children: _jsx("span", { className: `wf-status wf-status--${row.status === 'ok' ? 'succeeded' : 'failed'}`, children: row.status === 'ok' ? tr("成功") : tr('{count} 节点失败', { count: row.failed }) }) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("来源") }), _jsx("dd", { children: runSourceLabel(row) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("开始时间") }), _jsx("dd", { children: formatTime(row.startedAt) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("耗时") }), _jsx("dd", { children: seconds(row.durationMs) })] }), _jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("节点数") }), _jsx("dd", { children: row.nodeCount })] }), row.instanceId !== undefined && (_jsxs("div", { className: "wf-workbench__kv", children: [_jsx("dt", { children: tr("实例") }), _jsx("dd", { children: row.instanceId })] }))] }), _jsxs("div", { className: "wf-actions wf-workbench__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void archiveRuns([row.runId], row.archived !== true, false), children: row.archived === true ? tr("取消归档") : tr("归档") }), row.instanceId !== undefined && (_jsx("button", { className: "wf-btn", onClick: () => useAppStore.getState().openInstance(row.instanceId ?? null), children: tr("打开实例") })), _jsx("button", { className: "wf-btn wf-btn--primary", onClick: replay, disabled: current === null || current.doc === null, title: current === null || current.doc === null ? tr("这次运行没有可回放的流程定义") : tr("在画布中回放这次运行"), children: tr("在画布回放") })] }), detailLoading && selectedId === row.runId && _jsx("div", { className: "wf-appempty", children: tr("加载中…") }), detailError !== '' && selectedId === row.runId && _jsx("div", { className: "wf-apperror", children: detailError }), current !== null && (_jsxs("div", { className: "wf-run-detail__body", children: [_jsxs("table", { className: "wf-run-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: tr("节点") }), _jsx("th", { children: tr("类型") }), _jsx("th", { children: tr("状态") }), _jsx("th", { children: tr("耗时") }), _jsx("th", { children: tr("输出 / 错误") })] }) }), _jsx("tbody", { children: current.nodes.map((node) => {
                                        const text = node.error ?? valueText(node.output);
                                        const logs = (node.logs ?? []).join('\n');
                                        return (_jsxs("tr", { children: [_jsx("td", { className: "wf-run-table__label", children: node.label ?? node.id }), _jsx("td", { className: "wf-run-table__kind", children: node.kind }), _jsx("td", { children: _jsx("span", { className: `wf-run-table__status wf-run-table__status--${node.status}`, children: node.status === 'ok' ? tr("成功") : node.status === 'error' ? tr("失败") : tr("跳过") }) }), _jsx("td", { className: "wf-run-table__ms", children: seconds(node.ms) }), _jsxs("td", { className: "wf-run-table__out", children: [text !== '' && _jsx("pre", { className: "wf-run-table__pre", children: text.length > 600 ? `${text.slice(0, 600)}…` : text }), logs !== '' && _jsx("pre", { className: "wf-run-table__pre wf-run-table__pre--log", children: logs.length > 600 ? `${logs.slice(0, 600)}…` : logs }), text === '' && logs === '' && _jsx("span", { className: "wf-run-table__muted", children: "\u2014" })] })] }, node.id));
                                    }) })] }), _jsxs("div", { className: "wf-run-detail__output", children: [_jsx("div", { className: "wf-run-detail__outputTitle", children: tr("最终输出") }), _jsx("pre", { className: "wf-run-detail__pre", children: valueText(current.output) || tr("（这次运行没有返回值）") })] })] }))] }));
    };
    return (_jsxs("div", { className: "wf-apppage", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: tr("运行记录") }), _jsx("div", { className: "wf-apppage__sub", children: tr("记录流程的试运行与实例运行结果，可在画布中回放") })] }), _jsxs("div", { className: "wf-apppage__actions", children: [_jsx("button", { className: "wf-btn", onClick: () => void load(), disabled: loading, children: tr("刷新") }), !selection.selecting && (_jsx("button", { className: "wf-btn", onClick: selection.enter, disabled: filtered.length === 0, children: tr("选择") }))] })] }), _jsx(ResizableSplit, { open: selectedId !== '', storageKey: "dsh-workflow:split:runs", right: renderWorkbench(selectedRow), left: _jsxs(_Fragment, { children: [_jsxs("div", { className: "wf-instfilters", children: [_jsx("input", { className: "wf-input", placeholder: tr("搜索流程名称 / 运行 ID / 实例 ID"), value: search, onChange: (e) => setSearch(e.target.value) }), _jsxs("select", { className: "wf-select", value: trigger, onChange: (e) => setTrigger(e.target.value), "aria-label": tr("来源过滤"), children: [_jsx("option", { value: "", children: tr("全部来源") }), _jsx("option", { value: "manual", children: tr("手动") }), _jsx("option", { value: "cron", children: tr("定时") }), _jsx("option", { value: "listen", children: tr("监听") })] }), _jsxs("select", { className: "wf-select", value: runKind, onChange: (e) => setRunKind(e.target.value), "aria-label": tr("运行类型过滤"), children: [_jsx("option", { value: "", children: tr("全部类型") }), _jsx("option", { value: "trial", children: tr("试运行") }), _jsx("option", { value: "instance", children: tr("实例运行") })] }), _jsxs("select", { className: "wf-select", value: archiveFilter, onChange: (e) => setArchiveFilter(e.target.value), "aria-label": tr("归档过滤"), children: [_jsx("option", { value: "unarchived", children: tr("未归档") }), _jsx("option", { value: "archived", children: tr("已归档") }), _jsx("option", { value: "all", children: tr("全部记录") })] })] }), selection.selecting && (_jsxs(ListBatchBar, { totalOnPage: pagedRuns.length, selectedCount: selection.selected.size, allOnPageSelected: pagedRuns.length > 0 && pagedRuns.every((run) => selection.selected.has(run.runId)), onToggleAll: () => {
                                const ids = pagedRuns.map((run) => run.runId);
                                if (ids.length > 0 && ids.every((id) => selection.selected.has(id)))
                                    selection.remove(ids);
                                else
                                    selection.add(ids);
                            }, onExit: selection.exit, children: [_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: selection.selected.size === 0, onClick: () => void archiveRuns([...selection.selected], true, true), children: tr("批量归档") }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: selection.selected.size === 0, onClick: () => void archiveRuns([...selection.selected], false, true), children: tr("批量取消归档") }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", disabled: selection.selected.size === 0, onClick: () => void batchDelete(), children: tr("批量删除") })] })), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), _jsx("div", { className: "wf-instlist", children: loading ? (_jsx("div", { className: "wf-appempty", children: tr("加载中…") })) : filtered.length === 0 ? (_jsx("div", { className: "wf-appempty", children: _jsx("div", { children: runs.length === 0 ? tr("还没有运行记录") : tr("没有匹配的运行记录") }) })) : (pagedRuns.map((run) => (_jsxs("div", { className: [
                                    'wf-instrow',
                                    selectedId === run.runId ? 'wf-instrow--selected' : '',
                                    selection.selecting ? 'wf-row--selecting' : '',
                                ]
                                    .filter(Boolean)
                                    .join(' '), role: "button", tabIndex: 0, onClick: () => {
                                    if (selection.selecting)
                                        selection.toggle(run.runId);
                                    else
                                        selectRow(run.runId);
                                }, onKeyDown: (e) => {
                                    if (e.key === 'Enter') {
                                        if (selection.selecting)
                                            selection.toggle(run.runId);
                                        else
                                            selectRow(run.runId);
                                    }
                                }, children: [_jsxs("div", { className: "wf-instrow__top", children: [selection.selecting && (_jsx("input", { type: "checkbox", className: "wf-row-checkbox", checked: selection.selected.has(run.runId), onClick: (e) => e.stopPropagation(), onChange: () => selection.toggle(run.runId), "aria-label": tr('选择 {name}', { name: run.workflowName }) })), _jsxs("span", { className: "wf-instrow__title-group", children: [_jsx("span", { className: "wf-instrow__title", title: `${run.workflowName} · ${run.runId}`, children: run.workflowName }), run.archived === true && _jsx("span", { className: "wf-run-kind wf-run-kind--archived", children: tr("已归档") })] }), _jsx("span", { className: `wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`, children: run.status === 'ok' ? tr("成功") : tr('{count} 节点失败', { count: run.failed }) })] }), _jsxs("div", { className: "wf-instrow__meta", children: [_jsx("span", { className: run.runKind === 'trial'
                                                    ? 'wf-run-kind wf-run-kind--trial'
                                                    : run.runKind === 'instance'
                                                        ? 'wf-run-kind wf-run-kind--instance'
                                                        : 'wf-run-kind', children: runSourceLabel(run) }), _jsxs("span", { children: [run.nodeCount, " ", tr("节点")] }), _jsx("span", { children: formatTime(run.startedAt) })] }), _jsxs("div", { className: "wf-instrow__desc", children: [run.runId, " \u00B7 ", seconds(run.durationMs), run.instanceId !== undefined ? tr(' · 实例 {id}', { id: run.instanceId }) : ''] })] }, run.runId)))) }), _jsx(Pagination, { page: currentPage, pageSize: pageSize, total: filtered.length, onPageChange: setPage, onPageSizeChange: (size) => {
                                setPageSize(size);
                                setPage(1);
                            } })] }) }), sheetOpen && selectedRow !== null && (_jsx("div", { className: "wf-sheet-backdrop", role: "presentation", onClick: (e) => {
                    if (e.target === e.currentTarget)
                        setSheetOpen(false);
                }, children: _jsxs("div", { className: "wf-sheet", role: "dialog", "aria-label": tr("运行记录详情"), children: [_jsx("div", { className: "wf-sheet__handle" }), _jsx("div", { className: "wf-sheet__head", children: _jsx("button", { className: "wf-btn wf-btn--icon wf-btn--ghost", onClick: () => setSheetOpen(false), "aria-label": tr("关闭"), children: _jsx(IconDismiss, { size: 16 }) }) }), renderWorkbench(selectedRow, true)] }) }))] }));
}
