/**
 * Instance list page: searchable / filterable list of workflow instances.
 * Each row opens the read-only instance detail page; active instances can be
 * cancelled; the primary action launches a new instance from a workflow.
 *
 * @module components/InstanceListView
 */
import { useCallback, useEffect, useState } from 'react'
import type { InstanceSummary } from '../instance.js'
import { useAppStore } from '../store/app.js'
import { LaunchInstanceDialog } from './LaunchInstanceDialog.js'
import { INSTANCE_STATUS_LABEL, INSTANCE_TRIGGER_LABEL, formatTime, instanceHttpError } from './instanceUi.js'

const PAGE_SIZE = 50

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
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [trigger, setTrigger] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [busyId, setBusyId] = useState('')
  const [rowBusyAction, setRowBusyAction] = useState<'' | 'run' | 'cancel' | 'delete'>('')
  const [showLaunch, setShowLaunch] = useState(false)

  const load = useCallback(
    async (cursor?: string): Promise<void> => {
      if (cursor === undefined) {
        setLoading(true)
        setError('')
      } else {
        setLoadingMore(true)
      }
      try {
        const res = await fetch('/dsh-workflow/instances/list', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            limit: PAGE_SIZE,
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
        setRows((prev) => (cursor === undefined ? list : [...prev, ...list]))
        setNextCursor(data.nextCursor)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [search, status, trigger, fromDate, toDate],
  )

  useEffect(() => {
    void load()
  }, [load])

  const runRowAction = async (id: string, action: 'run' | 'cancel' | 'delete'): Promise<void> => {
    const row = rows.find((item) => item.id === id)
    if (action !== 'run') {
      const confirmText =
        action === 'delete'
          ? `确定删除实例「${row?.name ?? id}」吗？删除后不可恢复（不影响流程定义）。`
          : '确定取消这个实例吗？'
      if (!window.confirm(confirmText)) return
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
          ...(action === 'cancel' ? { payload: { reason: '用户从列表取消' } } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(instanceHttpError(res.status, data.error))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId('')
      setRowBusyAction('')
    }
  }

  return (
    <div className="wf-apppage">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">实例</h1>
          <div className="wf-apppage__sub">同一流程定义可创建多条实例；创建后需在实例画布中手动点击「运行」才开始执行</div>
        </div>
        <div className="wf-apppage__actions">
          <button className="wf-btn" onClick={() => void load()} disabled={loading} title="刷新">
            刷新
          </button>
          <button className="wf-btn wf-btn--primary" onClick={() => setShowLaunch(true)}>
            <CreateInstanceIcon />
            创建实例
          </button>
        </div>
      </div>

      <div className="wf-instfilters">
        <input
          className="wf-input"
          placeholder="搜索实例名称 / 流程定义 / 当前节点"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="wf-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="状态过滤">
          <option value="">全部状态</option>
          <option value="idle">未运行</option>
          <option value="running">运行中</option>
          <option value="waiting">等待中</option>
          <option value="succeeded">运行成功</option>
          <option value="failed">失败</option>
          <option value="cancelled">已取消</option>
        </select>
        <select className="wf-select" value={trigger} onChange={(e) => setTrigger(e.target.value)} aria-label="触发来源过滤">
          <option value="">全部来源</option>
          <option value="manual">手动</option>
          <option value="schedule">定时</option>
          <option value="listen">监听</option>
          <option value="webhook">Webhook</option>
        </select>
        <input
          type="date"
          className="wf-input wf-input--date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="开始日期"
        />
        <span className="wf-muted">至</span>
        <input
          type="date"
          className="wf-input wf-input--date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="结束日期"
        />
      </div>

      {error !== '' && <div className="wf-apperror">{error}</div>}

      <div className="wf-instlist">
        {loading ? (
          <div className="wf-appempty">加载中…</div>
        ) : rows.length === 0 ? (
          <div className="wf-appempty">
            <div>还没有实例</div>
            <div className="wf-appempty__hint">点击「创建实例」或在工作流设计器中创建第一条实例</div>
            <button className="wf-btn wf-btn--primary" onClick={() => setShowLaunch(true)}>
              <CreateInstanceIcon />
              创建实例
            </button>
          </div>
        ) : (
          <>
            <div className="wf-instlist__head">
              <span>实例名称</span>
              <span>流程定义</span>
              <span>状态</span>
              <span>来源</span>
              <span>当前节点</span>
              <span>创建时间</span>
              <span>操作</span>
            </div>
            {rows.map((row) => (
              <div key={row.id} className="wf-instrow" onClick={() => openInstance(row.id)} role="button" tabIndex={0}>
                <span className="wf-instrow__title" title={`${row.name} · ${row.id}`}>
                  {row.name}
                </span>
                <span className="wf-instrow__cell">{row.workflowName}</span>
                <span className={`wf-status wf-status--${row.status}`}>{INSTANCE_STATUS_LABEL[row.status]}</span>
                <span className="wf-instrow__cell">
                  {INSTANCE_TRIGGER_LABEL[row.trigger]}
                  {row.sourceRef?.scheduleId ? ` · ${row.sourceRef.scheduleId}` : ''}
                  {row.sourceRef?.listenerNodeId ? ` · ${row.sourceRef.listenerNodeId}` : ''}
                </span>
                <span className="wf-instrow__cell">
                  {row.currentNodeLabels.length > 0 ? row.currentNodeLabels.join('、') : '—'}
                </span>
                <span className="wf-instrow__cell">{formatTime(row.createdAt)}</span>
                <span className="wf-instrow__actions">
                  <button
                    className="wf-btn wf-btn--primary wf-btn--xs"
                    disabled={busyId === row.id || row.status === 'running' || row.status === 'waiting'}
                    title={
                      row.status === 'running'
                        ? '实例正在运行'
                        : row.status === 'waiting'
                          ? '实例正在等待人工处理，暂不能直接运行'
                          : row.status === 'idle'
                            ? '开始运行该实例'
                            : '重新运行该实例（保留已输入的数据）'
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      void runRowAction(row.id, 'run')
                    }}
                  >
                    {busyId === row.id && rowBusyAction === 'run' ? '运行中…' : '运行'}
                  </button>
                  {row.status === 'running' || row.status === 'waiting' ? (
                    <button
                      className="wf-btn wf-btn--danger wf-btn--xs"
                      disabled={busyId === row.id || row.status === 'running'}
                      title={row.status === 'running' ? '实例正在运行，暂不可取消' : '取消等待人工处理的实例'}
                      onClick={(e) => {
                        e.stopPropagation()
                        void runRowAction(row.id, 'cancel')
                      }}
                    >
                      {busyId === row.id && rowBusyAction === 'cancel' ? '取消中…' : '取消'}
                    </button>
                  ) : (
                    <button
                      className="wf-btn wf-btn--danger wf-btn--xs"
                      disabled={busyId === row.id}
                      title="永久删除该实例（不影响流程定义）"
                      onClick={(e) => {
                        e.stopPropagation()
                        void runRowAction(row.id, 'delete')
                      }}
                    >
                      {busyId === row.id && rowBusyAction === 'delete' ? '删除中…' : '删除'}
                    </button>
                  )}
                </span>
              </div>
            ))}
            {nextCursor !== undefined && (
              <div className="wf-loadmore">
                <button className="wf-btn" onClick={() => void load(nextCursor)} disabled={loadingMore}>
                  {loadingMore ? '加载中…' : '加载更多'}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {showLaunch && <LaunchInstanceDialog onClose={() => setShowLaunch(false)} />}
    </div>
  )
}
