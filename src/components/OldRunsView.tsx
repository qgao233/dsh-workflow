/**
 * Legacy run history page: read-only list/detail of stored `runs/` records
 * (including runs before the instance layer and instance auto-node runs).
 *
 * @module components/OldRunsView
 */
import { useCallback, useEffect, useState } from 'react'
import { formatTime } from './instanceUi.js'

interface RunMeta {
  runId: string
  workflowName: string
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

interface RunFileNode {
  id: string
  kind: string
  label?: string
  status: 'ok' | 'error' | 'skipped'
  ms: number
  output?: unknown
  error?: string
  logs?: string[]
}

interface RunFile {
  runId: string
  workflowName: string
  trigger: 'manual' | 'cron' | 'listen'
  startedAt: string
  durationMs: number
  status: 'ok' | 'error'
  failed: number
  nodes: RunFileNode[]
  output?: unknown
}

function valueText(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

export function OldRunsView() {
  const [runs, setRuns] = useState<RunMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<RunFile | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/dsh-workflow/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ limit: 100 }),
      })
      const data = (await res.json().catch(() => ({}))) as { runs?: RunMeta[]; error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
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

  const open = async (runId: string): Promise<void> => {
    setError('')
    try {
      const res = await fetch('/dsh-workflow/run-detail', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ runId }),
      })
      const data = (await res.json().catch(() => ({}))) as { run?: RunFile; error?: string }
      if (!res.ok || data.run === undefined) throw new Error(data.error ?? `HTTP ${res.status}`)
      setDetail(data.run)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  if (detail !== null) {
    return (
      <div className="wf-apppage">
        <div className="wf-apppage__head">
          <div>
            <h1 className="wf-apppage__title">运行记录</h1>
            <div className="wf-apppage__sub">{detail.workflowName} · {detail.runId}</div>
          </div>
          <button className="wf-btn" onClick={() => setDetail(null)}>
            ← 返回运行列表
          </button>
        </div>
        <div className="wf-run-detail__meta">
          {formatTime(detail.startedAt)} · {detail.trigger === 'cron' ? '定时' : detail.trigger === 'listen' ? '监听' : '手动'} ·{' '}
          {detail.status === 'ok' ? '成功' : '有失败节点'} · {(detail.durationMs / 1000).toFixed(1)}s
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
              {detail.nodes.map((node) => (
                <tr key={node.id}>
                  <td className="wf-run-table__label">{node.label ?? node.id}</td>
                  <td className="wf-run-table__kind">{node.kind}</td>
                  <td>{node.status === 'ok' ? '成功' : node.status === 'error' ? '失败' : '跳过'}</td>
                  <td className="wf-run-table__ms">{node.ms}ms</td>
                  <td className="wf-run-table__out">
                    {(node.error ?? valueText(node.output)) !== '' && (
                      <pre className="wf-run-table__pre">{node.error ?? valueText(node.output)}</pre>
                    )}
                    {(node.logs ?? []).length > 0 && (
                      <pre className="wf-run-table__pre wf-run-table__pre--log">{node.logs!.join('\n')}</pre>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="wf-run-detail__output">
            <div className="wf-run-detail__outputTitle">最终输出</div>
            <pre className="wf-run-detail__pre">{valueText(detail.output) || '（没有返回值）'}</pre>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="wf-apppage">
      <div className="wf-apppage__head">
        <div>
          <h1 className="wf-apppage__title">旧运行记录</h1>
          <div className="wf-apppage__sub">历史 runs/ 记录只读查看（兼容旧版本与自动节点执行日志）</div>
        </div>
        <button className="wf-btn" onClick={() => void load()} disabled={loading}>
          刷新
        </button>
      </div>
      {error !== '' && <div className="wf-apperror">{error}</div>}
      <div className="wf-runlist">
        {loading ? (
          <div className="wf-appempty">加载中…</div>
        ) : runs.length === 0 ? (
          <div className="wf-appempty">还没有运行记录</div>
        ) : (
          runs.map((run) => (
            <button key={run.runId} className="wf-runrow-card" onClick={() => void open(run.runId)}>
              <span className="wf-task__name">{run.workflowName}</span>
              <span className="wf-runRow__trigger">
                {run.trigger === 'cron' ? '定时' : run.trigger === 'listen' ? '监听' : '手动'}
              </span>
              <span className={`wf-task__status wf-task__status--${run.status === 'ok' ? 'ok' : 'error'}`}>
                {run.status === 'ok' ? '成功' : `${run.failed} 节点失败`}
              </span>
              <span className="wf-task__meta">
                {formatTime(run.startedAt)} · {run.nodeCount} 节点 · {(run.durationMs / 1000).toFixed(1)}s
                {run.instanceId !== undefined ? ` · 实例 ${run.instanceId.slice(-6)}` : ''}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
