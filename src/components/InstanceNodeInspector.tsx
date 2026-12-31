import { tr } from '../i18n/index.js'
/**
 * Read-only node inspector for the instance canvas.
 *
 * Mirrors the workflow canvas Inspector per node kind: shows the selected
 * node's configuration fields read-only, its instance run result (from the
 * linked RunFile / node state), and — only when the node kind actually is
 * `chat` or `review` — the extra review-gate data sections for that kind.
 *
 * @module components/InstanceNodeInspector
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { InstanceEvent, NodeInstanceState } from '../instance.js'
import type { WorkflowNode } from '../model.js'

const KIND_LABELS: Record<string, string> = {
  get trigger() { return tr('触发器') },
  get schedule() { return tr('定时') },
  get listen() { return tr('监听') },
  get agent() { return tr('子智能体') },
  if: 'If',
  switch: 'Switch',
  loop: 'Loop',
  while: 'While',
  get code() { return tr('脚本') },
  get output() { return tr('输出') },
  get note() { return tr('备注') },
  chat: 'Chat',
  review: 'Review',
}

interface RunFileNode {
  id: string
  kind: string
  status: string
  ms: number
  output?: unknown
  error?: string
  logs?: string[]
  attempts?: Array<{ attempt: number; status: string; ms: number; error?: string }>
}

interface RunFileShape {
  runId: string
  nodes: RunFileNode[]
}

function textOf(value: unknown): string {
  if (value === undefined || value === null) return tr("（未设置）")
  if (typeof value === 'string') return value === '' ? tr("（未设置）") : value
  if (typeof value === 'boolean') return value ? tr("是") : tr("否")
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function outputText(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function ReadonlyField({ label, value, mono = false }: { label: string; value: unknown; mono?: boolean }) {
  const text = textOf(value)
  return (
    <label className="wf-field">
      <span>{label}</span>
      {mono ? (
        <pre className="wf-json">{text}</pre>
      ) : (
        <div className="wf-readout">{text}</div>
      )}
    </label>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="wf-workbench__section">
      <h4>{title}</h4>
      {children}
    </div>
  )
}

/** Only review-gate kinds carry these fields; ordinary nodes never show them. */
function ChatSections({ state }: { state: NodeInstanceState | undefined }) {
  return (
    <>
      <Section title={tr("会话")}>
        {state?.conversations !== undefined && state.conversations.length > 0 ? (
          <ul className="wf-workbench__list">
            {state.conversations.map((conv) => (
              <li key={conv.sessionId}>
                {conv.title} · {conv.presetId} · {conv.sessionId}
              </li>
            ))}
          </ul>
        ) : (
          <div className="wf-muted">{tr("尚无绑定会话")}</div>
        )}
      </Section>
      <Section title={tr("蓝图")}>
        {state?.blueprint !== undefined ? (
          <pre className="wf-json">{JSON.stringify(state.blueprint, null, 2)}</pre>
        ) : (
          <div className="wf-muted">{tr("尚无蓝图数据")}</div>
        )}
      </Section>
      {state?.feedback !== undefined && (
        <Section title={tr("反馈")}>
          <div className="wf-readout">{state.feedback}</div>
        </Section>
      )}
    </>
  )
}

function ReviewSections({ state }: { state: NodeInstanceState | undefined }) {
  return (
    <>
      <Section title={tr("预审结果")}>
        {state?.preReview !== undefined ? (
          <pre className="wf-json">{JSON.stringify(state.preReview, null, 2)}</pre>
        ) : (
          <div className="wf-muted">{tr("尚无预审结果")}</div>
        )}
      </Section>
      <Section title={tr("人确认")}>
        {state?.confirmation !== undefined ? (
          <pre className="wf-json">{JSON.stringify(state.confirmation, null, 2)}</pre>
        ) : (
          <div className="wf-muted">{tr("尚无人确认记录")}</div>
        )}
      </Section>
      <Section title={tr("资源要求")}>
        {state?.resourceValues !== undefined || state?.resourceMissing !== undefined ? (
          <pre className="wf-json">
            {JSON.stringify({ values: state?.resourceValues, missing: state?.resourceMissing }, null, 2)}
          </pre>
        ) : (
          <div className="wf-muted">{tr("无资源要求数据")}</div>
        )}
      </Section>
      <Section title={tr("评审轮次")}>
        {state?.rounds !== undefined && state.rounds.length > 0 ? (
          <pre className="wf-json">{JSON.stringify(state.rounds, null, 2)}</pre>
        ) : (
          <div className="wf-muted">{tr("尚无评审轮次")}</div>
        )}
      </Section>
    </>
  )
}

