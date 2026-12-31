import { tr } from '../i18n/index.js'
/**
 * Instance list page: searchable / filterable list of workflow instances.
 * Desktop uses a 440px master list + preview workbench that opens only after
 * an item is selected; action buttons travel between item and preview, with
 * other item actions fading in/out. Mobile uses cards + bottom sheet + dock.
 *
 * @module components/InstanceListView
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import type { InstanceSummary } from '../instance.js'
import { useAppStore } from '../store/app.js'
import { LaunchInstanceDialog } from './LaunchInstanceDialog.js'
import {
  INSTANCE_STATUS_LABEL,
  INSTANCE_TRIGGER_LABEL,
  formatTime,
  instanceHttpError,
  runtimeBadgeLabel,
  runtimeBadgeTitle,
} from './instanceUi.js'
import { IconDismiss } from './FluentIcons.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ActionMoveLayer } from './ActionMoveLayer.js'
import { dialogConfirm } from './Dialog.js'
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js'
import { ListBatchBar } from './ListBatchBar.js'
import { useListSelection } from './listSelection.js'

const FETCH_LIMIT = 100

interface ActionOverlay {
  kind: 'open' | 'close'
  from: DOMRect
  to: DOMRect
  row: InstanceSummary
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches
}

function CreateInstanceIcon() {
  return (
    <svg
      className="wf-btn__icon"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  )
}

export function InstanceListView() {
  const openInstance = useAppStore((s) => s.openInstance)
  const [rows, setRows] = useState<InstanceSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [batchBusy, setBatchBusy] = useState(false)
  const selection = useListSelection()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [trigger, setTrigger] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [busyId, setBusyId] = useState('')
  const [rowBusyAction, setRowBusyAction] = useState<'' | 'run' | 'cancel' | 'delete'>('')
  const [showLaunch, setShowLaunch] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [previewActionsVisible, setPreviewActionsVisible] = useState(false)
  const [pendingTargetId, setPendingTargetId] = useState('')
  const [instantRevealId, setInstantRevealId] = useState('')
  const [overlay, setOverlay] = useState<ActionOverlay | null>(null)

  const rowActionRefs = useRef(new Map<string, HTMLDivElement | null>())
  const previewActionsRef = useRef<HTMLDivElement | null>(null)
  const pendingOpenRef = useRef<{ rowId: string; from: DOMRect; row: InstanceSummary } | null>(null)
  const pendingCloseRef = useRef<{ rowId: string; from: DOMRect; row: InstanceSummary } | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const all: InstanceSummary[] = []
      let cursor: string | undefined
      let guard = 0
      do {
        const res = await fetch('/dsh-workflow/instances/list', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            limit: FETCH_LIMIT,
            ...(search.trim() === '' ? {} : { search: search.trim() }),
            ...(status === '' ? {} : { status }),
            ...(trigger === '' ? {} : { trigger }),
            ...(fromDate === '' ? {} : { from: `${fromDate}T00:00:00` }),
            ...(toDate === '' ? {} : { to: `${toDate}T23:59:59` }),
            ...(cursor === undefined ? {} : { cursor }),
          }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          instances?: InstanceSummary[]
          nextCursor?: string
          error?: string
        }
        if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
        const list = Array.isArray(data.instances) ? data.instances : []
        all.push(...list)
        cursor = list.length === 0 ? undefined : data.nextCursor
        guard += 1
        if (guard >= 50) cursor = undefined
      } while (cursor !== undefined && cursor !== '')
      setRows(all)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [search, status, trigger, fromDate, toDate])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [search, status, trigger, fromDate, toDate])

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const pagedRows = useMemo(
    () => rows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [rows, currentPage, pageSize],
  )

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  useEffect(() => {
    if (selectedId === '' || rows.some((row) => row.id === selectedId)) return
    pendingOpenRef.current = null
    pendingCloseRef.current = null
    setOverlay(null)
    setSelectedId('')
    setPreviewActionsVisible(false)
    setPendingTargetId('')
    setInstantRevealId('')
    setSheetOpen(false)
  }, [rows, selectedId])

  useLayoutEffect(() => {
    if (selectedId !== '') {
      const pending = pendingOpenRef.current
      if (pending === null || pending.rowId !== selectedId) {
        if (pendingOpenRef.current === null) setPreviewActionsVisible(true)
        return
      }
      pendingOpenRef.current = null
      const target = previewActionsRef.current?.getBoundingClientRect()
      if (target !== undefined && target.width > 0 && pending.from.width > 0) {
        setOverlay({ kind: 'open', from: pending.from, to: target, row: pending.row })
        setPreviewActionsVisible(false)
      } else {
        setPreviewActionsVisible(true)
      }
      return
    }
    const pending = pendingCloseRef.current
    if (pending === null) return
    pendingCloseRef.current = null
    const targetEl = rowActionRefs.current.get(pending.rowId)
    const target = targetEl?.getBoundingClientRect()
    if (target !== undefined && target.width > 0 && pending.from.width > 0) {
      setOverlay({ kind: 'close', from: pending.from, to: target, row: pending.row })
    } else {
      setPendingTargetId('')
    }
  }, [selectedId])

  const closeSheet = useCallback((): void => {
    setSheetOpen(false)
    setSelectedId('')
    setPreviewActionsVisible(false)
    setPendingTargetId('')
  }, [])

  function closePreview(): void {
    if (selectedId === '') return
    const row = rows.find((item) => item.id === selectedId) ?? null
    const from = previewActionsRef.current?.getBoundingClientRect()
    setInstantRevealId('')
    setSelectedId('')
    setPreviewActionsVisible(false)
    if (row !== null && from !== undefined && from.width > 0) {
      pendingCloseRef.current = { rowId: row.id, from, row }
      setPendingTargetId(row.id)
    } else {
      pendingCloseRef.current = null
      setPendingTargetId('')
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && selectedId !== '') {
        closePreview()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      if (selectedId === '') return
      const target = event.target as HTMLElement | null
      if (target !== null) {
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return
        if (target.isContentEditable) return
      }
      if (rows.length === 0) return
      event.preventDefault()
      const current = Math.max(0, rows.findIndex((row) => row.id === selectedId))
      const next = event.key === 'ArrowDown'
        ? Math.min(rows.length - 1, current + 1)
        : Math.max(0, current - 1)
      if (rows[next].id !== selectedId) {
        setPreviewActionsVisible(true)
        setSelectedId(rows[next].id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, selectedId])

  const runRowAction = async (id: string, action: 'run' | 'cancel' | 'delete'): Promise<void> => {
    const row = rows.find((item) => item.id === id)
    const longRunning = row?.status === 'running'
    if (action !== 'run') {
      const confirmText =
        action === 'delete'
          ? tr('确定删除实例「{name}」吗？删除后不可恢复（不影响流程定义）。', { name: row?.name ?? id })
          : row?.status === 'running'
            ? tr('确定停止实例「{name}」吗？将停止其定时/监听运行时并从运行时移除。', { name: row?.name ?? id })
            : tr("确定取消这个实例吗？")
      const ok = await dialogConfirm(longRunning ? tr("停止实例") : action === 'delete' ? tr("删除实例") : tr("取消实例"), {
        detail: confirmText,
        confirmText: action === 'delete' ? tr("删除") : longRunning ? tr("停止") : tr("取消"),
        danger: true,
      })
      if (!ok) return
    }
    setBusyId(id)
    setRowBusyAction(action)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/instances/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          instanceId: id,
          action,
          ...(action === 'run' && row?.revision !== undefined ? { expectedRevision: row.revision } : {}),
          ...(action === 'cancel' ? { payload: { reason: tr("用户从列表取消") } } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      if (action === 'delete') {
        closeSheet()
        closePreview()
      }
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
      setRowBusyAction('')
    }
  }

  const openPreview = (row: InstanceSummary): void => {
    if (selectedId === row.id) return
    // Switching between items while the preview is already open is instant.
    if (selectedId !== '') {
      pendingOpenRef.current = null
      setOverlay(null)
      setPendingTargetId('')
      setPreviewActionsVisible(true)
      setSelectedId(row.id)
      return
    }
    const sourceEl = rowActionRefs.current.get(row.id)
    const from = sourceEl?.getBoundingClientRect()
    pendingOpenRef.current = from !== undefined && from.width > 0 ? { rowId: row.id, from, row } : null
    setPreviewActionsVisible(false)
    setSelectedId(row.id)
  }

  const selectRow = (row: InstanceSummary): void => {
    if (isMobileViewport()) {
      setSelectedId(row.id)
      setSheetOpen(true)
      setPreviewActionsVisible(true)
      return
    }
    openPreview(row)
  }

  const selectedRow = rows.find((row) => row.id === selectedId) ?? null

  const batchRun = async (): Promise<void> => {
    const targets = rows.filter(
      (row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting',
    )
    if (targets.length === 0) return
    setBatchBusy(true)
    setError('')
    const failures: string[] = []
    for (const row of targets) {
      try {
        const res = await fetch('/dsh-workflow/instances/action', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ instanceId: row.id, action: 'run', expectedRevision: row.revision }),
        })
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      } catch (err) {
        failures.push(`${row.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length > 0) setError(tr('部分运行失败：{failures}', { failures: failures.join(tr('；')) }))
    selection.exit()
    setBatchBusy(false)
    await load()
  }

  const batchCancel = async (): Promise<void> => {
    const targets = rows.filter(
      (row) => selection.selected.has(row.id) && (row.status === 'running' || row.status === 'waiting'),
    )
    if (targets.length === 0) return
    const ok = await dialogConfirm(tr("批量停止实例"), {
      detail: tr('确定停止选中的 {count} 个实例吗？将停止其定时/监听运行时并从运行时移除。', { count: targets.length }),
      confirmText: tr("停止"),
      danger: true,
    })
    if (!ok) return
    setBatchBusy(true)
    setError('')
    const failures: string[] = []
    for (const row of targets) {
      try {
        const res = await fetch('/dsh-workflow/instances/action', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ instanceId: row.id, action: 'cancel', payload: { reason: tr("批量停止") } }),
        })
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      } catch (err) {
        failures.push(`${row.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length > 0) setError(tr('部分停止失败：{failures}', { failures: failures.join(tr('；')) }))
    selection.exit()
    setBatchBusy(false)
    await load()
  }

  const batchDelete = async (): Promise<void> => {
    const targets = rows.filter(
      (row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting',
    )
    if (targets.length === 0) return
    const ok = await dialogConfirm(tr("批量删除实例"), {
      detail: tr('确定删除选中的 {count} 个实例吗？删除后不可恢复（不影响流程定义）。', { count: targets.length }),
      confirmText: tr("删除"),
      danger: true,
    })
    if (!ok) return
    setBatchBusy(true)
    setError('')
    const failures: string[] = []
    for (const row of targets) {
      try {
        const res = await fetch('/dsh-workflow/instances/action', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ instanceId: row.id, action: 'delete' }),
        })
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
        if (selectedId === row.id) {
          setSelectedId('')
          setOverlay(null)
          setPreviewActionsVisible(false)
          setPendingTargetId('')
        }
      } catch (err) {
        failures.push(`${row.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length > 0) setError(tr('部分删除失败：{failures}', { failures: failures.join(tr('；')) }))
    selection.exit()
    setBatchBusy(false)
    await load()
  }

  const renderActions = (row: InstanceSummary, after?: () => void) => {
    const active = row.status === 'running' || row.status === 'waiting'
    const runnable = row.status !== 'running' && row.status !== 'waiting'
    const act = (fn: () => void | Promise<void>) => (event: ReactMouseEvent<HTMLButtonElement>): void => {
      event.stopPropagation()
      void fn()
      after?.()
    }
    return (
      <>
        <button
          className="wf-btn wf-btn--primary"
          onClick={act(() => {
            openInstance(row.id)
          })}
        >
          {tr("进入画布")}</button>
        <button
          className="wf-btn wf-btn--run"
          disabled={busyId === row.id || !runnable}
          title={
            row.status === 'running'
              ? tr("实例正在运行")
              : row.status === 'waiting'
                ? tr("实例正在等待人工处理，暂不能直接运行")
                : row.status === 'idle'
                  ? tr("开始运行该实例")
                  : tr("重新运行该实例（保留已输入的数据）")
          }
          onClick={act(() => runRowAction(row.id, 'run'))}
        >
          {busyId === row.id && rowBusyAction === 'run' ? tr("运行中…") : tr("运行")}
        </button>
        {active ? (
          <button
            className="wf-btn wf-btn--danger"
            disabled={busyId === row.id}
            title={row.status === 'running' ? tr("停止该实例（停止定时/监听运行时）") : tr("取消等待人工处理的实例")}
            onClick={act(() => runRowAction(row.id, 'cancel'))}
          >
            {busyId === row.id && rowBusyAction === 'cancel'
              ? row.status === 'running'
                ? tr("停止中…")
                : tr("取消中…")
              : row.status === 'running'
                ? tr("停止")
                : tr("取消")}
          </button>
        ) : (
          <button
            className="wf-btn wf-btn--danger"
            disabled={busyId === row.id}
            title={tr("永久删除该实例（不影响流程定义）")}
            onClick={act(() => runRowAction(row.id, 'delete'))}
          >
            {busyId === row.id && rowBusyAction === 'delete' ? tr("删除中…") : tr("删除")}
          </button>
        )}
      </>
    )
  }

  const renderWorkbench = (row: InstanceSummary | null, mobile = false) => {
    if (row === null) {
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__eyebrow">{tr("INSTANCE · 实例")}</div>
          <div className="wf-workbench__empty">
            <p className="wf-workbench__empty-title">{tr("选择一个实例")}</p>
            <p>{tr("点击左侧列表项打开预览，按 ↑ / ↓ 可切换选中项。")}</p>
          </div>
        </div>
      )
    }
    return (
      <div className="wf-workbench">
        <div className="wf-workbench__head">
          <div className="wf-workbench__eyebrow">{tr("INSTANCE · 实例")}</div>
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
          <h2 className="wf-workbench__title">{row.name}</h2>
          {runtimeBadgeLabel(row.runtimeKinds) !== '' && (
            <span className="wf-runtime-badge" title={runtimeBadgeTitle()}>
              {runtimeBadgeLabel(row.runtimeKinds)}
            </span>
          )}
        </div>
        <p className="wf-workbench__desc">
          {row.currentNodeLabels.length > 0
            ? tr('当前节点：{nodes}', { nodes: row.currentNodeLabels.join('、') })
            : tr("实例已就绪或已结束，无正在执行的节点。")}
        </p>
        <dl className="wf-workbench__meta">
          <div className="wf-workbench__kv">
            <dt>{tr("流程定义")}</dt>
            <dd>{row.workflowName}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("状态")}</dt>
            <dd>
              <span className={`wf-status wf-status--${row.status}`}>{INSTANCE_STATUS_LABEL[row.status]}</span>
            </dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("来源")}</dt>
            <dd>
              {INSTANCE_TRIGGER_LABEL[row.trigger]}
              {row.sourceRef?.scheduleId ? ` · ${row.sourceRef.scheduleId}` : ''}
              {row.sourceRef?.listenerNodeId ? ` · ${row.sourceRef.listenerNodeId}` : ''}
            </dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("创建时间")}</dt>
            <dd>{formatTime(row.createdAt)}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("更新时间")}</dt>
            <dd>{formatTime(row.updatedAt)}</dd>
          </div>
          <div className="wf-workbench__kv wf-workbench__kv--wide">
            <dt>ID</dt>
            <dd>{row.id}</dd>
          </div>
        </dl>
        <div
          className={mobile ? 'wf-actions' : 'wf-actions wf-workbench__actions'}
          ref={mobile ? undefined : previewActionsRef}
          style={
            mobile
              ? undefined
              : {
                  opacity: previewActionsVisible ? 1 : 0,
                  pointerEvents: previewActionsVisible ? 'auto' : 'none',
                }
          }
        >
          {renderActions(row, mobile ? closeSheet : undefined)}
        </div>
      </div>
    )
  }

  return (
    <div className="wf-apppage">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">{tr("实例")}</h1>
          <div className="wf-apppage__sub">{tr("同一流程定义可创建多条实例；创建后需在实例画布中手动点击「运行」才开始执行")}</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void load()} disabled={loading} title={tr("刷新")}>
            {tr("刷新")}</button>
          {!selection.selecting && (
            <button className="wf-btn" onClick={selection.enter} disabled={rows.length === 0}>
              {tr("选择")}</button>
          )}
          <button className="wf-btn wf-btn--primary" onClick={() => setShowLaunch(true)}>
            <CreateInstanceIcon />
            {tr("创建实例")}</button>
        </div>
      </div>

      <ResizableSplit
        open={selectedId !== ''}
        storageKey="dsh-workflow:split:instances"
        right={renderWorkbench(selectedRow)}
        left={
          <>
            <div className="wf-instfilters">
              <input
                className="wf-input"
                placeholder={tr("搜索实例名称 / 流程定义 / 当前节点")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="wf-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr("状态过滤")}>
                <option value="">{tr("全部状态")}</option>
                <option value="idle">{tr("未运行")}</option>
                <option value="running">{tr("运行中")}</option>
                <option value="waiting">{tr("等待中")}</option>
                <option value="succeeded">{tr("运行成功")}</option>
                <option value="failed">{tr("失败")}</option>
                <option value="cancelled">{tr("已取消")}</option>
              </select>
              <select className="wf-select" value={trigger} onChange={(e) => setTrigger(e.target.value)} aria-label={tr("触发来源过滤")}>
                <option value="">{tr("全部来源")}</option>
                <option value="manual">{tr("手动")}</option>
                <option value="schedule">{tr("定时")}</option>
                <option value="listen">{tr("监听")}</option>
                <option value="webhook">Webhook</option>
              </select>
              <div className="wf-date-range">
                <input
                  type="date"
                  className="wf-input wf-input--date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  aria-label={tr("开始日期")}
                />
                <span className="wf-muted">{tr("至")}</span>
                <input
                  type="date"
                  className="wf-input wf-input--date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  aria-label={tr("结束日期")}
                />
              </div>
            </div>

            {selection.selecting && (
              <ListBatchBar
                totalOnPage={pagedRows.length}
                selectedCount={selection.selected.size}
                allOnPageSelected={pagedRows.length > 0 && pagedRows.every((row) => selection.selected.has(row.id))}
                onToggleAll={() => {
                  const ids = pagedRows.map((row) => row.id)
                  if (ids.length > 0 && ids.every((id) => selection.selected.has(id))) selection.remove(ids)
                  else selection.add(ids)
                }}
                onExit={selection.exit}
              >
                <button
                  type="button"
                  className="wf-btn wf-btn--xs"
                  disabled={batchBusy || !rows.some((row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting')}
                  onClick={() => void batchRun()}
                >
                  {tr("批量运行")}</button>
                <button
                  type="button"
                  className="wf-btn wf-btn--xs"
                  disabled={batchBusy || !rows.some((row) => selection.selected.has(row.id) && (row.status === 'running' || row.status === 'waiting'))}
                  onClick={() => void batchCancel()}
                >
                  {tr("批量停止")}</button>
                <button
                  type="button"
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  disabled={batchBusy || !rows.some((row) => selection.selected.has(row.id) && row.status !== 'running' && row.status !== 'waiting')}
                  onClick={() => void batchDelete()}
                >
                  {tr("批量删除")}</button>
              </ListBatchBar>
            )}

            {error !== '' && <div className="wf-apperror">{error}</div>}

            <div className="wf-instlist">
              {loading ? (
                <div className="wf-appempty">{tr("加载中…")}</div>
              ) : rows.length === 0 ? (
                <div className="wf-appempty">
                  <div>{tr("还没有实例")}</div>
                  <div className="wf-appempty__hint">{tr("点击「创建实例」或在工作流设计器中创建第一条实例")}</div>
                  <button className="wf-btn wf-btn--primary" onClick={() => setShowLaunch(true)}>
                    <CreateInstanceIcon />
                    {tr("创建实例")}</button>
                </div>
              ) : (
                <>
                  {pagedRows.map((row) => (
                    <div
                      key={row.id}
                      className={[
                        'wf-instrow',
                        selectedId === row.id ? 'wf-instrow--selected' : '',
                        selection.selecting ? 'wf-row--selecting' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (selection.selecting) selection.toggle(row.id)
                        else selectRow(row)
                      }}
                      onDoubleClick={() => {
                        if (!selection.selecting && !isMobileViewport()) openInstance(row.id)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (selection.selecting) selection.toggle(row.id)
                          else selectRow(row)
                        }
                      }}
                    >
                      <div className="wf-instrow__top">
                        {selection.selecting && (
                          <input
                            type="checkbox"
                            className="wf-row-checkbox"
                            checked={selection.selected.has(row.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => selection.toggle(row.id)}
                            aria-label={tr('选择 {name}', { name: row.name })}
                          />
                        )}
                        <span className="wf-instrow__title-group">
                          <span className="wf-instrow__title" title={`${row.name} · ${row.id}`}>
                            {row.name}
                          </span>
                          {runtimeBadgeLabel(row.runtimeKinds) !== '' && (
                            <span className="wf-runtime-badge" title={runtimeBadgeTitle()}>
                              {runtimeBadgeLabel(row.runtimeKinds)}
                            </span>
                          )}
                        </span>
                        <span className={`wf-status wf-status--${row.status}`}>{INSTANCE_STATUS_LABEL[row.status]}</span>
                      </div>
                      <div className="wf-instrow__meta">
                        <span>{row.workflowName}</span>
                        <span>{INSTANCE_TRIGGER_LABEL[row.trigger]}</span>
                        <span>{formatTime(row.createdAt)}</span>
                      </div>
                      {row.currentNodeLabels.length > 0 && (
                        <div className="wf-instrow__desc" title={row.currentNodeLabels.join('、')}>
                          {tr("当前节点：")}{row.currentNodeLabels.join('、')}
                        </div>
                      )}
                      <div
                        className={
                          pendingTargetId === row.id
                            ? 'wf-actions wf-row-actions wf-row-actions--pending'
                            : instantRevealId === row.id
                              ? 'wf-actions wf-row-actions wf-row-actions--instant'
                              : 'wf-actions wf-row-actions'
                        }
                        ref={(el) => {
                          rowActionRefs.current.set(row.id, el)
                        }}
                      >
                        {renderActions(row)}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={rows.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPage(1)
              }}
            />
          </>
        }
      />

      <div className="wf-mobile-dock" role="toolbar" aria-label={tr("实例操作")}>
        <button className="wf-mobile-dock__btn wf-mobile-dock__btn--primary" onClick={() => setShowLaunch(true)}>
          <CreateInstanceIcon />
          {tr("创建实例")}</button>
      </div>

      {sheetOpen && selectedRow !== null && (
        <div
          className="wf-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet()
          }}
        >
          <div className="wf-sheet" role="dialog" aria-label={tr("实例详情")}>
            <div className="wf-sheet__handle" />
            <div className="wf-sheet__head">
              <button className="wf-btn wf-btn--icon wf-btn--ghost" onClick={closeSheet} aria-label={tr("关闭")}>
                <IconDismiss size={16} />
              </button>
            </div>
            {renderWorkbench(selectedRow, true)}
          </div>
        </div>
      )}

      {showLaunch && <LaunchInstanceDialog onClose={() => setShowLaunch(false)} />}

      {overlay !== null && (
        <ActionMoveLayer
          key={`${overlay.kind}-${overlay.row.id}-${overlay.from.left}-${overlay.from.top}`}
          from={overlay.from}
          to={overlay.to}
          onDone={() => {
            if (overlay.kind === 'open') {
              setPreviewActionsVisible(true)
            } else {
              setPendingTargetId('')
              setInstantRevealId(overlay.row.id)
              requestAnimationFrame(() => {
                requestAnimationFrame(() => setInstantRevealId(''))
              })
            }
            setOverlay(null)
          }}
        >
          <div className="wf-actions">{renderActions(overlay.row)}</div>
        </ActionMoveLayer>
      )}
    </div>
  )
}
