import { tr } from '../i18n/index.js'
/**
 * Automation page: one row per schedule/listen node occurrence, showing the
 * workflow and instance it belongs to plus its runtime/instance state.
 *
 * @module components/AutomationView
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../store/app.js'
import { INSTANCE_STATUS_LABEL, formatTime, instanceHttpError } from './instanceUi.js'
import { ResizableSplit } from './ResizableSplit.js'
import { IconDismiss } from './FluentIcons.js'
import { dialogConfirm } from './Dialog.js'
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js'
import { ListBatchBar } from './ListBatchBar.js'
import { useListSelection } from './listSelection.js'
import type { InstanceStatus } from '../instance.js'

interface AutomationItem {
  key: string
  nodeId: string
  kind: 'schedule' | 'listen'
  label: string
  workflowId: string | null
  workflowName: string
  instanceId: string
  instanceName: string
  instanceStatus: InstanceStatus
  instanceTrigger: string
  runtimeActive: boolean
  nodeStatus: string
  nodeError: string | null
  lastRunId: string | null
  cron: string
  timezone: string
  text: string
  code: string
  minIntervalMs: string
  listenerPid: number | null
  listenerQueued: number
  createdAt: string
  updatedAt: string
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new Error(instanceHttpError(response.status, data.error))
  return data as T
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches
}

function kindLabel(kind: 'schedule' | 'listen'): string {
  return kind === 'schedule' ? tr("定时") : tr("监听")
}

function nodeStateLabel(status: string): string {
  switch (status) {
    case 'working':
      return tr("运行中")
    case 'approved':
      return tr("已就绪")
    case 'failed':
      return tr("失败")
    case 'skipped':
      return tr("已跳过")
    case 'in_review':
      return tr("待评审")
    case 'changes_requested':
      return tr("需修改")
    default:
      return tr("未开始")
  }
}

function configSummary(item: AutomationItem): string {
  if (item.kind === 'schedule') {
    const parts = [item.cron.trim() === '' ? tr("未配置 Cron") : item.cron.trim()]
    if (item.timezone.trim() !== '') parts.push(item.timezone.trim())
    return parts.join(' · ')
  }
  const interval = item.minIntervalMs.trim() === '' ? '500' : item.minIntervalMs.trim()
  const firstLine = item.code.split('\n').find((line) => line.trim() !== '')?.trim() ?? ''
  const preview = firstLine === '' ? tr("未配置监听脚本") : firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine
  return tr('最小间隔 {interval}ms · {preview}', { interval, preview })
}

export function AutomationView() {
  const [items, setItems] = useState<AutomationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState<'schedule' | 'listen'>('schedule')
  const [search, setSearch] = useState('')
  const [workflowFilter, setWorkflowFilter] = useState('')
  const [instanceFilter, setInstanceFilter] = useState('')
  const [instanceStatusFilter, setInstanceStatusFilter] = useState('')
  const [nodeStatusFilter, setNodeStatusFilter] = useState('')
  const [runtimeFilter, setRuntimeFilter] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedKey, setSelectedKey] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const selection = useListSelection()

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const data = await postJson<{ automations?: AutomationItem[] }>('/dsh-workflow/automations', {})
      setItems(Array.isArray(data.automations) ? data.automations : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const workflowOptions = useMemo(
    () => [...new Set(items.map((item) => item.workflowName))].sort((a, b) => a.localeCompare(b)),
    [items],
  )
  const instanceOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of items) map.set(item.instanceId, item.instanceName)
    return [...map.entries()].map(([id, name]) => ({ id, name }))
  }, [items])

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (item.kind !== view) return false
      if (workflowFilter !== '' && item.workflowName !== workflowFilter) return false
      if (instanceFilter !== '' && item.instanceId !== instanceFilter) return false
      if (instanceStatusFilter !== '' && item.instanceStatus !== instanceStatusFilter) return false
      if (nodeStatusFilter !== '' && item.nodeStatus !== nodeStatusFilter) return false
      if (runtimeFilter === 'active' && !item.runtimeActive) return false
      if (runtimeFilter === 'inactive' && item.runtimeActive) return false
      if (q === '') return true
      const haystack = `${item.label} ${item.workflowName} ${item.instanceName} ${item.instanceId} ${configSummary(item)}`
      return haystack.toLowerCase().includes(q)
    })
  }, [items, view, search, workflowFilter, instanceFilter, instanceStatusFilter, nodeStatusFilter, runtimeFilter])

  const totalPages = Math.max(1, Math.ceil(visibleItems.length / pageSize))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const pagedItems = useMemo(
    () => visibleItems.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [visibleItems, currentPage, pageSize],
  )

  useEffect(() => {
    setPage(1)
  }, [view, search, workflowFilter, instanceFilter, instanceStatusFilter, nodeStatusFilter, runtimeFilter])

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const selectedItem = items.find((item) => item.key === selectedKey) ?? null
  const selectedRow = pagedItems.find((item) => item.key === selectedKey) ?? selectedItem

  useEffect(() => {
    if (selectedKey === '' || items.some((item) => item.key === selectedKey)) return
    setSelectedKey('')
    setSheetOpen(false)
  }, [items, selectedKey])

  const selectItem = (key: string): void => {
    setSelectedKey(key)
    if (isMobileViewport()) setSheetOpen(true)
  }

  const closePreview = (): void => {
    setSelectedKey('')
    setSheetOpen(false)
  }

  const instanceAction = async (instanceId: string, action: 'run' | 'cancel'): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await postJson('/dsh-workflow/instances/action', {
        instanceId,
        action,
        ...(action === 'cancel' ? { payload: { reason: tr("用户在自动化页停止实例") } } : {}),
      })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const batchInstanceAction = async (action: 'run' | 'cancel'): Promise<void> => {
    const targets = items.filter((item) => selection.selected.has(item.key))
    const ids = [...new Set(targets.map((item) => item.instanceId))]
    const byId = new Map(items.map((item) => [item.instanceId, item]))
    const applicable = ids.filter((id) => {
      const status = byId.get(id)?.instanceStatus
      if (action === 'run') return status !== undefined && status !== 'running' && status !== 'waiting'
      return status === 'running' || status === 'waiting'
    })
    if (applicable.length === 0) return
    if (action === 'cancel') {
      const ok = await dialogConfirm(tr("批量停止实例"), {
        detail: tr('确定停止选中的 {count} 个实例吗？将停止其定时/监听运行时并从运行时移除。', { count: applicable.length }),
        confirmText: tr("停止"),
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setError('')
    const failures: string[] = []
    for (const id of applicable) {
      try {
        await postJson('/dsh-workflow/instances/action', {
          instanceId: id,
          action,
          ...(action === 'cancel' ? { payload: { reason: tr("用户在自动化页批量停止实例") } } : {}),
        })
      } catch (err) {
        failures.push(`${id}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length > 0) setError(tr('部分操作失败：{failures}', { failures: failures.join(tr('；')) }))
    selection.exit()
    setBusy(false)
    await load()
  }

  const renderWorkbench = (mobile = false) => {
    const item = selectedItem
    if (item === null) {
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__eyebrow">{tr("AUTOMATION · 自动化节点")}</div>
          <div className="wf-workbench__empty">
            <p className="wf-workbench__empty-title">{tr("选择一个自动化节点")}</p>
            <p>{tr("点击左侧记录查看节点配置、所属流程与实例。")}</p>
          </div>
        </div>
      )
    }
    const runtimeText =
      item.instanceStatus === 'running'
        ? item.runtimeActive
          ? tr("运行时已启动")
          : tr("实例运行中（节点未激活）")
        : tr('未启动（实例{status}）', { status: INSTANCE_STATUS_LABEL[item.instanceStatus] })
    return (
      <div className="wf-workbench">
        <div className="wf-workbench__head">
          <div className="wf-workbench__eyebrow">{tr("AUTOMATION · 自动化节点")}</div>
          {!mobile && (
            <button className="wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close" onClick={closePreview} aria-label={tr("关闭预览")}>
              <IconDismiss size={16} />
            </button>
          )}
        </div>
        <div className="wf-workbench__title-row">
          <h2 className="wf-workbench__title">{item.label}</h2>
          <span className={`wf-run-kind ${item.kind === 'schedule' ? 'wf-run-kind--trial' : 'wf-run-kind--instance'}`}>
            {kindLabel(item.kind)}
          </span>
          {item.runtimeActive && <span className="wf-runtime-badge">{tr("运行中")}</span>}
        </div>
        <p className="wf-workbench__desc">{configSummary(item)}</p>
        <dl className="wf-workbench__meta">
          <div className="wf-workbench__kv">
            <dt>{tr("所属流程")}</dt>
            <dd>{item.workflowName}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("所属实例")}</dt>
            <dd>{item.instanceName}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("实例状态")}</dt>
            <dd>
              <span className={`wf-status wf-status--${item.instanceStatus}`}>
                {INSTANCE_STATUS_LABEL[item.instanceStatus]}
              </span>
            </dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("运行状态")}</dt>
            <dd>{runtimeText}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("节点状态")}</dt>
            <dd>
              {nodeStateLabel(item.nodeStatus)}
              {item.nodeError !== null && item.nodeError !== '' ? ` · ${item.nodeError}` : ''}
            </dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("节点 ID")}</dt>
            <dd>{item.nodeId}</dd>
          </div>
          <div className="wf-workbench__kv wf-workbench__kv--wide">
            <dt>{tr("实例 ID")}</dt>
            <dd>{item.instanceId}</dd>
          </div>
          {item.kind === 'schedule' ? (
            <>
              <div className="wf-workbench__kv">
                <dt>Cron</dt>
                <dd>{item.cron.trim() === '' ? '—' : item.cron}</dd>
              </div>
              <div className="wf-workbench__kv">
                <dt>{tr("时区")}</dt>
                <dd>{item.timezone.trim() === '' ? tr("系统默认时区") : item.timezone}</dd>
              </div>
              {item.text.trim() !== '' && (
                <div className="wf-workbench__kv wf-workbench__kv--wide">
                  <dt>{tr("任务文字")}</dt>
                  <dd>{item.text}</dd>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="wf-workbench__kv">
                <dt>{tr("最小触发间隔")}</dt>
                <dd>{item.minIntervalMs.trim() === '' ? '500' : item.minIntervalMs} ms</dd>
              </div>
              <div className="wf-workbench__kv">
                <dt>{tr("监听进程")}</dt>
                <dd>{item.listenerPid === null ? tr("未启动") : tr('pid {pid} · 排队 {queued}', { pid: item.listenerPid, queued: item.listenerQueued })}</dd>
              </div>
            </>
          )}
          <div className="wf-workbench__kv">
            <dt>{tr("创建时间")}</dt>
            <dd>{formatTime(item.createdAt)}</dd>
          </div>
          <div className="wf-workbench__kv">
            <dt>{tr("更新时间")}</dt>
            <dd>{formatTime(item.updatedAt)}</dd>
          </div>
        </dl>
        {item.kind === 'listen' && item.code.trim() !== '' && (
          <pre className="wf-summary__pre">{item.code}</pre>
        )}
        <div className="wf-actions wf-workbench__actions">
          <button
            className="wf-btn wf-btn--primary"
            onClick={() => useAppStore.getState().openInstance(item.instanceId)}
          >
            {tr("打开实例")}</button>
          {item.instanceStatus === 'running' ? (
            <button
              className="wf-btn wf-btn--danger"
              disabled={busy}
              onClick={() => void instanceAction(item.instanceId, 'cancel')}
            >
              {tr("停止实例")}</button>
          ) : item.instanceStatus === 'waiting' ? null : (
            <button
              className="wf-btn"
              disabled={busy}
              onClick={() => void instanceAction(item.instanceId, 'run')}
            >
              {tr("运行实例")}</button>
          )}
        </div>
      </div>
    )
  }

  const selectedInstances = items.filter((item) => selection.selected.has(item.key))
  const selectedInstanceIds = [...new Set(selectedInstances.map((item) => item.instanceId))]
  const selectedById = new Map(selectedInstances.map((item) => [item.instanceId, item]))
  const runnableSelected = selectedInstanceIds.some((id) => {
    const status = selectedById.get(id)?.instanceStatus
    return status !== undefined && status !== 'running' && status !== 'waiting'
  })
  const stoppableSelected = selectedInstanceIds.some((id) => {
    const status = selectedById.get(id)?.instanceStatus
    return status === 'running' || status === 'waiting'
  })

  return (
    <div className="wf-apppage">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">{tr("自动化")}</h1>
          <div className="wf-apppage__sub">{tr("展示各流程实例中的定时 / 监听节点及其所属流程、实例与运行状态")}</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void load()} disabled={loading || busy}>
            {tr("刷新")}</button>
          {!selection.selecting && (
            <button className="wf-btn" onClick={selection.enter} disabled={visibleItems.length === 0}>
              {tr("选择")}</button>
          )}
        </div>
      </div>

      <ResizableSplit
        open={selectedKey !== ''}
        storageKey="dsh-workflow:split:automation"
        right={renderWorkbench()}
        left={
          <>
            <div className="wf-instfilters">
              <div className="wf-seg" role="tablist" aria-label={tr("自动化节点类型")}>
                <button
                  type="button"
                  className={view === 'schedule' ? 'wf-seg__btn is-active' : 'wf-seg__btn'}
                  onClick={() => {
                    setView('schedule')
                    setPage(1)
                    selection.exit()
                    closePreview()
                  }}
                >
                  {tr("定时（")}{items.filter((item) => item.kind === 'schedule').length}）
                </button>
                <button
                  type="button"
                  className={view === 'listen' ? 'wf-seg__btn is-active' : 'wf-seg__btn'}
                  onClick={() => {
                    setView('listen')
                    setPage(1)
                    selection.exit()
                    closePreview()
                  }}
                >
                  {tr("监听（")}{items.filter((item) => item.kind === 'listen').length}）
                </button>
              </div>
              <input
                className="wf-input"
                placeholder={tr("搜索节点 / 流程 / 实例")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="wf-select"
                value={workflowFilter}
                onChange={(e) => setWorkflowFilter(e.target.value)}
                aria-label={tr("流程过滤")}
              >
                <option value="">{tr("全部流程")}</option>
                {workflowOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                className="wf-select"
                value={instanceFilter}
                onChange={(e) => setInstanceFilter(e.target.value)}
                aria-label={tr("实例过滤")}
              >
                <option value="">{tr("全部实例")}</option>
                {instanceOptions.map((instance) => (
                  <option key={instance.id} value={instance.id}>
                    {instance.name}
                  </option>
                ))}
              </select>
              <select
                className="wf-select"
                value={instanceStatusFilter}
                onChange={(e) => setInstanceStatusFilter(e.target.value)}
                aria-label={tr("实例状态过滤")}
              >
                <option value="">{tr("全部实例状态")}</option>
                {(['idle', 'running', 'waiting', 'succeeded', 'failed', 'cancelled'] as InstanceStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {INSTANCE_STATUS_LABEL[status]}
                  </option>
                ))}
              </select>
              <select
                className="wf-select"
                value={nodeStatusFilter}
                onChange={(e) => setNodeStatusFilter(e.target.value)}
                aria-label={tr("节点状态过滤")}
              >
                <option value="">{tr("全部节点状态")}</option>
                {['pending', 'working', 'approved', 'failed', 'skipped', 'in_review', 'changes_requested'].map((status) => (
                  <option key={status} value={status}>
                    {nodeStateLabel(status)}
                  </option>
                ))}
              </select>
              <select
                className="wf-select"
                value={runtimeFilter}
                onChange={(e) => setRuntimeFilter(e.target.value)}
                aria-label={tr("运行状态过滤")}
              >
                <option value="">{tr("全部运行状态")}</option>
                <option value="active">{tr("运行时已启动")}</option>
                <option value="inactive">{tr("未启动")}</option>
              </select>
            </div>

            {selection.selecting && (
              <ListBatchBar
                totalOnPage={pagedItems.length}
                selectedCount={selection.selected.size}
                allOnPageSelected={pagedItems.length > 0 && pagedItems.every((item) => selection.selected.has(item.key))}
                onToggleAll={() => {
                  const ids = pagedItems.map((item) => item.key)
                  if (ids.length > 0 && ids.every((id) => selection.selected.has(id))) selection.remove(ids)
                  else selection.add(ids)
                }}
                onExit={selection.exit}
              >
                <button
                  type="button"
                  className="wf-btn wf-btn--xs"
                  disabled={busy || !runnableSelected}
                  onClick={() => void batchInstanceAction('run')}
                >
                  {tr("批量运行实例")}</button>
                <button
                  type="button"
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  disabled={busy || !stoppableSelected}
                  onClick={() => void batchInstanceAction('cancel')}
                >
                  {tr("批量停止实例")}</button>
              </ListBatchBar>
            )}

            {error !== '' && <div className="wf-apperror">{error}</div>}

            <div className="wf-instlist">
              {loading ? (
                <div className="wf-appempty">{tr("加载中…")}</div>
              ) : visibleItems.length === 0 ? (
                <div className="wf-appempty">
                  {view === 'schedule' ? tr("暂无定时节点") : tr("暂无监听节点")}
                </div>
              ) : (
                pagedItems.map((item) => (
                  <div
                    key={item.key}
                    className={[
                      'wf-instrow',
                      selectedKey === item.key ? 'wf-instrow--selected' : '',
                      selection.selecting ? 'wf-row--selecting' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (selection.selecting) selection.toggle(item.key)
                      else selectItem(item.key)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (selection.selecting) selection.toggle(item.key)
                        else selectItem(item.key)
                      }
                    }}
                  >
                    <div className="wf-instrow__top">
                      {selection.selecting && (
                        <input
                          type="checkbox"
                          className="wf-row-checkbox"
                          checked={selection.selected.has(item.key)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => selection.toggle(item.key)}
                          aria-label={tr('选择 {name}', { name: item.label })}
                        />
                      )}
                      <span className="wf-instrow__title-group">
                        <span className="wf-instrow__title" title={item.label}>
                          {item.label}
                        </span>
                        <span className={`wf-run-kind ${item.kind === 'schedule' ? 'wf-run-kind--trial' : 'wf-run-kind--instance'}`}>
                          {kindLabel(item.kind)}
                        </span>
                      </span>
                      <span
                        className={`wf-status wf-status--${
                          item.instanceStatus === 'running' && item.runtimeActive
                            ? 'running'
                            : item.instanceStatus
                        }`}
                      >
                        {item.instanceStatus === 'running' && item.runtimeActive
                          ? tr("运行中")
                          : INSTANCE_STATUS_LABEL[item.instanceStatus]}
                      </span>
                    </div>
                    <div className="wf-instrow__meta">
                      <span>{tr("流程：")}{item.workflowName}</span>
                      <span>{tr("实例：")}{item.instanceName}</span>
                      <span>{configSummary(item)}</span>
                    </div>
                    <div className="wf-instrow__desc">
                      {item.runtimeActive
                        ? tr("运行时已启动")
                        : item.instanceStatus === 'running'
                          ? tr("实例运行中（节点未激活）")
                          : tr('实例{status}', { status: INSTANCE_STATUS_LABEL[item.instanceStatus] })}
                      {item.nodeError !== null && item.nodeError !== '' ? ` · ${item.nodeError}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={visibleItems.length}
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
          <div className="wf-sheet" role="dialog" aria-label={tr("自动化节点详情")}>
            <div className="wf-sheet__handle" />
            <div className="wf-sheet__head">
              <button className="wf-btn wf-btn--icon wf-btn--ghost" onClick={() => setSheetOpen(false)} aria-label={tr("关闭")}>
                <IconDismiss size={16} />
              </button>
            </div>
            {renderWorkbench(true)}
          </div>
        </div>
      )}
    </div>
  )
}
