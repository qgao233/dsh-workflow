import { tr } from '../i18n/index.js'
/**
 * Run history page: master-detail list/workbench aligned with the workflow and
 * instance list pages.
 *
 * @module components/RunsView
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { StoredRun } from '../store/canvas.js'
import { useCanvasStore } from '../store/canvas.js'
import { useAppStore } from '../store/app.js'
import { formatTime, instanceHttpError } from './instanceUi.js'
import { ResizableSplit } from './ResizableSplit.js'
import { IconDismiss } from './FluentIcons.js'
import { dialogConfirm } from './Dialog.js'
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js'
import { ListBatchBar } from './ListBatchBar.js'
import { useListSelection } from './listSelection.js'

interface RunMeta {
  runId: string
  workflowName: string
  runKind?: 'trial' | 'instance' | 'workflow'
  archived?: boolean
  trigger: 'manual' | 'cron' | 'listen'
  startedAt: string
  durationMs: number
  status: 'ok' | 'error'
  failed: number
  nodeCount: number
  scheduleId?: string
  nodeId?: string
  instanceId?: string
}

function seconds(ms: number): string {
  if (ms <= 0) return '0s'
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
}

function valueText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function triggerLabel(trigger: string): string {
  if (trigger === 'cron') return tr("定时")
  if (trigger === 'listen') return tr("监听")
  return tr("手动")
}

function runSourceLabel(run: { runKind?: string; trigger: string }): string {
  if (run.runKind === 'trial') return tr("试运行")
  if (run.runKind === 'instance') {
    const trigger = triggerLabel(run.trigger)
    return trigger === tr("手动") ? tr("实例运行") : tr('实例运行 · {trigger}', { trigger })
  }
  return triggerLabel(run.trigger)
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches
}

export function RunsView() {
  const [runs, setRuns] = useState<RunMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [trigger, setTrigger] = useState('')
  const [runKind, setRunKind] = useState('')
  const [archiveFilter, setArchiveFilter] = useState<'unarchived' | 'archived' | 'all'>('unarchived')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const selection = useListSelection()
  const [selectedId, setSelectedId] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [detail, setDetail] = useState<StoredRun | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ limit: 200 }),
      })
      const data = (await res.json().catch(() => ({}))) as { runs?: RunMeta[]; error?: string }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      setRuns(Array.isArray(data.runs) ? data.runs : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return runs.filter((run) => {
      if (trigger !== '' && run.trigger !== trigger) return false
      if (runKind !== '' && (run.runKind ?? 'workflow') !== runKind) return false
      const archived = run.archived === true
      if (archiveFilter === 'unarchived' && archived) return false
      if (archiveFilter === 'archived' && !archived) return false
      if (q === '') return true
      return (
        run.workflowName.toLowerCase().includes(q) ||
        run.runId.toLowerCase().includes(q) ||
        (run.instanceId ?? '').toLowerCase().includes(q) ||
        runSourceLabel(run).toLowerCase().includes(q)
      )
    })
  }, [runs, search, trigger, runKind, archiveFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const pagedRuns = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filtered, currentPage, pageSize],
  )

  useEffect(() => {
    setPage(1)
  }, [search, trigger, runKind, archiveFilter])

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const selectedRow = runs.find((run) => run.runId === selectedId) ?? null

  useEffect(() => {
    if (selectedId === '') {
      setDetail(null)
      setDetailError('')
      return
    }
    let cancelled = false
    setDetail(null)
    setDetailLoading(true)
    setDetailError('')
    void (async () => {
      try {
        const res = await fetch('/dsh-workflow/run-detail', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId: selectedId }),
        })
        const data = (await res.json().catch(() => ({}))) as { run?: StoredRun; error?: string }
        if (!res.ok || data.run === undefined) throw new Error(instanceHttpError(res.status, data.error))
        if (!cancelled) setDetail(data.run)
      } catch (err) {
        if (!cancelled) setDetailError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId])

  useEffect(() => {
    if (selectedId === '') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setSelectedId('')
        setSheetOpen(false)
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const index = filtered.findIndex((run) => run.runId === selectedId)
      if (index < 0) return
      const next = event.key === 'ArrowDown' ? Math.min(filtered.length - 1, index + 1) : Math.max(0, index - 1)
      if (next !== index && filtered[next] !== undefined) {
        event.preventDefault()
        setSelectedId(filtered[next].runId)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [filtered, selectedId])

  const selectRow = (runId: string): void => {
    setSelectedId(runId)
    if (isMobileViewport()) setSheetOpen(true)
  }

  const closePreview = (): void => {
    setSelectedId('')
    setSheetOpen(false)
  }

  const replay = (): void => {
    if (detail === null || detail.doc === null) return
    useCanvasStore.getState().showRun(detail)
    useAppStore.getState().openDesigner(useCanvasStore.getState().workflowId ?? null)
  }

  const archiveRuns = async (runIds: string[], archived: boolean, finishSelection: boolean): Promise<void> => {
    if (runIds.length === 0) return
    setError('')
    try {
      const res = await fetch('/dsh-workflow/runs/archive', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ runIds, archived }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      if (selectedId !== '' && runIds.includes(selectedId)) {
        if (archiveFilter !== 'all') {
          setSelectedId('')
          setDetail(null)
          setSheetOpen(false)
        } else if (detail !== null && detail.runId === selectedId) {
          setDetail({ ...detail, archived })
        }
      }
      if (finishSelection) selection.exit()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const batchDelete = async (): Promise<void> => {
    const runIds = [...selection.selected]
    if (runIds.length === 0) return
    const ok = await dialogConfirm(tr("批量删除运行记录"), {
      detail: tr('确定删除选中的 {count} 条运行记录吗？删除后不可恢复。', { count: runIds.length }),
      confirmText: tr("删除"),
      danger: true,
    })
    if (!ok) return
    setError('')
    try {
      const res = await fetch('/dsh-workflow/runs/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ runIds }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      if (runIds.includes(selectedId)) {
        setSelectedId('')
        setDetail(null)
        setSheetOpen(false)
      }
      selection.exit()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const renderWorkbench = (row: RunMeta | null, mobile = false) => {
    if (row === null) {
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__eyebrow">{tr("RUN · 运行记录")}</div>
          <div className="wf-workbench__empty">
            <p className="wf-workbench__empty-title">{tr("选择一个运行记录")}</p>
            <p>{tr("点击左侧列表项打开详情，按 ↑ / ↓ 可切换记录。")}</p>
          </div>
        </div>
      )
    }
    const current = detail !== null && detail.runId === row.runId ? detail : null
    return (
      <div className="wf-workbench">
        <div className="wf-workbench__head">
          <div className="wf-workbench__eyebrow">{tr("RUN · 运行记录")}</div>
          {!mobile && (
            <button
              className="wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close"
              onClick={closePreview}
              aria-label={tr("关闭预览")}
              title={tr("关闭预览")}
            >
              <IconDismiss size={16} />
            </button>
          )}
        </div>
        <div className="wf-workbench__title-row">
          <h2 className="wf-workbench__title">{row.workflowName}</h2>
          {row.archived === true && <span className="wf-run-kind wf-run-kind--archived">{tr("已归档")}</span>}
        </div>
        <p className="wf-workbench__desc">{row.runId}</p>
        <dl className="wf-workbench__meta">
          <div className="wf-workbench__kv">
            <dt>{tr("状态")}</dt>
            <dd>
              <span className={`wf-status wf-status--${row.status === 'ok' ? 'succeeded' : 'failed'}`}>
                {row.status === 'ok' ? tr("成功") : tr('{count} 节点失败', { count: row.failed })}
              </span>
            </dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("来源")}</dt>
            <dd>{runSourceLabel(row)}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("开始时间")}</dt>
            <dd>{formatTime(row.startedAt)}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("耗时")}</dt>
            <dd>{seconds(row.durationMs)}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("节点数")}</dt>
            <dd>{row.nodeCount}</dd>
          </div>
          {row.instanceId !== undefined && (
            <div className="wf-workbench__kv">
              <dt>{tr("实例")}</dt>
              <dd>{row.instanceId}</dd>
            </div>
          )}
        </dl>
        <div className="wf-actions wf-workbench__actions">
          <button
            className="wf-btn"
            onClick={() => void archiveRuns([row.runId], row.archived !== true, false)}
          >
            {row.archived === true ? tr("取消归档") : tr("归档")}
          </button>
          {row.instanceId !== undefined && (
            <button
              className="wf-btn"
              onClick={() => useAppStore.getState().openInstance(row.instanceId ?? null)}
            >
              {tr("打开实例")}</button>
          )}
          <button
            className="wf-btn wf-btn--primary"
            onClick={replay}
            disabled={current === null || current.doc === null}
            title={current === null || current.doc === null ? tr("这次运行没有可回放的流程定义") : tr("在画布中回放这次运行")}
          >
            {tr("在画布回放")}</button>
        </div>
        {detailLoading && selectedId === row.runId && <div className="wf-appempty">{tr("加载中…")}</div>}
        {detailError !== '' && selectedId === row.runId && <div className="wf-apperror">{detailError}</div>}
        {current !== null && (
          <div className="wf-run-detail__body">
            <table className="wf-run-table">
              <thead>
                <tr>
                  <th>{tr("节点")}</th>
                  <th>{tr("类型")}</th>
                  <th>{tr("状态")}</th>
                  <th>{tr("耗时")}</th>
                  <th>{tr("输出 / 错误")}</th>
                </tr>
              </thead>
              <tbody>
                {current.nodes.map((node) => {
                  const text = node.error ?? valueText(node.output)
                  const logs = (node.logs ?? []).join('\n')
                  return (
                    <tr key={node.id}>
                      <td className="wf-run-table__label">{node.label ?? node.id}</td>
                      <td className="wf-run-table__kind">{node.kind}</td>
                      <td>
                        <span className={`wf-run-table__status wf-run-table__status--${node.status}`}>
                          {node.status === 'ok' ? tr("成功") : node.status === 'error' ? tr("失败") : tr("跳过")}
                        </span>
                      </td>
                      <td className="wf-run-table__ms">{seconds(node.ms)}</td>
                      <td className="wf-run-table__out">
                        {text !== '' && <pre className="wf-run-table__pre">{text.length > 600 ? `${text.slice(0, 600)}…` : text}</pre>}
                        {logs !== '' && <pre className="wf-run-table__pre wf-run-table__pre--log">{logs.length > 600 ? `${logs.slice(0, 600)}…` : logs}</pre>}
                        {text === '' && logs === '' && <span className="wf-run-table__muted">—</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className="wf-run-detail__output">
              <div className="wf-run-detail__outputTitle">{tr("最终输出")}</div>
              <pre className="wf-run-detail__pre">{valueText(current.output) || tr("（这次运行没有返回值）")}</pre>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="wf-apppage">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">{tr("运行记录")}</h1>
          <div className="wf-apppage__sub">{tr("记录流程的试运行与实例运行结果，可在画布中回放")}</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void load()} disabled={loading}>
            {tr("刷新")}</button>
          {!selection.selecting && (
            <button className="wf-btn" onClick={selection.enter} disabled={filtered.length === 0}>
              {tr("选择")}</button>
          )}
        </div>
      </div>

      <ResizableSplit
        open={selectedId !== ''}
        storageKey="dsh-workflow:split:runs"
        right={renderWorkbench(selectedRow)}
        left={
          <>
            <div className="wf-instfilters">
              <input
                className="wf-input"
                placeholder={tr("搜索流程名称 / 运行 ID / 实例 ID")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="wf-select" value={trigger} onChange={(e) => setTrigger(e.target.value)} aria-label={tr("来源过滤")}>
                <option value="">{tr("全部来源")}</option>
                <option value="manual">{tr("手动")}</option>
                <option value="cron">{tr("定时")}</option>
                <option value="listen">{tr("监听")}</option>
              </select>
              <select className="wf-select" value={runKind} onChange={(e) => setRunKind(e.target.value)} aria-label={tr("运行类型过滤")}>
                <option value="">{tr("全部类型")}</option>
                <option value="trial">{tr("试运行")}</option>
                <option value="instance">{tr("实例运行")}</option>
              </select>
              <select
                className="wf-select"
                value={archiveFilter}
                onChange={(e) => setArchiveFilter(e.target.value as 'unarchived' | 'archived' | 'all')}
                aria-label={tr("归档过滤")}
              >
                <option value="unarchived">{tr("未归档")}</option>
                <option value="archived">{tr("已归档")}</option>
                <option value="all">{tr("全部记录")}</option>
              </select>
            </div>

            {selection.selecting && (
              <ListBatchBar
                totalOnPage={pagedRuns.length}
                selectedCount={selection.selected.size}
                allOnPageSelected={pagedRuns.length > 0 && pagedRuns.every((run) => selection.selected.has(run.runId))}
                onToggleAll={() => {
                  const ids = pagedRuns.map((run) => run.runId)
                  if (ids.length > 0 && ids.every((id) => selection.selected.has(id))) selection.remove(ids)
                  else selection.add(ids)
                }}
                onExit={selection.exit}
              >
                <button
                  type="button"
                  className="wf-btn wf-btn--xs"
                  disabled={selection.selected.size === 0}
                  onClick={() => void archiveRuns([...selection.selected], true, true)}
                >
                  {tr("批量归档")}</button>
                <button
                  type="button"
                  className="wf-btn wf-btn--xs"
                  disabled={selection.selected.size === 0}
                  onClick={() => void archiveRuns([...selection.selected], false, true)}
                >
                  {tr("批量取消归档")}</button>
                <button
                  type="button"
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  disabled={selection.selected.size === 0}
                  onClick={() => void batchDelete()}
                >
                  {tr("批量删除")}</button>
              </ListBatchBar>
            )}

            {error !== '' && <div className="wf-apperror">{error}</div>}

            <div className="wf-instlist">
              {loading ? (
                <div className="wf-appempty">{tr("加载中…")}</div>
              ) : filtered.length === 0 ? (
                <div className="wf-appempty">
                  <div>{runs.length === 0 ? tr("还没有运行记录") : tr("没有匹配的运行记录")}</div>
                </div>
              ) : (
                pagedRuns.map((run) => (
                  <div
                    key={run.runId}
                    className={[
                      'wf-instrow',
                      selectedId === run.runId ? 'wf-instrow--selected' : '',
                      selection.selecting ? 'wf-row--selecting' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (selection.selecting) selection.toggle(run.runId)
                      else selectRow(run.runId)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (selection.selecting) selection.toggle(run.runId)
                        else selectRow(run.runId)
                      }
                    }}
                  >
                    <div className="wf-instrow__top">
                      {selection.selecting && (
                        <input
                          type="checkbox"
                          className="wf-row-checkbox"
                          checked={selection.selected.has(run.runId)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => selection.toggle(run.runId)}
                          aria-label={tr('选择 {name}', { name: run.workflowName })}
                        />
                      )}
                      <span className="wf-instrow__title-group">
                        <span className="wf-instrow__title" title={`${run.workflowName} · ${run.runId}`}>
                          {run.workflowName}
                        </span>
                        {run.archived === true && <span className="wf-run-kind wf-run-kind--archived">{tr("已归档")}</span>}
                      </span>
                      <span className={`wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`}>
                        {run.status === 'ok' ? tr("成功") : tr('{count} 节点失败', { count: run.failed })}
                      </span>
                    </div>
                    <div className="wf-instrow__meta">
                      <span
                        className={
                          run.runKind === 'trial'
                            ? 'wf-run-kind wf-run-kind--trial'
                            : run.runKind === 'instance'
                              ? 'wf-run-kind wf-run-kind--instance'
                              : 'wf-run-kind'
                        }
                      >
                        {runSourceLabel(run)}
                      </span>
                      <span>{run.nodeCount} {tr("节点")}</span>
                      <span>{formatTime(run.startedAt)}</span>
                    </div>
                    <div className="wf-instrow__desc">
                      {run.runId} · {seconds(run.durationMs)}
                      {run.instanceId !== undefined ? tr(' · 实例 {id}', { id: run.instanceId }) : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPage(1)
              }}
            />
          </>
        }
      />

      {sheetOpen && selectedRow !== null && (
        <div
          className="wf-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSheetOpen(false)
          }}
        >
          <div className="wf-sheet" role="dialog" aria-label={tr("运行记录详情")}>
            <div className="wf-sheet__handle" />
            <div className="wf-sheet__head">
              <button className="wf-btn wf-btn--icon wf-btn--ghost" onClick={() => setSheetOpen(false)} aria-label={tr("关闭")}>
                <IconDismiss size={16} />
              </button>
            </div>
            {renderWorkbench(selectedRow, true)}
          </div>
        </div>
      )}
    </div>
  )
}
