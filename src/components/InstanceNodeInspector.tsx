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

/** Review-gate workbench sections, shown only for chat / review nodes. */
function ChatSections({ state, nodeId, onAction, busyAction }: { state: NodeInstanceState | undefined; nodeId: string; onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>; busyAction?: string }) {
  const call = (action: string, payload: Record<string, unknown> = {}): void => {
    void onAction?.(action, { ...payload, nodeId })
  }
  const blueprint = state?.blueprint as
    | { revision?: number; status?: string; source?: string; templateId?: string; ends?: Array<{ id?: string; role?: string; framework?: string }>; activatedAt?: string; confirmedAt?: string; messageRef?: string; changeNote?: string }
    | undefined
  const canSubmit = state?.status === 'working' || state?.status === 'changes_requested'
  return (
    <>
      <Section title={tr("会话")}>
        {state?.conversations !== undefined && state.conversations.length > 0 ? (
          <ul className="wf-workbench__list">
            {state.conversations.map((conv) => (
              <li key={conv.sessionId}>
                <div>
                  {conv.title} · {conv.presetId} · {conv.sessionId}
                  {state.activeConversationId === conv.sessionId ? ' · ' + tr("当前") : ''}
                </div>
                <div className="wf-btnrow">
                  <button className="wf-btn wf-btn--xs" disabled={busyAction !== ''} onClick={() => call('select-conversation', { sessionId: conv.sessionId })}>
                    {tr("设为当前")}</button>
                  <button
                    className="wf-btn wf-btn--xs"
                    disabled={busyAction !== ''}
                    onClick={() => call('update-conversation', { sessionId: conv.sessionId, includeInSummary: conv.includeInSummary === false })}
                  >
                    {conv.includeInSummary === false ? tr("参与汇总") : tr("仅记录")}</button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="wf-muted">{tr("尚无绑定会话")}</div>
        )}
        <button className="wf-btn wf-btn--xs" disabled={busyAction === 'add-conversation'} onClick={() => call('add-conversation', {})}>
          {tr("新建会话")}</button>
        <button
          className="wf-btn wf-btn--xs"
          disabled={!canSubmit || busyAction === 'submit-review'}
          onClick={() => call('submit-review', {})}
        >
          {tr("提交评审")}</button>
      </Section>
      <Section title={tr("蓝图")}>
        {blueprint !== undefined && blueprint !== null ? (
          <div className="wf-readout">
            <div>revision {String(blueprint.revision ?? '—')} · {String(blueprint.status ?? '')}{blueprint.templateId !== undefined ? ` · ${blueprint.templateId}` : ''}{blueprint.source !== undefined ? ` · ${blueprint.source}` : ''}</div>
            {Array.isArray(blueprint.ends) && (
              <ul className="wf-workbench__list">
                {blueprint.ends.map((end, index) => (
                  <li key={`${end.id ?? index}`}>{end.role} · {end.framework}</li>
                ))}
              </ul>
            )}
            {blueprint.changeNote !== undefined && blueprint.changeNote !== '' && <div className="wf-muted">{blueprint.changeNote}</div>}
            {blueprint.status === 'pending_confirmation' && (
              <div className="wf-btnrow">
                <button className="wf-btn wf-btn--xs" disabled={busyAction === 'confirm-blueprint'} onClick={() => call('confirm-blueprint', { decision: 'confirm' })}>
                  {tr("确认蓝图")}</button>
                <button className="wf-btn wf-btn--xs" disabled={busyAction === 'confirm-blueprint'} onClick={() => call('confirm-blueprint', { decision: 'request-changes' })}>
                  {tr("要求修改")}</button>
              </div>
            )}
          </div>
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

function ReviewSections({ state, nodeId, onAction, busyAction }: { state: NodeInstanceState | undefined; nodeId: string; onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>; busyAction?: string }) {
  const [comment, setComment] = useState('')
  const call = (action: string, payload: Record<string, unknown> = {}): void => {
    void onAction?.(action, { ...payload, nodeId })
  }
  const pre = state?.preReview as
    | { verdict?: string; summary?: string; issues?: Array<{ severity?: string; category?: string; detail?: string; suggestion?: string }>; missingResources?: string[]; error?: string }
    | undefined
  const confirmation = state?.confirmation as { verdict?: string; confirmedAt?: string; comment?: string } | undefined
  const rounds = (state?.rounds ?? []) as Array<{ round?: number; verdict?: string; targetNodeId?: string; timestamp?: string }>
  const canConfirm = state?.status === 'in_review' && pre !== undefined && pre.error === undefined
  return (
    <>
      <Section title={tr("预审结果")}>
        {pre !== undefined ? (
          <div className="wf-readout">
            {pre.error !== undefined ? (
              <div>预审失败：{pre.error}</div>
            ) : (
              <>
                <div>{String(pre.verdict ?? '')} · {String(pre.summary ?? '')}</div>
                {Array.isArray(pre.issues) && pre.issues.length > 0 && (
                  <ul className="wf-workbench__list">
                    {pre.issues.map((issue, index) => (
                      <li key={index}>[{issue.severity}] {issue.category}: {issue.detail}{issue.suggestion !== undefined ? `（${issue.suggestion}）` : ''}</li>
                    ))}
                  </ul>
                )}
                {Array.isArray(pre.missingResources) && pre.missingResources.length > 0 && (
                  <div>{tr("缺失资源")}：{pre.missingResources.join(', ')}</div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="wf-muted">{tr("尚无预审结果")}</div>
        )}
        <button className="wf-btn wf-btn--xs" disabled={busyAction === 'run-pre-review'} onClick={() => call('run-pre-review', {})}>
          {tr("重新预审")}</button>
      </Section>
      <Section title={tr("人确认")}>
        {confirmation !== undefined && confirmation !== null && (
          <div className="wf-readout">
            {String(confirmation.verdict ?? '')} · {String(confirmation.confirmedAt ?? '')}{confirmation.comment !== undefined ? ` · ${confirmation.comment}` : ''}
          </div>
        )}
        <input
          className="wf-input"
          value={comment}
          placeholder={tr("确认意见（可选）")}
          onChange={(e) => setComment(e.target.value)}
        />
        <div className="wf-btnrow">
          <button
            className="wf-btn wf-btn--xs"
            disabled={!canConfirm || busyAction === 'confirm-review'}
            onClick={() => {
              call('confirm-review', { verdict: 'pass', comment: comment.trim() })
              setComment('')
            }}
          >
            {tr("通过")}</button>
          <button
            className="wf-btn wf-btn--xs"
            disabled={!canConfirm || busyAction === 'confirm-review'}
            onClick={() => {
              call('confirm-review', { verdict: 'revise', comment: comment.trim() })
              setComment('')
            }}
          >
            {tr("打回")}</button>
        </div>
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
        {rounds.length > 0 ? (
          <ol className="wf-timeline">
            {rounds.map((round, index) => (
              <li key={index} className="wf-timeline__row">
                <span className="wf-timeline__type">#{String(round.round ?? index + 1)} {String(round.verdict ?? '')}</span>
                <span className="wf-timeline__time">{String(round.targetNodeId ?? '')} {String(round.timestamp ?? '')}</span>
              </li>
            ))}
          </ol>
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
  busyAction?: string
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>
}

export function InstanceNodeInspector({ node, state, events, busyAction, onAction }: InstanceNodeInspectorProps) {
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
          <ChatSections state={state} nodeId={node.id} onAction={onAction} busyAction={busyAction} />
        </>
      )}

      {kind === 'review' && (
        <>
          {'prompt' in raw && <ReadonlyField label={tr("评审提示词")} value={raw.prompt} mono />}
          {'maxRounds' in raw && <ReadonlyField label={tr("最大返工轮数")} value={raw.maxRounds} />}
          {'revertTargetNodeId' in raw && (
            <ReadonlyField label={tr("打回目标节点")} value={raw.revertTargetNodeId} />
          )}
          <ReviewSections state={state} nodeId={node.id} onAction={onAction} busyAction={busyAction} />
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