export interface InstanceNodeInspectorProps {
  node: WorkflowNode
  state: NodeInstanceState | undefined
  events: InstanceEvent[]
}

export function InstanceNodeInspector({ node, state, events }: InstanceNodeInspectorProps) {
  const d = node.data
  const kind = String(d.kind ?? '')
  const [runNode, setRunNode] = useState<RunFileNode | null>(null)
  const [runLoading, setRunLoading] = useState(false)
  const [runError, setRunError] = useState('')

  useEffect(() => {
    const runId = state?.lastRunId
    if (runId === undefined || runId === '') {
      setRunNode(null)
      setRunLoading(false)
      setRunError('')
      return
    }
    let cancelled = false
    setRunLoading(true)
    setRunError('')
    void (async () => {
      try {
        const res = await fetch('/dsh-workflow/run-detail', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId }),
        })
        const data = (await res.json().catch(() => ({}))) as { run?: RunFileShape; error?: string }
        if (cancelled) return
        if (!res.ok || data.run === undefined) {
          setRunNode(null)
          setRunError(data.error ?? `HTTP ${res.status}`)
          return
        }
        setRunNode(data.run.nodes.find((entry) => entry.id === node.id) ?? null)
      } catch (err) {
        if (!cancelled) {
          setRunNode(null)
          setRunError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        if (!cancelled) setRunLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [node.id, state?.lastRunId])

  const raw = d as unknown as Record<string, unknown>
  const nodeEvents = events.filter((event) => event.nodeId === node.id)
  const errorText = runNode?.error ?? state?.error ?? runError
  const logs = runNode?.logs ?? []

  return (
    <aside className="wf-inspector">
      <header className="wf-inspector__head">
        <strong>{KIND_LABELS[kind] ?? kind}</strong>
        <span className={`wf-nodestatus wf-nodestatus--${state?.status ?? 'pending'}`}>
          {state?.status ?? 'pending'}
        </span>
      </header>

      <ReadonlyField label="Label" value={d.label} />

      {kind === 'note' && <ReadonlyField label={tr("备注")} value={d.text} />}

      {kind === 'trigger' && <ReadonlyField label="Trigger text" value={d.text} />}

      {kind === 'schedule' && (
        <>
          <ReadonlyField label={tr("任务文字（可选）")} value={d.text} />
          <ReadonlyField label={tr("定时 Cron（秒 分 时 日 月 周，支持 5/6 段）")} value={d.cron} />
          <ReadonlyField label={tr("时区")} value={d.timezone} />
        </>
      )}

      {kind === 'agent' && (
        <>
          <ReadonlyField label={tr("模型")} value={d.model === undefined || d.model === '' ? tr("官方默认（继承）") : d.model} />
          <ReadonlyField label="system prompt" value={d.prompt} mono />
          <ReadonlyField label={tr("运行超时（秒，留空=不限制）")} value={d.timeout} />
          <ReadonlyField
            label={tr("失败时行为")}
            value={d.onError === 'continue' ? tr("继续用空值") : tr("停止分支")}
          />
        </>
      )}

      {kind === 'if' && <ReadonlyField label="Condition" value={d.condition} />}

      {kind === 'switch' && (
        <>
          <ReadonlyField label={tr("判断表达式（值）")} value={d.condition} />
          <ReadonlyField label={tr("Case（逗号分隔，对应右侧输出口）")} value={d.cases} />
        </>
      )}

      {kind === 'output' && <ReadonlyField label="Template" value={d.template} />}

      {kind === 'loop' && (
        <>
          <ReadonlyField
            label={tr("循环方式")}
            value={(d.mode ?? 'items') === 'count' ? tr("固定次数 (count)") : tr("遍历数组 (items)")}
          />
          {(d.mode ?? 'items') === 'count' ? (
            <ReadonlyField label={tr("次数")} value={d.count} />
          ) : (
            <ReadonlyField label={tr("数组表达式（用 result 表示上游结果）")} value={d.itemsExpr} />
          )}
          <ReadonlyField label={tr("次数上限 maxIters")} value={d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters} />
          <ReadonlyField label={tr("收集每轮结果成数组")} value={d.collect ?? false} />
        </>
      )}

      {kind === 'while' && (
        <>
          <ReadonlyField label={tr("继续条件（用 result 表示当前值）")} value={d.condition} />
          <ReadonlyField label={tr("次数上限 maxIters")} value={d.maxIters === undefined || d.maxIters === '' ? '100' : d.maxIters} />
          <ReadonlyField label={tr("收集每轮结果成数组")} value={d.collect ?? false} />
        </>
      )}

      {kind === 'listen' && (
        <>
          <ReadonlyField label={tr("最小触发间隔（毫秒）")} value={d.minIntervalMs} />
          <ReadonlyField label={tr("语言类型")} value="ESM JS" />
          <ReadonlyField label={tr("监听脚本")} value={d.code} mono />
          {d.maxConcurrent !== undefined && d.maxConcurrent !== '' && (
            <ReadonlyField label={tr("实例并发上限")} value={d.maxConcurrent} />
          )}
        </>
      )}

      {kind === 'code' && (
        <>
          <ReadonlyField label={tr("语言类型")} value="ESM JS" />
          <ReadonlyField label={tr("代码")} value={d.code} mono />
          <ReadonlyField label={tr("运行超时（秒，留空=最长 10 分钟）")} value={d.timeout} />
          <ReadonlyField
            label={tr("失败时行为")}
            value={d.onError === 'continue' ? tr("继续用空值") : tr("停止分支")}
          />
        </>
      )}

      {kind === 'chat' && (
        <>
          {'systemPrompt' in raw && <ReadonlyField label="system prompt" value={raw.systemPrompt} mono />}
          {'presetId' in raw && <ReadonlyField label={tr("预设")} value={raw.presetId} />}
          <ChatSections state={state} />
        </>
      )}

      {kind === 'review' && (
        <>
          {'prompt' in raw && <ReadonlyField label={tr("评审提示词")} value={raw.prompt} mono />}
          {'maxRounds' in raw && <ReadonlyField label={tr("最大返工轮数")} value={raw.maxRounds} />}
          {'revertTargetNodeId' in raw && (
            <ReadonlyField label={tr("打回目标节点")} value={raw.revertTargetNodeId} />
          )}
          <ReviewSections state={state} />
        </>
      )}

      {kind !== 'note' && kind !== 'chat' && kind !== 'review' && (
        <>
          <ReadonlyField label={tr("失败重试次数（0~5）")} value={d.retries === undefined || d.retries === '' ? '0' : d.retries} />
          <ReadonlyField
            label={tr("重试间隔（毫秒，0~10000）")}
            value={d.retryDelayMs === undefined || d.retryDelayMs === '' ? '0' : d.retryDelayMs}
          />
        </>
      )}

      {state !== undefined && (
        <Section title={tr("运行结果")}>
          {state.lastRunId !== undefined && state.lastRunId !== '' && (
            <ReadonlyField label={tr("关联执行记录")} value={state.lastRunId} />
          )}
          {runLoading && <div className="wf-muted">{tr("加载运行结果…")}</div>}
          {runNode !== null && (
            <>
              {runNode.status !== 'ok' && (
                <ReadonlyField label={tr("节点状态")} value={runNode.status === 'error' ? tr("失败") : tr("跳过")} />
              )}
              {runNode.output !== undefined && (
                <ReadonlyField label={tr("输出 Output")} value={outputText(runNode.output)} mono />
              )}
              {logs.length > 0 && <ReadonlyField label={tr("日志 Logs")} value={logs.join('\n')} mono />}
              {runNode.attempts !== undefined && runNode.attempts.length > 0 && (
                <ReadonlyField
                  label={tr("重试历史")}
                  value={runNode.attempts
                    .map(
                      (attempt) =>
                        tr('第 {attempt} 次 · {status} · {ms}ms{error}', {
                          attempt: attempt.attempt,
                          status: attempt.status === 'ok' ? tr('成功') : tr('失败'),
                          ms: attempt.ms,
                          error: attempt.error !== undefined && attempt.error !== '' ? ` · ${attempt.error}` : '',
                        }),
                    )
                    .join('\n')}
                  mono
                />
              )}
            </>
          )}
          {errorText !== '' && <ReadonlyField label={tr("错误 Error")} value={errorText} mono />}
          {!runLoading &&
            state.lastRunId === undefined &&
            state.error === undefined &&
            state.status !== 'pending' && <div className="wf-muted">{tr("无关联运行结果")}</div>}
        </Section>
      )}

      {nodeEvents.length > 0 && (
        <Section title={tr("节点事件")}>
          <ol className="wf-timeline">
            {nodeEvents
              .slice()
              .reverse()
              .map((event) => (
                <li key={event.seq} className="wf-timeline__row">
                  <span className="wf-timeline__time">{event.at}</span>
                  <span className="wf-timeline__type">{event.type}</span>
                </li>
              ))}
          </ol>
        </Section>
      )}

      <ReadonlyField label="Notes" value={d.notes} />
    </aside>
  )
}
