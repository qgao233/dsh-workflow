/**
 * Workflow list page: saved workflows (rename / delete / copy) plus read-only
 * built-in templates. Opening a row loads it into the designer.
 *
 * @module components/WorkflowListView
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCanvasStore } from '../store/canvas.js'
import { useAppStore } from '../store/app.js'
import { loadWorkflowFile } from './WorkflowLibrary.js'
import { formatTime } from './instanceUi.js'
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

export function WorkflowListView() {
  const openDesigner = useAppStore((s) => s.openDesigner)
  const [rows, setRows] = useState<WorkflowRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('')
  const [busyId, setBusyId] = useState('')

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
    const next = window.prompt('重命名工作流', row.name)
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
    if (!window.confirm(`删除工作流「${row.name}」？该操作不可恢复。`)) return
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
          <>
            <div className="wf-wftable__head">
              <span>工作流名称</span>
              <span>来源</span>
              <span>节点 / 连线</span>
              <span>描述</span>
              <span>创建时间</span>
              <span>更新时间</span>
              <span>操作</span>
            </div>
            {filtered.map((row) => (
              <div
                key={row.id}
                className="wf-wftrow"
                role="button"
                tabIndex={0}
                onClick={() => void open(row)}
              >
                <span className="wf-wftrow__name" title={`${row.name} · ${row.id}`}>
                  {row.name}
                </span>
                <span className="wf-wftrow__cell">
                  <span className={row.source === 'template' ? 'wf-badge wf-badge--builtin' : 'wf-badge wf-badge--user'}>
                    {row.source === 'template' ? '内置' : '用户'}
                  </span>
                </span>
                <span className="wf-wftrow__cell">
                  {row.nodeCount} / {row.edgeCount === undefined ? '—' : row.edgeCount}
                </span>
                <span className="wf-wftrow__cell" title={row.description}>
                  {row.description !== undefined && row.description !== '' ? row.description : '—'}
                </span>
                <span className="wf-wftrow__cell">{formatTime(row.createdAt)}</span>
                <span className="wf-wftrow__cell">{formatTime(row.updatedAt)}</span>
                <span className="wf-wftrow__actions" onClick={(e) => e.stopPropagation()}>
                  {row.source !== 'template' && (
                    <>
                      <button className="wf-btn wf-btn--xs" onClick={() => void rename(row)} disabled={busyId === row.id}>
                        重命名
                      </button>
                      <button className="wf-btn wf-btn--xs" onClick={() => void copy(row)} disabled={busyId === row.id}>
                        复制
                      </button>
                      <button
                        className="wf-btn wf-btn--xs wf-btn--danger"
                        onClick={() => void remove(row)}
                        disabled={busyId === row.id}
                      >
                        删除
                      </button>
                    </>
                  )}
                  {row.source === 'template' && (
                    <button className="wf-btn wf-btn--xs" onClick={() => void copy(row)} disabled={busyId === row.id}>
                      复制
                    </button>
                  )}
                </span>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
