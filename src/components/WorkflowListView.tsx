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
      store.importDocument({ ...data.doc, name: `${data.doc.name} 副本` }, null)
      openDesigner(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
    }
  }

  const rename = async (row: WorkflowRow): Promise<void> => {
    const next = await dialogPrompt('重命名工作流', row.name, {
      detail: '请输入新的工作流名称。',
      confirmText: '重命名',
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
    const ok = await dialogConfirm('删除工作流', {
      detail: `删除工作流「${row.name}」？该操作不可恢复。`,
      confirmText: '删除',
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
        if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new Error('文件缺少 nodes/edges')
        const store = useCanvasStore.getState()
        store.importDocument(doc, null)
        openDesigner(null)
      } catch (err) {
        setError('导入失败：' + (err instanceof Error ? err.message : String(err)))
      }
    }
    reader.readAsText(file)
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
          进入画布
        </button>
        {!isTemplate && (
          <button className="wf-btn" onClick={act(() => rename(row))} disabled={busyId === row.id}>
            重命名
          </button>
        )}
        <button className="wf-btn" onClick={act(() => copy(row))} disabled={busyId === row.id}>
          复制
        </button>
        {!isTemplate && (
          <button className="wf-btn wf-btn--danger" onClick={act(() => remove(row))} disabled={busyId === row.id}>
            删除
          </button>
        )}
      </>
    )
  }

  const renderWorkbench = (row: WorkflowRow | null, mobile = false) => {
    if (row === null) {
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__eyebrow">WORKFLOW · 流程定义</div>
          <div className="wf-workbench__empty">
            <p className="wf-workbench__empty-title">选择一个流程定义</p>
            <p>点击左侧列表项打开预览，按 ↑ / ↓ 可切换选中项。</p>
          </div>
        </div>
      )
    }
    const isTemplate = row.source === 'template'
    return (
      <div className="wf-workbench">
        <div className="wf-workbench__head">
          <div className="wf-workbench__eyebrow">{isTemplate ? 'TEMPLATE · 内置示例' : 'WORKFLOW · 流程定义'}</div>
          {!mobile && (
            <button
              className="wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close"
              onClick={closePreview}
              aria-label="关闭预览"
              title="关闭预览"
            >
              <IconDismiss size={16} />
            </button>
          )}
        </div>
        <h2 className="wf-workbench__title">{row.name}</h2>
        <p className="wf-workbench__desc">
          {row.description !== undefined && row.description !== '' ? row.description : '暂无描述'}
        </p>
        <dl className="wf-workbench__meta">
          <div className="wf-workbench__kv">
            <dt>来源</dt>
            <dd>{isTemplate ? '内置示例' : '用户工作流'}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>节点 / 连线</dt>
            <dd>
              {row.nodeCount} / {row.edgeCount === undefined ? '—' : row.edgeCount}
            </dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>创建时间</dt>
            <dd>{formatTime(row.createdAt)}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>更新时间</dt>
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
          <h1 className="wf-apppage__title">工作流</h1>
          <div className="wf-apppage__sub">编辑流程定义；内置示例只读，打开后可另存为自己的工作流</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void refresh()} disabled={loading}>
            刷新
          </button>
          <label className="wf-btn">
            导入
            <input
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
            创建工作流
          </button>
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
                placeholder="搜索工作流名称 / ID / 描述"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="wf-select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="来源过滤">
                <option value="">全部来源</option>
                <option value="user">用户工作流</option>
                <option value="template">内置示例</option>
              </select>
            </div>

            {error !== '' && <div className="wf-apperror">{error}</div>}

            <div className="wf-wflist wf-wftable">
              {loading ? (
                <div className="wf-appempty">加载中…</div>
              ) : filtered.length === 0 ? (
                <div className="wf-appempty">
                  <div>还没有工作流</div>
                  <button className="wf-btn wf-btn--primary" onClick={newWorkflow}>
                    创建工作流
                  </button>
                </div>
              ) : (
                filtered.map((row) => (
                  <div
                    key={row.id}
                    className={selectedId === row.id ? 'wf-wftrow wf-wftrow--selected' : 'wf-wftrow'}
                    role="button"
                    tabIndex={0}
                    onClick={() => selectRow(row)}
                    onDoubleClick={() => {
                      if (!isMobileViewport()) void open(row)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') selectRow(row)
                    }}
                  >
                    <div className="wf-wftrow__top">
                      <span className="wf-wftrow__name" title={`${row.name} · ${row.id}`}>
                        {row.name}
                      </span>
                      <span className={row.source === 'template' ? 'wf-wftrow__source wf-wftrow__source--builtin' : 'wf-wftrow__source'}>
                        {row.source === 'template' ? '内置示例' : '用户'}
                      </span>
                    </div>
                    <div className="wf-wftrow__meta">
                      <span>
                        {row.nodeCount} 节点 · {row.edgeCount === undefined ? '—' : row.edgeCount} 连线
                      </span>
                      <span>
                        {row.updatedAt !== undefined ? `更新 ${formatTime(row.updatedAt)}` : '内置示例'}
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
          </>
        }
      />

      <div className="wf-mobile-dock" role="toolbar" aria-label="工作流操作">
        <label className="wf-mobile-dock__btn">
          导入
          <input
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
          创建工作流
        </button>
      </div>

      {sheetOpen && selectedRow !== null && (
        <div
          className="wf-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet()
          }}
        >
          <div className="wf-sheet" role="dialog" aria-label="工作流详情">
            <div className="wf-sheet__handle" />
            <div className="wf-sheet__head">
              <button className="wf-btn wf-btn--icon wf-btn--ghost" onClick={closeSheet} aria-label="关闭">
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
