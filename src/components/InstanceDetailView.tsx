import { tr } from '../i18n/index.js'
/**
 * Instance canvas: same shell/header layout as the workflow designer, but the
 * structure graph is read-only and the instance's own data (node run results,
 * conversations, blueprint, reviews, timeline) is what the page manages.
 *
 * Header actions: back to instance list, editable instance name, read-only
 * workspace, import/export (structure / data / bundle), Run (only when idle),
 * Reset (clear runtime data), Cancel (non-terminal). No refresh/focus modes.
 *
 * @module components/InstanceDetailView
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkflowInstance } from '../instance.js'
import type { WorkflowDocument, WorkflowNode } from '../model.js'
import { useAppStore } from '../store/app.js'
import { useWorkspaceStore } from '../store/workspaces.js'
import { InstanceGraphView } from './InstanceGraphView.js'
import { dialogConfirm } from './Dialog.js'
import { InstanceNodeInspector } from './InstanceNodeInspector.js'
import {
  INSTANCE_STATUS_LABEL,
  INSTANCE_TRIGGER_LABEL,
  formatTime,
  instanceHttpError,
  runtimeBadgeLabel,
  runtimeBadgeTitle,
  runtimeKindsOfNodes,
} from './instanceUi.js'

type ImportMode = 'structure' | 'data' | 'bundle'

function safeFilePart(text: string): string {
  const cleaned = text.trim().replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60)
  return cleaned === '' ? 'instance' : cleaned
}

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function runtimeDataOf(instance: WorkflowInstance): Record<string, unknown> {
  return {
    status: instance.status,
    currentNodeIds: instance.currentNodeIds,
    nodeStates: instance.nodeStates,
    events: instance.events,
    ...(instance.input === undefined ? {} : { input: instance.input }),
  }
}

export function InstanceDetailView() {
  const instanceId = useAppStore((s) => s.instanceId)
  const openInstance = useAppStore((s) => s.openInstance)
  const selectedNodeId = useAppStore((s) => s.selectedInstanceNodeId)
  const selectNode = useAppStore((s) => s.selectInstanceNode)
  const workspaceOptions = useWorkspaceStore((s) => s.options)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)

  const [instance, setInstance] = useState<WorkflowInstance | null>(null)
  const [fingerprint, setFingerprint] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [draftName, setDraftName] = useState('')
  const [menu, setMenu] = useState<'import' | 'export' | null>(null)
  const [pendingImport, setPendingImport] = useState<ImportMode | null>(null)
  const [nodeCardsCollapsed, setNodeCardsCollapsed] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async (): Promise<void> => {
    if (instanceId === null) return
    setError('')
    try {
      const res = await fetch('/dsh-workflow/instances/detail', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ instanceId }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        instance?: WorkflowInstance
        structureFingerprint?: string
        error?: string
      }
      if (!res.ok || data.instance === undefined) throw new Error(instanceHttpError(res.status, data.error))
      setInstance(data.instance)
      setFingerprint(typeof data.structureFingerprint === 'string' ? data.structureFingerprint : null)
      setDraftName(data.instance.name)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [instanceId])

  useEffect(() => {
    setLoading(true)
    setInstance(null)
    setFingerprint(null)
    setMenu(null)
    void load()
  }, [load])

  useEffect(() => {
    void fetchWorkspaces()
  }, [fetchWorkspaces])

  useEffect(() => {
    if (menu === null) return
    const onPointerDown = (event: MouseEvent): void => {
      if (menuRef.current !== null && !menuRef.current.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [menu])

  useEffect(() => {
    if (instance !== null) setDraftName(instance.name)
  }, [instance?.name])

  const applyResult = (data: { instance?: WorkflowInstance; structureFingerprint?: string }): void => {
    if (data.instance !== undefined) setInstance(data.instance)
    if (typeof data.structureFingerprint === 'string') setFingerprint(data.structureFingerprint)
  }

  const callAction = async (
    action: string,
    payload: Record<string, unknown> = {},
    busyKey = action,
  ): Promise<boolean> => {
    if (instance === null) return false
    setBusyAction(busyKey)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/instances/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          instanceId: instance.id,
          action,
          expectedRevision: instance.revision,
          ...(typeof payload.nodeId === 'string' ? { nodeId: payload.nodeId } : {}),
          payload,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        instance?: WorkflowInstance
        error?: string
      }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      applyResult(data)
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setBusyAction('')
    }
  }

  const callSessionAction = async (
    action: string,
    payload: Record<string, unknown> = {},
  ): Promise<{ ok: boolean; code?: string; error?: string }> => {
    if (instance === null) return { ok: false, error: tr("实例尚未加载") }
    setBusyAction(action)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/instances/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          instanceId: instance.id,
          action,
          expectedRevision: instance.revision,
          ...(typeof payload.nodeId === 'string' ? { nodeId: payload.nodeId } : {}),
          payload,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        instance?: WorkflowInstance
        structureFingerprint?: string
        error?: string
        code?: string
      }
      if (!res.ok) {
        return {
          ok: false,
          error: instanceHttpError(res.status, data.error),
          ...(typeof data.code === 'string' ? { code: data.code } : {}),
        }
      }
      applyResult(data)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    } finally {
      setBusyAction('')
    }
  }

  const commitRename = async (): Promise<void> => {
    if (instance === null) return
    const next = draftName.trim()
    if (next === '') {
      setError(tr("实例名称不能为空"))
      setDraftName(instance.name)
      return
    }
    if (next === instance.name) return
    const ok = await callAction('rename', { name: next }, 'rename')
    if (!ok) setDraftName(instance.name)
  }

  const onRun = (): void => {
    if (instance === null || instance.status === 'running' || instance.status === 'waiting') return
    void callAction('run')
  }

  const onReset = async (): Promise<void> => {
    if (instance === null) return
    const ok = await dialogConfirm(tr("重置实例"), {
      detail: tr("确定重置实例吗？将重新读取对应流程定义的最新版本，清空用户手动输入的数据与运行数据，恢复为未运行状态（保留实例名称和工作区）。"),
      confirmText: tr("重置"),
      danger: true,
    })
    if (!ok) return
    void callAction('reset')
  }

  const onCancel = async (): Promise<void> => {
    if (instance === null) return
    const runningInstance = instance.status === 'running'
    const text = runningInstance
      ? tr('确定停止实例「{name}」吗？将停止其定时/监听运行时并从运行时移除。', { name: instance.name })
      : tr("确定取消这个实例吗？")
    const ok = await dialogConfirm(runningInstance ? tr("停止实例") : tr("取消实例"), {
      detail: text,
      confirmText: runningInstance ? tr("停止") : tr("取消"),
      danger: true,
    })
    if (!ok) return
    void callAction('cancel', {
      reason: runningInstance ? tr("用户在实例画布停止") : tr("用户在实例画布取消"),
    })
  }

  const onDelete = async (): Promise<void> => {
    if (instance === null) return
    const confirmed = await dialogConfirm(tr("删除实例"), {
      detail: tr('确定删除实例「{name}」吗？删除后不可恢复（不影响流程定义）。', { name: instance.name }),
      confirmText: tr("删除"),
      danger: true,
    })
    if (!confirmed) return
    const ok = await callAction('delete')
    if (ok) openInstance(null)
  }

  const pickImport = (mode: ImportMode): void => {
    setMenu(null)
    setPendingImport(mode)
    fileRef.current?.click()
  }

  const onImportFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined || instance === null || pendingImport === null) return
    const mode = pendingImport
    setPendingImport(null)
    setError('')
    let payload: unknown
    try {
      payload = JSON.parse(await file.text()) as unknown
    } catch {
      setError(tr("导入失败：文件不是有效的 JSON"))
      return
    }
    const confirmText =
      mode === 'structure'
        ? tr("确定导入流程定义吗？将替换当前实例的冻结流程定义（仅未运行且无数据的实例允许）。")
        : mode === 'data'
          ? tr("确定覆盖当前实例的运行数据吗？实例名称、工作区与流程定义保持不变，运行数据将被导入文件覆盖。")
          : tr("确定导入吗？当前实例的流程定义与运行数据都将被导入文件覆盖（实例名称与工作区保持不变）。")
    const confirmed = await dialogConfirm(tr("导入实例"), {
      detail: confirmText,
      confirmText: tr("导入"),
      danger: true,
    })
    if (!confirmed) return
    setBusyAction('import')
    try {
      const res = await fetch('/dsh-workflow/instances/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          instanceId: instance.id,
          mode,
          payload,
          expectedRevision: instance.revision,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        instance?: WorkflowInstance
        structureFingerprint?: string
        error?: string
      }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      applyResult(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction('')
    }
  }

  const exportStructure = (): void => {
    if (instance === null) return
    setMenu(null)
    downloadJson(tr('{name}-流程定义.workflow.json', { name: safeFilePart(instance.name) }), instance.definitionSnapshot as WorkflowDocument)
  }

  const exportData = (): void => {
    if (instance === null || fingerprint === null) {
      setMenu(null)
      setError(tr("缺少流程定义指纹，无法导出实例数据"))
      return
    }
    setMenu(null)
    downloadJson(tr('{name}-实例数据.workflow-instance-data.json', { name: safeFilePart(instance.name) }), {
      format: 'dsh-workflow-instance-data',
      version: 1,
      structureFingerprint: fingerprint,
      workflowName: instance.workflowName,
      data: runtimeDataOf(instance),
    })
  }

  const exportBundle = (): void => {
    if (instance === null || fingerprint === null) {
      setMenu(null)
      setError(tr("缺少流程定义指纹，无法导出流程定义和数据"))
      return
    }
    setMenu(null)
    downloadJson(tr('{name}-流程定义和数据.workflow-instance.json', { name: safeFilePart(instance.name) }), {
      format: 'dsh-workflow-instance-bundle',
      version: 1,
      structureFingerprint: fingerprint,
      structure: instance.definitionSnapshot as WorkflowDocument,
      data: runtimeDataOf(instance),
    })
  }

  if (instanceId === null) return null
  if (loading) {
    return (
      <div className="wf-apppage">
        <div className="wf-appempty">{tr("加载中…")}</div>
      </div>
    )
  }
  if (instance === null) {
    return (
      <div className="wf-apppage">
        <div className="wf-apperror">{error || tr("实例不存在")}</div>
        <button className="wf-btn" onClick={() => openInstance(null)}>
          {tr("返回实例列表")}</button>
      </div>
    )
  }

  const nodesById = new Map<string, WorkflowNode>()
  for (const node of instance.definitionSnapshot.nodes as WorkflowNode[]) nodesById.set(node.id, node)
  const selectedNode = selectedNodeId === null ? undefined : nodesById.get(selectedNodeId)
  const selectedState = selectedNodeId === null ? undefined : instance.nodeStates[selectedNodeId]
  const canCancel = instance.status === 'running' || instance.status === 'waiting'
  const runtimeKinds = runtimeKindsOfNodes(instance.definitionSnapshot.nodes)
  const runtimeLabel = runtimeBadgeLabel(runtimeKinds)
  const workspaceTitle =
    instance.workspaceId === null
      ? tr("未指定")
      : (workspaceOptions.find((w) => w.id === instance.workspaceId)?.title ?? instance.workspaceId)
  const sourceLabel = INSTANCE_TRIGGER_LABEL[instance.trigger]
  const sourceDetail =
    instance.sourceRef?.scheduleId !== undefined
      ? ` · ${instance.sourceRef.scheduleId}`
      : instance.sourceRef?.listenerNodeId !== undefined
        ? ` · ${instance.sourceRef.listenerNodeId}`
        : ''
  const running = instance.status === 'running' || busyAction === 'run'

  return (
    <div className="wf-shell wf-designer wf-instanceview">
      <div className="wf-toolbar">
        <div className="wf-toolbar__brand">
          <button
            className="wf-btn wf-btn--ghost"
            onClick={() => openInstance(null)}
            title={tr("返回实例列表")}
          >
            {tr("← 实例列表")}</button>
          <span className="wf-toolbar__divider" aria-hidden="true" />
          <input
            className="wf-name"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={() => void commitRename()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setDraftName(instance.name)
                e.currentTarget.blur()
              }
            }}
            aria-label={tr("实例名称")}
            maxLength={120}
            disabled={busyAction !== ''}
          />
          <span className="wf-toolbar__divider" aria-hidden="true" />
          <span className="wf-wsreadonly" title={tr("工作区在创建实例时固定，不可修改")}>
            <svg viewBox="0 0 20 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 5.5a2 2 0 0 1 2-2h3.2c.5 0 1 .2 1.4.6l1 1h6.4a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
            <span className="wf-wsreadonly__label">{workspaceTitle}</span>
          </span>
        </div>
        <div className="wf-toolbar__actions">
          <div className="wf-toolbar__utilities" ref={menuRef}>
            <button
              className="wf-btn"
              onClick={() => setNodeCardsCollapsed((v) => !v)}
              title={nodeCardsCollapsed ? tr("展开全部节点内容") : tr("折叠全部节点内容")}
            >
              {nodeCardsCollapsed ? tr("展开全部") : tr("折叠全部")}
            </button>
            <div className="wf-dropdown">
              <button
                className="wf-btn"
                onClick={() => setMenu(menu === 'import' ? null : 'import')}
                disabled={busyAction !== '' || instance.status === 'running'}
              >
                {tr("导入 ▾")}</button>
              {menu === 'import' && (
                <div className="wf-dropdown__menu" role="menu">
                  <button className="wf-dropdown__item" role="menuitem" onClick={() => pickImport('structure')}>
                    {tr("流程定义")}</button>
                  <button className="wf-dropdown__item" role="menuitem" onClick={() => pickImport('data')}>
                    {tr("实例数据")}</button>
                  <button className="wf-dropdown__item" role="menuitem" onClick={() => pickImport('bundle')}>
                    {tr("流程定义和数据")}</button>
                </div>
              )}
            </div>
            <div className="wf-dropdown">
              <button className="wf-btn" onClick={() => setMenu(menu === 'export' ? null : 'export')}>
                {tr("导出 ▾")}</button>
              {menu === 'export' && (
                <div className="wf-dropdown__menu" role="menu">
                  <button className="wf-dropdown__item" role="menuitem" onClick={exportStructure}>
                    {tr("流程定义")}</button>
                  <button className="wf-dropdown__item" role="menuitem" onClick={exportData}>
                    {tr("实例数据")}</button>
                  <button className="wf-dropdown__item" role="menuitem" onClick={exportBundle}>
                    {tr("流程定义和数据")}</button>
                </div>
              )}
            </div>
          </div>
          <div className="wf-toolbar__primary-actions">
            <button
              className="wf-btn"
              onClick={() => void onReset()}
              disabled={busyAction !== '' || instance.status === 'running'}
              title={tr("重置实例：重新读取对应流程定义的最新版本，清空手动输入与运行数据，恢复为未运行状态（保留名称与工作区）")}
            >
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
                <path d="M4 4v6h6" />
                <path d="M4.5 15a8 8 0 1 0 2.2-8.6L4 10" />
              </svg>
              {tr("重置")}</button>
            <button
              className="wf-btn wf-btn--primary wf-btn--run"
              onClick={onRun}
              disabled={instance.status === 'running' || instance.status === 'waiting' || busyAction !== ''}
              title={
                instance.status === 'running'
                  ? tr("实例正在运行")
                  : instance.status === 'waiting'
                    ? tr("实例正在等待人工处理，暂不能直接运行")
                    : instance.status === 'idle'
                      ? tr("开始运行该实例")
                      : tr("直接重新运行该实例（保留已输入的数据，重新生成运行结果）")
              }
            >
              <svg className="wf-btn__icon" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
              {running ? tr("运行中…") : tr("运行")}
            </button>
            {canCancel ? (
              <button
                className="wf-btn wf-btn--danger"
                onClick={() => void onCancel()}
                disabled={busyAction !== ''}
                title={
                  instance.status === 'running'
                    ? tr("停止该实例并移出定时/监听运行时")
                    : tr("取消等待人工处理的实例")
                }
              >
                {instance.status === 'running' ? tr("停止实例") : tr("取消实例")}
              </button>
            ) : (
              <button
                className="wf-btn wf-btn--danger"
                onClick={() => void onDelete()}
                disabled={busyAction !== ''}
                title={tr("永久删除该实例（不影响流程定义）")}
              >
                {tr("删除实例")}</button>
            )}
          </div>
        </div>
      </div>

      <div className="wf-instmetarow">
        <span className="wf-instmetarow__item">
          <b>{tr("流程定义")}</b>
          {instance.workflowName}
        </span>
        <span className="wf-instmetarow__item">
          <b>{tr("实例 ID")}</b>
          {instance.id}
        </span>
        <span className="wf-instmetarow__item">
          <b>{tr("来源")}</b>
          {sourceLabel}
          {sourceDetail}
        </span>
        <span className="wf-instmetarow__item">
          <b>{tr("创建")}</b>
          {formatTime(instance.createdAt)}
        </span>
        <span className="wf-instmetarow__item">
          <b>{tr("更新")}</b>
          {formatTime(instance.updatedAt)}
        </span>
        <span className={`wf-status wf-status--${instance.status}`}>{INSTANCE_STATUS_LABEL[instance.status]}</span>
      </div>

      {error !== '' && <div className="wf-instanceerror wf-apperror">{error}</div>}

      {runtimeLabel !== '' && (
        <div className="wf-runtime-banner" role="status" title={runtimeBadgeTitle()}>
          <span className="wf-runtime-badge">{runtimeLabel}</span>
          <span className="wf-runtime-banner__text">
            {tr("该实例包含定时/监听节点：运行后持续生效并进入运行时，需人工点击「停止实例」停止并从运行时移出。")}</span>
        </div>
      )}

      <div className="wf-main wf-instancemain">
        <InstanceGraphView
          instance={instance}
          selectedNodeId={selectedNodeId}
          onSelectNode={(id) => selectNode(id)}
          nodesCollapsed={nodeCardsCollapsed}
        />
        {selectedNode !== undefined && (
          <InstanceNodeInspector
            instance={instance}
            node={selectedNode}
            state={selectedState}
            events={instance.events}
            busyAction={busyAction}
            onAction={(action, payload) => callAction(action, payload ?? {}, action)}
            onSessionAction={callSessionAction}
          />
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          void onImportFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
