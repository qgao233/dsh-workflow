/**
 * Automation page: scheduled tasks and resident listeners, laid out with the
 * same master-detail card list/workbench structure as workflows and instances.
 *
 * @module components/AutomationView
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { StoredRun } from '../store/canvas.js'
import { useCanvasStore } from '../store/canvas.js'
import { useAppStore } from '../store/app.js'
import { formatTime } from './instanceUi.js'
import { ResizableSplit } from './ResizableSplit.js'
import { IconDismiss } from './FluentIcons.js'
import { dialogConfirm } from './Dialog.js'
import { Pagination, DEFAULT_PAGE_SIZE } from './Pagination.js'
import { ListBatchBar } from './ListBatchBar.js'
import { useListSelection } from './listSelection.js'

type Schedule = {
  id: string
  name: string
  cron: string
  input?: string
  status: 'active' | 'ended'
  workflowKey: string
  hasWorkflow: boolean
  lastFired?: string
  nextFire?: string
  overdue?: boolean
  running?: boolean
}

type RunMeta = {
  runId: string
  workflowName: string
  workflowKey?: string
  scheduleId?: string
  instanceId?: string
  nodeId?: string
  trigger: 'manual' | 'cron' | 'listen'
  startedAt: string
  durationMs: number
  status: 'ok' | 'error'
  failed: number
  nodeCount: number
}

type ListenerRow = {
  workflowId: string
  nodeId: string
  label: string
  enabled: boolean
  status: 'stopped' | 'running' | 'error'
  pid?: number
  startedAt?: string
  lastEventAt?: string
  fireCount: number
  droppedCount: number
  queued: number
  readyLine?: string
  lastError?: string
}

type ListenerLogs = { logs: string[]; events: string[] }

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`)
  return data as T
}

function absolute(iso: string | undefined): string {
  if (iso === undefined) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function when(iso: string | undefined): string {
  if (iso === undefined) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const diff = date.getTime() - Date.now()
  const label = absolute(iso)
  if (Math.abs(diff) < 60_000) return label
  if (diff > 0 && diff < 6 * 60 * 60 * 1000) return `${label}（${Math.round(diff / 60_000)} 分钟后）`
  if (diff < 0 && diff > -6 * 60 * 60 * 1000) return `${label}（${Math.round(-diff / 60_000)} 分钟前）`
  return label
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
  if (trigger === 'cron') return '定时'
  if (trigger === 'listen') return '监听'
  return '手动'
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches
}

function listenerKey(row: ListenerRow): string {
  return `listener:${row.workflowId}::${row.nodeId}`
}

export function AutomationView() {
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [listeners, setListeners] = useState<ListenerRow[]>([])
  const [runs, setRuns] = useState<RunMeta[]>([])
  const [view, setView] = useState<'tasks' | 'listeners'>('tasks')
  const [selectedKey, setSelectedKey] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [detail, setDetail] = useState<StoredRun | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [listenerLogs, setListenerLogs] = useState<Record<string, ListenerLogs>>({})
  const [listenerRuns, setListenerRuns] = useState<Record<string, RunMeta[]>>({})
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const selection = useListSelection()

  const refresh = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const [scheduleData, runData, listenerData] = await Promise.all([
        postJson<{ schedules?: Schedule[] }>('/dsh-workflow/schedules', {}),
        postJson<{ runs?: RunMeta[] }>('/dsh-workflow/runs', { limit: 200 }),
        postJson<{ listeners?: ListenerRow[] }>('/dsh-workflow/listeners', {}),
      ])
      setSchedules(scheduleData.schedules ?? [])
      setRuns(runData.runs ?? [])
      setListeners(listenerData.listeners ?? [])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const runsBySchedule = useMemo(() => {
    const map = new Map<string, RunMeta[]>()
    for (const run of runs) {
      if (run.scheduleId === undefined) continue
      const list = map.get(run.scheduleId) ?? []
      list.push(run)
      map.set(run.scheduleId, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
    }
    return map
  }, [runs])

  const selectedSchedule =
    selectedKey.startsWith('task:') ? schedules.find((row) => `task:${row.id}` === selectedKey) ?? null : null
  const selectedListener =
    selectedKey.startsWith('listener:')
      ? listeners.find((row) => listenerKey(row) === selectedKey) ?? null
      : null

  const loadListenerDetail = useCallback(async (row: ListenerRow): Promise<void> => {
    const key = listenerKey(row)
    try {
      const [logData, runData] = await Promise.all([
        postJson<ListenerLogs>('/dsh-workflow/listener/logs', {
          workflowId: row.workflowId,
          nodeId: row.nodeId,
        }),
        postJson<{ runs?: RunMeta[] }>('/dsh-workflow/runs', {
          workflowId: row.workflowId,
          nodeId: row.nodeId,
          limit: 20,
        }),
      ])
      setListenerLogs((prev) => ({ ...prev, [key]: { logs: logData.logs ?? [], events: logData.events ?? [] } }))
      setListenerRuns((prev) => ({ ...prev, [key]: runData.runs ?? [] }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    if (selectedListener !== null) void loadListenerDetail(selectedListener)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey])

  useEffect(() => {
    if (selectedKey === '') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setDetail(null)
        if (selectedKey === '') return
        setSelectedKey('')
        setSheetOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedKey])

  const selectRow = (key: string): void => {
    setDetail(null)
    setSelectedKey(key)
    if (isMobileViewport()) setSheetOpen(true)
  }

  const closePreview = (): void => {
    setDetail(null)
    setSelectedKey('')
    setSheetOpen(false)
  }

  const taskAction = async (action: 'clear' | 'resume' | 'delete', id: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await postJson('/dsh-workflow/schedule', { action, id })
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const runTask = async (schedule: Schedule): Promise<void> => {
    setError('')
    setRunningId(schedule.id)
    try {
      await postJson('/dsh-workflow/schedule', { action: 'run', id: schedule.id })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRunningId(null)
      await refresh()
    }
  }

  const listenerAction = async (action: 'start' | 'stop' | 'restart', row: ListenerRow): Promise<void> => {
    setError('')
    try {
      await postJson(`/dsh-workflow/listener/${action}`, { workflowId: row.workflowId, nodeId: row.nodeId })
      await refresh()
      if (selectedKey === listenerKey(row)) await loadListenerDetail(row)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const clearListenerRuns = async (row: ListenerRow): Promise<void> => {
    const ok = await dialogConfirm('清空监听记录', {
      detail: '删除这条监听的全部运行记录（只删记录，不删工作流）。',
      confirmText: '清空',
      danger: true,
    })
    if (!ok) return
    setError('')
    try {
      await postJson('/dsh-workflow/listener/runs/clear', { workflowId: row.workflowId, nodeId: row.nodeId })
      const key = listenerKey(row)
      setListenerRuns((prev) => ({ ...prev, [key]: [] }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const deleteListenerRow = async (row: ListenerRow): Promise<void> => {
    const ok = await dialogConfirm('删除监听', {
      detail: '停止并从自动化中移除这条监听（工作流里的节点保留）。',
      confirmText: '删除',
      danger: true,
    })
    if (!ok) return
    setError('')
    try {
      await postJson('/dsh-workflow/listener/delete', { workflowId: row.workflowId, nodeId: row.nodeId })
      if (selectedKey === listenerKey(row)) closePreview()
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const openRun = async (runId: string): Promise<void> => {
    setDetailLoading(true)
    setError('')
    try {
      const data = await postJson<{ run: StoredRun }>('/dsh-workflow/run-detail', { runId })
      setDetail(data.run)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDetailLoading(false)
    }
  }

  const replay = (run: StoredRun): void => {
    useCanvasStore.getState().showRun(run)
    useAppStore.getState().openDesigner(useCanvasStore.getState().workflowId ?? null)
  }

  const renderRunDetail = (run: StoredRun, mobile = false) => (
    <div className="wf-workbench">
      <div className="wf-workbench__head">
        <div className="wf-workbench__eyebrow">RUN · 运行详情</div>
        {!mobile && (
          <button className="wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close" onClick={closePreview} aria-label="关闭预览">
            <IconDismiss size={16} />
          </button>
        )}
      </div>
      <h2 className="wf-workbench__title">{run.workflowName}</h2>
      <p className="wf-workbench__desc">{run.runId}</p>
      <dl className="wf-workbench__meta">
        <div className="wf-workbench__kv">
          <dt>状态</dt>
          <dd>
            <span className={`wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`}>
              {run.status === 'ok' ? '成功' : '有失败节点'}
            </span>
          </dd>
        </div>
        <div className="wf-workbench__kv">
          <dt>来源</dt>
          <dd>{triggerLabel(run.trigger)}</dd>
        </div>
        <div className="wf-workbench__kv">
          <dt>开始时间</dt>
          <dd>{formatTime(run.startedAt)}</dd>
        </div>
        <div className="wf-workbench__kv">
          <dt>耗时</dt>
          <dd>{seconds(run.durationMs)}</dd>
        </div>
      </dl>
      <div className="wf-actions wf-workbench__actions">
        <button className="wf-btn" onClick={() => setDetail(null)}>
          返回任务
        </button>
        {run.instanceId !== undefined && (
          <button className="wf-btn" onClick={() => useAppStore.getState().openInstance(run.instanceId ?? null)}>
            打开实例
          </button>
        )}
        <button className="wf-btn wf-btn--primary" onClick={() => replay(run)} disabled={run.doc === null}>
          在画布回放
        </button>
      </div>
      <div className="wf-run-detail__body">
        <table className="wf-run-table">
          <thead>
            <tr>
              <th>节点</th>
              <th>类型</th>
              <th>状态</th>
              <th>耗时</th>
              <th>输出 / 错误</th>
            </tr>
          </thead>
          <tbody>
            {run.nodes.map((node) => {
              const text = node.error ?? valueText(node.output)
              const logs = (node.logs ?? []).join('\n')
              return (
                <tr key={node.id}>
                  <td className="wf-run-table__label">{node.label ?? node.id}</td>
                  <td className="wf-run-table__kind">{node.kind}</td>
                  <td>
                    <span className={`wf-run-table__status wf-run-table__status--${node.status}`}>
                      {node.status === 'ok' ? '成功' : node.status === 'error' ? '失败' : '跳过'}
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
          <div className="wf-run-detail__outputTitle">最终输出</div>
          <pre className="wf-run-detail__pre">{valueText(run.output) || '（这次运行没有返回值）'}</pre>
        </div>
      </div>
    </div>
  )

  const renderWorkbench = (mobile = false) => {
    if (detail !== null) return renderRunDetail(detail, mobile)
    if (detailLoading) {
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__eyebrow">RUN · 运行详情</div>
          <div className="wf-workbench__empty">
            <p>加载中…</p>
          </div>
        </div>
      )
    }
    if (selectedSchedule !== null) {
      const schedule = selectedSchedule
      const ownRuns = runsBySchedule.get(schedule.id) ?? []
      const latest = ownRuns[0]
      const running = runningId === schedule.id || schedule.running === true
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__head">
            <div className="wf-workbench__eyebrow">AUTOMATION · 定时任务</div>
            {!mobile && (
              <button className="wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close" onClick={closePreview} aria-label="关闭预览">
                <IconDismiss size={16} />
              </button>
            )}
          </div>
          <h2 className="wf-workbench__title">{schedule.name}</h2>
          <p className="wf-workbench__desc">Cron：{schedule.cron}</p>
          <dl className="wf-workbench__meta">
            <div className="wf-workbench__kv">
              <dt>状态</dt>
              <dd>
                <span className={`wf-status wf-status--${running ? 'running' : schedule.status === 'active' ? 'succeeded' : 'cancelled'}`}>
                  {running ? '运行中' : schedule.status === 'active' ? '已开启' : '已结束'}
                </span>
              </dd>
            </div>
            <div className="wf-workbench__kv">
              <dt>下次触发</dt>
              <dd>{schedule.overdue === true ? `待补跑 · 原定 ${absolute(schedule.nextFire)}` : when(schedule.nextFire)}</dd>
            </div>
            <div className="wf-workbench__kv">
              <dt>上次触发</dt>
              <dd>{when(latest?.startedAt ?? schedule.lastFired)}</dd>
            </div>
            <div className="wf-workbench__kv">
              <dt>流程定义</dt>
              <dd>{schedule.workflowKey}</dd>
            </div>
            {schedule.input !== undefined && schedule.input !== '' && (
              <div className="wf-workbench__kv wf-workbench__kv--wide">
                <dt>任务文字</dt>
                <dd>{schedule.input}</dd>
              </div>
            )}
          </dl>
          <div className="wf-actions wf-workbench__actions">
            <button
              className="wf-btn wf-btn--primary"
              onClick={() => void runTask(schedule)}
              disabled={busy || running}
              title={running ? '正在创建实例…' : '按已保存的快照创建实例（创建后需在实例画布手动运行）'}
            >
              {running ? '创建中…' : '创建实例'}
            </button>
            {schedule.status === 'active' ? (
              <button
                className="wf-btn wf-btn--danger"
                onClick={() => void taskAction('clear', schedule.id)}
                disabled={busy || running}
                title="停止定时，但保留任务和运行记录"
              >
                取消定时
              </button>
            ) : (
              <>
                <button
                  className="wf-btn"
                  onClick={() => void taskAction('resume', schedule.id)}
                  disabled={busy || running}
                >
                  恢复定时
                </button>
                <button
                  className="wf-btn wf-btn--danger"
                  onClick={async () => {
                    const ok = await dialogConfirm('删除定时任务', {
                      detail: '彻底删除该定时任务记录（运行历史仍保留在运行记录里）。',
                      confirmText: '删除',
                      danger: true,
                    })
                    if (ok) {
                      await taskAction('delete', schedule.id)
                      closePreview()
                    }
                  }}
                  disabled={busy || running}
                >
                  删除
                </button>
              </>
            )}
          </div>
          <section className="wf-workbench__section">
            <div className="wf-workbench__section-title">运行记录（{ownRuns.length}）</div>
            {ownRuns.length === 0 ? (
              <div className="wf-appempty">还没有运行记录</div>
            ) : (
              ownRuns.map((run) => (
                <button key={run.runId} className="wf-workbench__run-row" onClick={() => void openRun(run.runId)}>
                  <span className={`wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`}>
                    {run.status === 'ok' ? '成功' : '失败'}
                  </span>
                  <span className="wf-workbench__run-main">
                    <span>{when(run.startedAt)}</span>
                    <span className="wf-muted"> · {run.nodeCount} 节点 · {seconds(run.durationMs)}</span>
                  </span>
                </button>
              ))
            )}
          </section>
        </div>
      )
    }
    if (selectedListener !== null) {
      const row = selectedListener
      const key = listenerKey(row)
      const logs = listenerLogs[key]
      const ownRuns = listenerRuns[key] ?? []
      return (
        <div className="wf-workbench">
          <div className="wf-workbench__head">
            <div className="wf-workbench__eyebrow">AUTOMATION · 监听任务</div>
            {!mobile && (
              <button className="wf-btn wf-btn--icon wf-btn--ghost wf-workbench__close" onClick={closePreview} aria-label="关闭预览">
                <IconDismiss size={16} />
              </button>
            )}
          </div>
          <h2 className="wf-workbench__title">{row.label}</h2>
          <p className="wf-workbench__desc">触发 {row.fireCount} 次 · 排队 {row.queued} · 丢弃 {row.droppedCount}</p>
          <dl className="wf-workbench__meta">
            <div className="wf-workbench__kv">
              <dt>状态</dt>
              <dd>
                <span className={`wf-status wf-status--${row.status === 'running' ? 'running' : row.status === 'error' ? 'failed' : 'cancelled'}`}>
                  {row.status === 'running' ? `运行中${row.pid ? ` · ${row.pid}` : ''}` : row.status === 'error' ? '异常' : '已停止'}
                </span>
              </dd>
            </div>
            <div className="wf-workbench__kv">
              <dt>上次事件</dt>
              <dd>{when(row.lastEventAt)}</dd>
            </div>
            <div className="wf-workbench__kv wf-workbench__kv--wide">
              <dt>工作流 / 节点</dt>
              <dd>{row.workflowId} · {row.nodeId}</dd>
            </div>
            {row.readyLine && (
              <div className="wf-workbench__kv wf-workbench__kv--wide">
                <dt>监听目标</dt>
                <dd>{row.readyLine}</dd>
              </div>
            )}
            {row.lastError && (
              <div className="wf-workbench__kv wf-workbench__kv--wide">
                <dt>错误</dt>
                <dd>{row.lastError}</dd>
              </div>
            )}
          </dl>
          <div className="wf-actions wf-workbench__actions">
            {row.status === 'running' ? (
              <button className="wf-btn" onClick={() => void listenerAction('stop', row)} disabled={busy}>
                停止
              </button>
            ) : (
              <button className="wf-btn wf-btn--primary" onClick={() => void listenerAction('start', row)} disabled={busy}>
                启动
              </button>
            )}
            <button className="wf-btn" onClick={() => void listenerAction('restart', row)} disabled={busy}>
              重启
            </button>
            <button
              className="wf-btn wf-btn--danger"
              onClick={() => void clearListenerRuns(row)}
              disabled={busy || ownRuns.length === 0}
            >
              清空记录
            </button>
            <button className="wf-btn wf-btn--danger" onClick={() => void deleteListenerRow(row)} disabled={busy}>
              删除
            </button>
          </div>
          <section className="wf-workbench__section">
            <div className="wf-workbench__section-title">运行记录（{ownRuns.length}）</div>
            {ownRuns.length === 0 ? (
              <div className="wf-appempty">还没有运行记录</div>
            ) : (
              ownRuns.map((run) => (
                <button key={run.runId} className="wf-workbench__run-row" onClick={() => void openRun(run.runId)}>
                  <span className={`wf-status wf-status--${run.status === 'ok' ? 'succeeded' : 'failed'}`}>
                    {run.status === 'ok' ? '成功' : '失败'}
                  </span>
                  <span className="wf-workbench__run-main">
                    <span>{when(run.startedAt)}</span>
                    <span className="wf-muted"> · {run.nodeCount} 节点 · {seconds(run.durationMs)}</span>
                  </span>
                </button>
              ))
            )}
            <div className="wf-workbench__section-title">最近事件（{logs?.events.length ?? 0}）</div>
            {(logs?.events ?? []).slice(-5).map((event, index) => (
              <pre key={`ev-${index}`} className="wf-summary__pre">{event}</pre>
            ))}
            <div className="wf-workbench__section-title">stderr（最近 {Math.min(logs?.logs.length ?? 0, 20)} 行）</div>
            {(logs?.logs ?? []).slice(-20).map((line, index) => (
              <pre key={`log-${index}`} className="wf-summary__pre">{line}</pre>
            ))}
          </section>
        </div>
      )
    }
    return (
      <div className="wf-workbench">
        <div className="wf-workbench__eyebrow">AUTOMATION · 自动化</div>
        <div className="wf-workbench__empty">
          <p className="wf-workbench__empty-title">选择一项任务</p>
          <p>点击左侧定时或监听任务查看详情与操作。</p>
        </div>
      </div>
    )
  }

  const rows =
    view === 'tasks'
      ? schedules.map((schedule) => {
          const ownRuns = runsBySchedule.get(schedule.id) ?? []
          const latest = ownRuns[0]
          const running = runningId === schedule.id || schedule.running === true
          return {
            key: `task:${schedule.id}`,
            title: schedule.name,
            statusText: running ? '运行中' : schedule.status === 'active' ? '已开启' : '已结束',
            statusClass: running ? 'running' : schedule.status === 'active' ? 'succeeded' : 'cancelled',
            meta: [
              schedule.cron,
              schedule.overdue === true ? `待补跑 · 原定 ${absolute(schedule.nextFire)}` : `下次 ${when(schedule.nextFire)}`,
              `上次 ${when(latest?.startedAt ?? schedule.lastFired)}`,
            ],
            desc: schedule.input?.trim() ? schedule.input : `流程定义 ${schedule.workflowKey}`,
          }
        })
      : listeners.map((row) => ({
          key: listenerKey(row),
          title: row.label,
          statusText: row.status === 'running' ? `运行中${row.pid ? ` · ${row.pid}` : ''}` : row.status === 'error' ? '异常' : '已停止',
          statusClass: row.status === 'running' ? 'running' : row.status === 'error' ? 'failed' : 'cancelled',
          meta: [`触发 ${row.fireCount}`, `排队 ${row.queued}`, `丢弃 ${row.droppedCount}`, `上次 ${when(row.lastEventAt)}`],
          desc: row.readyLine ?? row.lastError ?? `${row.workflowId} · ${row.nodeId}`,
        }))

  const selectedRow = rows.find((row) => row.key === selectedKey) ?? null
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const pagedRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const batchSchedule = async (action: 'run' | 'clear' | 'delete'): Promise<void> => {
    const targets = schedules.filter((schedule) => {
      if (!selection.selected.has(`task:${schedule.id}`)) return false
      if (action === 'clear') return schedule.status === 'active'
      if (action === 'delete') return schedule.status === 'ended'
      return !(schedule.running === true || runningId === schedule.id)
    })
    if (targets.length === 0) return
    if (action === 'delete') {
      const ok = await dialogConfirm('批量删除定时任务', {
        detail: `确定删除选中的 ${targets.length} 个已结束定时任务吗？`,
        confirmText: '删除',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setError('')
    const failures: string[] = []
    for (const schedule of targets) {
      try {
        await postJson('/dsh-workflow/schedule', { action, id: schedule.id })
      } catch (err) {
        failures.push(`${schedule.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length > 0) setError(`部分操作失败：${failures.join('；')}`)
    selection.exit()
    setBusy(false)
    await refresh()
  }

  const batchListener = async (action: 'start' | 'stop' | 'restart' | 'delete'): Promise<void> => {
    const targets = listeners.filter((row) => {
      if (!selection.selected.has(listenerKey(row))) return false
      if (action === 'stop') return row.status === 'running'
      if (action === 'start') return row.status !== 'running'
      return true
    })
    if (targets.length === 0) return
    if (action === 'delete') {
      const ok = await dialogConfirm('批量删除监听', {
        detail: `确定停止并删除选中的 ${targets.length} 个监听任务吗（工作流里的节点保留）？`,
        confirmText: '删除',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setError('')
    const failures: string[] = []
    for (const row of targets) {
      try {
        await postJson(`/dsh-workflow/listener/${action}`, { workflowId: row.workflowId, nodeId: row.nodeId })
      } catch (err) {
        failures.push(`${row.label}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length > 0) setError(`部分操作失败：${failures.join('；')}`)
    if (action === 'delete' && selectedListener !== null && targets.some((row) => listenerKey(row) === listenerKey(selectedListener))) {
      closePreview()
    }
    selection.exit()
    setBusy(false)
    await refresh()
  }

  return (
    <div className="wf-apppage">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">自动化</h1>
          <div className="wf-apppage__sub">管理定时与监听任务；每次执行记录可在「运行记录」中查看</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void refresh()} disabled={busy}>
            刷新
          </button>
          {!selection.selecting && (
            <button className="wf-btn" onClick={selection.enter} disabled={rows.length === 0}>
              选择
            </button>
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
              <div className="wf-seg" role="tablist" aria-label="自动化类型">
                <button
                  type="button"
                  className={view === 'tasks' ? 'wf-seg__btn is-active' : 'wf-seg__btn'}
                  onClick={() => {
                    setView('tasks')
                    setPage(1)
                    selection.exit()
                    closePreview()
                  }}
                >
                  定时（{schedules.length}）
                </button>
                <button
                  type="button"
                  className={view === 'listeners' ? 'wf-seg__btn is-active' : 'wf-seg__btn'}
                  onClick={() => {
                    setView('listeners')
                    setPage(1)
                    selection.exit()
                    closePreview()
                  }}
                >
                  监听（{listeners.length}）
                </button>
              </div>
            </div>

            {selection.selecting && (
              <ListBatchBar
                totalOnPage={pagedRows.length}
                selectedCount={selection.selected.size}
                allOnPageSelected={pagedRows.length > 0 && pagedRows.every((row) => selection.selected.has(row.key))}
                onToggleAll={() => {
                  const ids = pagedRows.map((row) => row.key)
                  if (ids.length > 0 && ids.every((id) => selection.selected.has(id))) selection.remove(ids)
                  else selection.add(ids)
                }}
                onExit={selection.exit}
              >
                {view === 'tasks' ? (
                  <>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs"
                      disabled={busy || !schedules.some((s) => selection.selected.has(`task:${s.id}`) && !(s.running === true || runningId === s.id))}
                      onClick={() => void batchSchedule('run')}
                    >
                      批量创建实例
                    </button>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs wf-btn--danger"
                      disabled={busy || !schedules.some((s) => selection.selected.has(`task:${s.id}`) && s.status === 'active')}
                      onClick={() => void batchSchedule('clear')}
                    >
                      批量取消定时
                    </button>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs wf-btn--danger"
                      disabled={busy || !schedules.some((s) => selection.selected.has(`task:${s.id}`) && s.status === 'ended')}
                      onClick={() => void batchSchedule('delete')}
                    >
                      批量删除
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs"
                      disabled={busy || !listeners.some((l) => selection.selected.has(listenerKey(l)) && l.status !== 'running')}
                      onClick={() => void batchListener('start')}
                    >
                      批量启动
                    </button>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs"
                      disabled={busy || !listeners.some((l) => selection.selected.has(listenerKey(l)) && l.status === 'running')}
                      onClick={() => void batchListener('stop')}
                    >
                      批量停止
                    </button>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs"
                      disabled={busy || selection.selected.size === 0}
                      onClick={() => void batchListener('restart')}
                    >
                      批量重启
                    </button>
                    <button
                      type="button"
                      className="wf-btn wf-btn--xs wf-btn--danger"
                      disabled={busy || selection.selected.size === 0}
                      onClick={() => void batchListener('delete')}
                    >
                      批量删除
                    </button>
                  </>
                )}
              </ListBatchBar>
            )}

            {error !== '' && <div className="wf-apperror">{error}</div>}

            <div className="wf-instlist">
              {busy && schedules.length === 0 && listeners.length === 0 ? (
                <div className="wf-appempty">加载中…</div>
              ) : rows.length === 0 ? (
                <div className="wf-appempty">
                  {view === 'tasks' ? '还没有定时任务' : '还没有监听任务'}
                </div>
              ) : (
                pagedRows.map((row) => (
                  <div
                    key={row.key}
                    className={[
                      'wf-instrow',
                      selectedKey === row.key ? 'wf-instrow--selected' : '',
                      selection.selecting ? 'wf-row--selecting' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (selection.selecting) selection.toggle(row.key)
                      else selectRow(row.key)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (selection.selecting) selection.toggle(row.key)
                        else selectRow(row.key)
                      }
                    }}
                  >
                    <div className="wf-instrow__top">
                      {selection.selecting && (
                        <input
                          type="checkbox"
                          className="wf-row-checkbox"
                          checked={selection.selected.has(row.key)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => selection.toggle(row.key)}
                          aria-label={`选择 ${row.title}`}
                        />
                      )}
                      <span className="wf-instrow__title-group">
                        <span className="wf-instrow__title" title={row.title}>
                          {row.title}
                        </span>
                      </span>
                      <span className={`wf-status wf-status--${row.statusClass}`}>{row.statusText}</span>
                    </div>
                    <div className="wf-instrow__meta">
                      {row.meta.map((item, index) => (
                        <span key={index}>{item}</span>
                      ))}
                    </div>
                    <div className="wf-instrow__desc" title={row.desc}>
                      {row.desc}
                    </div>
                  </div>
                ))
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

      {sheetOpen && selectedRow !== null && (
        <div
          className="wf-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSheetOpen(false)
          }}
        >
          <div className="wf-sheet" role="dialog" aria-label="自动化详情">
            <div className="wf-sheet__handle" />
            <div className="wf-sheet__head">
              <button className="wf-btn wf-btn--icon wf-btn--ghost" onClick={() => setSheetOpen(false)} aria-label="关闭">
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
