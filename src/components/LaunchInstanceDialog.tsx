import { tr } from '../i18n/index.js'
/**
 * Launch-instance dialog: freezes the current workflow definition into a new
 * instance. Opening it from the designer passes the live canvas document;
 * opening it from the instance list lets the user pick a saved/built-in workflow.
 *
 * @module components/LaunchInstanceDialog
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useCanvasStore } from '../store/canvas.js'
import { useAppStore } from '../store/app.js'
import { useWorkspaceStore } from '../store/workspaces.js'
import type { WorkflowDocument } from '../model.js'
import { WorkspacePicker } from './WorkspacePicker.js'
import { instanceHttpError } from './instanceUi.js'
import { IconDismiss } from './FluentIcons.js'
import { overlayHost } from './overlayHost.js'

interface WorkflowOption {
  id: string
  name: string
  source?: 'user' | 'template'
  nodeCount?: number
}

export interface LaunchInstanceDialogProps {
  onClose: () => void
  /** Live designer document (undefined when launched from the instance list). */
  doc?: WorkflowDocument
  workflowId?: string | null
  workflowName?: string
}

export function LaunchInstanceDialog({ onClose, doc, workflowId, workflowName }: LaunchInstanceDialogProps) {
  const executionWorkspaceId = useCanvasStore((s) => s.executionWorkspaceId)
  const setExecutionWorkspace = useCanvasStore((s) => s.setExecutionWorkspace)
  const workspaceOptions = useWorkspaceStore((s) => s.options)
  const workspaceError = useWorkspaceStore((s) => s.error)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const [workflows, setWorkflows] = useState<WorkflowOption[]>([])
  const [selectedWorkflow, setSelectedWorkflow] = useState('')
  const [name, setName] = useState('')
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(doc === undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void fetchWorkspaces()
  }, [fetchWorkspaces])

  useEffect(() => {
    if (doc !== undefined) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/dsh-workflow/workflows', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        const data = (await res.json().catch(() => ({}))) as { workflows?: WorkflowOption[]; error?: string }
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
        if (cancelled) return
        const list = Array.isArray(data.workflows) ? data.workflows : []
        setWorkflows(list)
        if (list.length > 0) setSelectedWorkflow(list[0].id)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [doc])

  const displayName =
    doc !== undefined ? workflowName?.trim() || doc.name?.trim() || 'Untitled workflow' : workflows.find((w) => w.id === selectedWorkflow)?.name ?? ''

  const submit = async (): Promise<void> => {
    setError('')
    if (doc === undefined && selectedWorkflow === '') {
      setError(tr("请选择要创建实例的工作流"))
      return
    }
    setBusy(true)
    try {
      const selectedWorkspace = await useWorkspaceStore.getState().ensureSelected()
      if (selectedWorkspace === null) {
        throw new Error(tr("没有可用的执行工作区，请先在 DSH 侧边栏添加或连接一个工作区"))
      }
      const body: Record<string, unknown> = {
        name: name.trim() === '' ? tr('未命名') : name.trim(),
        ...(input.trim() === '' ? {} : { input }),
        workspaceId: selectedWorkspace,
      }
      if (doc !== undefined) {
        body.doc = doc
        if (workflowId) body.workflowId = workflowId
      } else {
        body.workflowId = selectedWorkflow
      }
      const res = await fetch('/dsh-workflow/instances', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json().catch(() => ({}))) as { instanceId?: string; error?: string }
      if (!res.ok || typeof data.instanceId !== 'string') throw new Error(instanceHttpError(res.status, data.error))
      useAppStore.getState().openInstance(data.instanceId)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="wf-dialog-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wf-modal" role="dialog" aria-label={tr("创建实例")}>
        <div className="wf-modal__head">
          <strong>{tr("创建实例")}</strong>
          <button type="button" className="wf-modal__close" onClick={onClose} aria-label={tr("关闭")}>
            <IconDismiss size={16} />
          </button>
        </div>
        <div className="wf-modal__body">
          {doc !== undefined ? (
            <div className="wf-field">
              <span>{tr("工作流（当前定义快照）")}</span>
              <div className="wf-readout">{displayName}</div>
            </div>
          ) : (
            <label className="wf-field">
              <span>{tr("选择工作流")}</span>
              <select
                value={selectedWorkflow}
                disabled={loading || workflows.length === 0}
                onChange={(e) => setSelectedWorkflow(e.target.value)}
              >
                {workflows.length === 0 && <option value="">{loading ? tr("加载中…") : tr("暂无可用工作流")}</option>}
                {workflows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                    {row.source === 'template' ? tr("（内置）") : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="wf-field">
            <span>{tr("实例名称（可选）")}</span>
            <input
              type="text"
              className="wf-input wf-modal__input"
              placeholder={tr("留空则为「未命名」（重名自动追加 _1）")}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="wf-field">
            <span>{tr("执行工作区（创建后不可修改）")}</span>
            <WorkspacePicker
              options={workspaceOptions}
              value={executionWorkspaceId}
              error={workspaceError}
              onChange={setExecutionWorkspace}
            />
          </div>
          <label className="wf-field">
            <span>{tr("初始输入（可选）")}</span>
            <textarea
              rows={3}
              placeholder={tr("传给流程入口的文本；留空使用流程节点自带的输入")}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
          <div className="wf-muted">{tr("创建后实例处于「未运行」状态，需进入实例画布点击「运行」才开始执行。")}</div>
          {error !== '' && <div className="wf-modal__error">{error}</div>}
        </div>
        <div className="wf-modal__foot">
          <button type="button" className="wf-btn" onClick={onClose} disabled={busy}>
            {tr("取消")}</button>
          <button type="button" className="wf-btn wf-btn--primary" onClick={() => void submit()} disabled={busy || loading}>
            {busy ? tr("创建中…") : tr("创建实例")}
          </button>
        </div>
      </div>
    </div>,
    overlayHost(),
  )
}
