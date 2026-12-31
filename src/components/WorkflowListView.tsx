import { tr } from '../i18n/index.js'
/**
 * Workflow list page: saved workflows (rename / delete / copy) plus read-only
 * built-in templates. Desktop uses a 440px master list + preview workbench
 * that opens only after an item is selected; action buttons travel between the
 * selected item and the preview, with other item actions fading in/out.
 *
 * @module components/WorkflowListView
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
import { useCanvasStore } from '../store/canvas.js'
import { useAppStore } from '../store/app.js'
import { loadWorkflowFile } from './WorkflowLibrary.js'
import { formatTime } from './instanceUi.js'
import { IconDismiss } from './FluentIcons.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ActionMoveLayer } from './ActionMoveLayer.js'
import { dialogConfirm, dialogPrompt } from './Dialog.js'
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js'
import { ListBatchBar } from './ListBatchBar.js'
import { useListSelection } from './listSelection.js'
import type { WorkflowDocument } from '../model.js'

interface WorkflowRow {
  id: string
  name: string
  description?: string
  createdAt?: string
  updatedAt?: string
  nodeCount: number
  edgeCount?: number
  source?: 'user' | 'template'
}

interface ActionOverlay {
  kind: 'open' | 'close'
  from: DOMRect
  to: DOMRect
  row: WorkflowRow
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches
}

export function WorkflowListView() {
  const openDesigner = useAppStore((s) => s.openDesigner)
  const [rows, setRows] = useState<WorkflowRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('')
  const [busyId, setBusyId] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [previewActionsVisible, setPreviewActionsVisible] = useState(false)
  const [pendingTargetId, setPendingTargetId] = useState('')
  const [instantRevealId, setInstantRevealId] = useState('')
  const [overlay, setOverlay] = useState<ActionOverlay | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const selection = useListSelection()

  const rowActionRefs = useRef(new Map<string, HTMLDivElement | null>())
  const previewActionsRef = useRef<HTMLDivElement | null>(null)
  const pendingOpenRef = useRef<{ rowId: string; from: DOMRect; row: WorkflowRow } | null>(null)
  const pendingCloseRef = useRef<{ rowId: string; from: DOMRect; row: WorkflowRow } | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/workflows', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      const data = (await res.json().catch(() => ({}))) as { workflows?: WorkflowRow[]; error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setRows(Array.isArray(data.workflows) ? data.workflows : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (source !== '' && (r.source ?? 'user') !== source) return false
      if (q === '') return true
      const haystack = `${r.name} ${r.id} ${r.description ?? ''}`
      return haystack.toLowerCase().includes(q)
    })
  }, [rows, search, source])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const paged = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filtered, currentPage, pageSize],
  )

  useEffect(() => {
    setPage(1)
  }, [search, source])

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  useEffect(() => {
    if (selectedId === '' || filtered.some((row) => row.id === selectedId)) return
    pendingOpenRef.current = null
    pendingCloseRef.current = null
    setOverlay(null)
    setSelectedId('')
    setPreviewActionsVisible(false)
    setPendingTargetId('')
    setInstantRevealId('')
    setSheetOpen(false)
  }, [filtered, selectedId])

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
      if (filtered.length === 0) return
      event.preventDefault()
      const current = Math.max(0, filtered.findIndex((row) => row.id === selectedId))
      const next = event.key === 'ArrowDown'
        ? Math.min(filtered.length - 1, current + 1)
        : Math.max(0, current - 1)
      if (filtered[next].id !== selectedId) {
        setPreviewActionsVisible(true)
        setSelectedId(filtered[next].id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // closePreview / filtered / selectedId are stable enough per render for this listener
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, selectedId])

  const newWorkflow = (): void => {
    useCanvasStore.getState().newWorkflow()
    openDesigner(null)
  }

  const open = async (row: WorkflowRow): Promise<void> => {
    setBusyId(row.id)
    setError('')
    try {
      await loadWorkflowFile(row.id)
      openDesigner(row.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const copy = async (row: WorkflowRow): Promise<void> => {
    setBusyId(row.id)
    setError('')
    try {
      const res = await fetch(`/dsh-workflow/workflow?id=${encodeURIComponent(row.id)}`)
      const data = (await res.json().catch(() => ({}))) as { doc?: WorkflowDocument; error?: string; source?: string }
      if (!res.ok || data.doc === undefined) throw new Error(data.error ?? `HTTP ${res.status}`)
      const store = useCanvasStore.getState()
      store.importDocument({ ...data.doc, name: tr('{name} 副本', { name: data.doc.name }) }, null)
      openDesigner(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const rename = async (row: WorkflowRow): Promise<void> => {
    const next = await dialogPrompt(tr("重命名工作流"), row.name, {
      detail: tr("请输入新的工作流名称。"),
      confirmText: tr("重命名"),
    })
    if (next === null) return
    const trimmed = next.trim()
    if (trimmed === '') return
    setBusyId(row.id)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/workflow/rename', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: row.id, name: trimmed }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const remove = async (row: WorkflowRow): Promise<void> => {
    const ok = await dialogConfirm(tr("删除工作流"), {
      detail: tr('删除工作流「{name}」？该操作不可恢复。', { name: row.name }),
      confirmText: tr("删除"),
      danger: true,
    })
    if (!ok) return
    setBusyId(row.id)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/workflow/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      if (useCanvasStore.getState().workflowId === row.id) useCanvasStore.getState().setWorkflowId(null)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const onImportFile = (file: File | undefined): void => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const doc = JSON.parse(String(reader.result)) as WorkflowDocument
        if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new Error(tr("文件缺少 nodes/edges"))
        const store = useCanvasStore.getState()
        store.importDocument(doc, null)
        openDesigner(null)
      } catch (err) {
        setError(tr("导入失败：") + (err instanceof Error ? err.message : String(err)))
      }
    }
    reader.readAsText(file)
  }

  const batchDelete = async (): Promise<void> => {
    const targets = rows.filter((row) => selection.selected.has(row.id) && row.source !== 'template')
    if (targets.length === 0) return
    const ok = await dialogConfirm(tr("批量删除工作流"), {
      detail: tr('确定删除选中的 {count} 个工作流吗？该操作不可恢复。', { count: targets.length }),
      confirmText: tr("删除"),
      danger: true,
    })
    if (!ok) return
    setError('')
    const failures: string[] = []
    for (const row of targets) {
      try {
        const res = await fetch('/dsh-workflow/workflow/delete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: row.id }),
        })
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
        if (useCanvasStore.getState().workflowId === row.id) useCanvasStore.getState().setWorkflowId(null)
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
    await refresh()
  }

  const closeSheet = useCallback((): void => {
    setSheetOpen(false)
    setSelectedId('')
    setPreviewActionsVisible(false)
    setPendingTargetId('')
  }, [])

  const closePreview = (): void => {
    if (selectedId === '') return
    const row = filtered.find((item) => item.id === selectedId) ?? null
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

  const openPreview = (row: WorkflowRow): void => {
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

  const selectRow = (row: WorkflowRow): void => {
    if (isMobileViewport()) {
      setSelectedId(row.id)
      setSheetOpen(true)
      setPreviewActionsVisible(true)
      return
    }
    openPreview(row)
  }

  const selectedRow = filtered.find((row) => row.id === selectedId) ?? null

  const renderActions = (row: WorkflowRow, after?: () => void) => {
    const isTemplate = row.source === 'template'
    const act = (fn: () => void | Promise<void>) => (event: ReactMouseEvent<HTMLButtonElement>): void => {
      event.stopPropagation()
      void fn()
      after?.()
    }
    return (
      <>
        <button
          className="wf-btn wf-btn--primary"
          onClick={act(() => open(row))}
          disabled={busyId === row.id}
        >
          {tr("进入画布")}</button>
        {!isTemplate && (
          <button className="wf-btn" onClick={act(() => rename(row))} disabled={busyId === row.id}>
            {tr("重命名")}</button>
        )}
        <button className="wf-btn" onClick={act(() => copy(row))} disabled={busyId === row.id}>
          {tr("复制")}</button>
        {!isTemplate && (
          <button className="wf-btn wf-btn--danger" onClick={act(() => remove(row))} disabled={busyId === row.id}>
            {tr("删除")}</button>
        )}
      </>
    )
  }

  const renderWorkbench = (row: WorkflowRow | null, mobile = false) => {
    if (row === null) {
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__eyebrow">{tr("WORKFLOW · 流程定义")}</div>
          <div className="wf-workbench__empty">
            <p className="wf-workbench__empty-title">{tr("选择一个流程定义")}</p>
            <p>{tr("点击左侧列表项打开预览，按 ↑ / ↓ 可切换选中项。")}</p>
          </div>
        </div>
      )
    }
    const isTemplate = row.source === 'template'
    return (
      <div className="wf-workbench">
        <div className="wf-workbench__head">
          <div className="wf-workbench__eyebrow">{isTemplate ? tr("TEMPLATE · 内置示例") : tr("WORKFLOW · 流程定义")}</div>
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
        <h2 className="wf-workbench__title">{row.name}</h2>
        <p className="wf-workbench__desc">
          {row.description !== undefined && row.description !== '' ? row.description : tr("暂无描述")}
        </p>
        <dl className="wf-workbench__meta">
          <div className="wf-workbench__kv">
            <dt>{tr("来源")}</dt>
            <dd>{isTemplate ? tr("内置示例") : tr("用户工作流")}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("节点 / 连线")}</dt>
            <dd>
              {row.nodeCount} / {row.edgeCount === undefined ? '—' : row.edgeCount}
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
          <h1 className="wf-apppage__title">{tr("工作流")}</h1>
          <div className="wf-apppage__sub">{tr("编辑流程定义；内置示例只读，打开后可另存为自己的工作流")}</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void refresh()} disabled={loading}>
            {tr("刷新")}</button>
          {!selection.selecting && (
            <button className="wf-btn" onClick={selection.enter} disabled={filtered.length === 0}>
              {tr("选择")}</button>
          )}
          <label className="wf-btn">
            {tr("导入")}<input
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => {
                onImportFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          <button className="wf-btn wf-btn--primary" onClick={newWorkflow}>
            {tr("创建工作流")}</button>
        </div>
      </div>

      <ResizableSplit
        open={selectedId !== ''}
        storageKey="dsh-workflow:split:workflows"
        right={renderWorkbench(selectedRow)}
        left={
          <>
            <div className="wf-instfilters">
              <input
                className="wf-input"
                placeholder={tr("搜索工作流名称 / ID / 描述")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="wf-select" value={source} onChange={(e) => setSource(e.target.value)} aria-label={tr("来源过滤")}>
                <option value="">{tr("全部来源")}</option>
                <option value="user">{tr("用户工作流")}</option>
                <option value="template">{tr("内置示例")}</option>
              </select>
            </div>

            {selection.selecting && (
              <ListBatchBar
                totalOnPage={paged.length}
                selectedCount={selection.selected.size}
                allOnPageSelected={paged.length > 0 && paged.every((row) => selection.selected.has(row.id))}
                onToggleAll={() => {
                  const ids = paged.map((row) => row.id)
                  if (ids.length > 0 && ids.every((id) => selection.selected.has(id))) selection.remove(ids)
                  else selection.add(ids)
                }}
                onExit={selection.exit}
              >
                <button
                  type="button"
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  disabled={!rows.some((row) => selection.selected.has(row.id) && row.source !== 'template')}
                  onClick={() => void batchDelete()}
                >
                  {tr("批量删除")}</button>
              </ListBatchBar>
            )}

            {error !== '' && <div className="wf-apperror">{error}</div>}

            <div className="wf-wflist wf-wftable">
              {loading ? (
                <div className="wf-appempty">{tr("加载中…")}</div>
              ) : filtered.length === 0 ? (
                <div className="wf-appempty">
                  <div>{tr("还没有工作流")}</div>
                  <button className="wf-btn wf-btn--primary" onClick={newWorkflow}>
                    {tr("创建工作流")}</button>
                </div>
              ) : (
                paged.map((row) => (
                  <div
                    key={row.id}
                    className={[
                      'wf-wftrow',
                      selectedId === row.id ? 'wf-wftrow--selected' : '',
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
                      if (!selection.selecting && !isMobileViewport()) void open(row)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (selection.selecting) selection.toggle(row.id)
                        else selectRow(row)
                      }
                    }}
                  >
                    <div className="wf-wftrow__top">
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
                      <span className="wf-wftrow__name" title={`${row.name} · ${row.id}`}>
                        {row.name}
                      </span>
                      <span className={row.source === 'template' ? 'wf-wftrow__source wf-wftrow__source--builtin' : 'wf-wftrow__source'}>
                        {row.source === 'template' ? tr("内置示例") : tr("用户")}
                      </span>
                    </div>
                    <div className="wf-wftrow__meta">
                      <span>
                        {row.nodeCount} {tr("节点 ·")} {row.edgeCount === undefined ? '—' : row.edgeCount} {tr("连线")}</span>
                      <span>
                        {row.updatedAt !== undefined ? tr('更新 {time}', { time: formatTime(row.updatedAt) }) : tr("内置示例")}
                      </span>
                    </div>
                    {row.description !== undefined && row.description !== '' && (
                      <div className="wf-wftrow__desc" title={row.description}>
                        {row.description}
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

      <div className="wf-mobile-dock" role="toolbar" aria-label={tr("工作流操作")}>
        <label className="wf-mobile-dock__btn">
          {tr("导入")}<input
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              onImportFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <button className="wf-mobile-dock__btn wf-mobile-dock__btn--primary" onClick={newWorkflow}>
          {tr("创建工作流")}</button>
      </div>

      {sheetOpen && selectedRow !== null && (
        <div
          className="wf-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet()
          }}
        >
          <div className="wf-sheet" role="dialog" aria-label={tr("工作流详情")}>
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
