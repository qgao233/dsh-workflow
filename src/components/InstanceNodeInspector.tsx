import { tr } from '../i18n/index.js'
/**
 * Node inspector for the instance canvas.
 *
 * Mirrors the workflow canvas Inspector per node kind, shows the instance run
 * result, and — for `chat` / `review` nodes — the review-gate workbench:
 * conversations (new / existing / summary selection), blueprint confirm &
 * history, structured resource requirements, pre-review, human confirmation,
 * full review rounds and the effective preset snapshot.
 *
 * @module components/InstanceNodeInspector
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { InstanceEvent, NodeInstanceState, WorkflowInstance } from '../instance.js'
import type { WorkflowNode } from '../model.js'
import {
  maskResourceValue,
  reviewRequiredResources,
  upstreamChatCandidates,
  type BlueprintResourceDef,
  type ProjectBlueprint,
} from '../reviewCatalog.js'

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

interface SessionRow {
  sessionId: string
  title: string
  presetId: string | null
}

interface ReviewRoundRecord {
  round?: number
  reviewNodeId?: string
  targetNodeId?: string
  inputArtifact?: unknown
  blueprintRevision?: number | null
  blueprintSnapshot?: unknown
  preReview?: {
    verdict?: string
    summary?: string
    issues?: Array<{ severity?: string; category?: string; detail?: string; suggestion?: string }>
    missingResources?: string[]
    error?: string
  }
  confirmation?: { confirmedBy?: string; confirmedAt?: string; verdict?: string; comment?: string; issues?: string[] }
  feedback?: string
  sessions?: string[]
  timestamp?: string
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

/** Latest frozen blueprint of a chat node, falling back to history during a pending revision. */
function frozenBlueprintOfClient(instance: WorkflowInstance | undefined, chatNodeId: string | undefined): ProjectBlueprint | undefined {
  if (instance === undefined || chatNodeId === undefined) return undefined
  const state = instance.nodeStates[chatNodeId]
  const current = state?.blueprint as ProjectBlueprint | undefined
  if (current !== undefined && current !== null && current.status === 'frozen') return current
  const history = (state?.blueprintHistory ?? []) as ProjectBlueprint[]
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const item = history[index]
    if (item !== undefined && item.status === 'frozen') return item
  }
  return undefined
}

interface SessionActionResult {
  ok: boolean
  code?: string
  error?: string
}

function ConversationsSection({
  instance,
  state,
  nodeId,
  onAction,
  onSessionAction,
  busyAction,
  children,
}: {
  instance?: WorkflowInstance
  state: NodeInstanceState | undefined
  nodeId: string
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>
  onSessionAction?: (action: string, payload?: Record<string, unknown>) => Promise<SessionActionResult>
  busyAction?: string
  children?: ReactNode
}) {
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [attachId, setAttachId] = useState('')
  const [attachError, setAttachError] = useState('')
  const [mismatch, setMismatch] = useState<string | null>(null)
  const [loadingSessions, setLoadingSessions] = useState(false)
  const conversations = state?.conversations ?? []

  const call = (action: string, payload: Record<string, unknown> = {}): void => {
    void onAction?.(action, { ...payload, nodeId })
  }

  const loadSessions = async (): Promise<void> => {
    if (instance === undefined) return
    setLoadingSessions(true)
    try {
      const res = await fetch('/dsh-workflow/instances/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ instanceId: instance.id, action: 'list-sessions', nodeId, payload: {} }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        sessions?: SessionRow[]
        error?: string
      }
      if (!res.ok || data.ok !== true) throw new Error(data.error ?? `HTTP ${res.status}`)
      setSessions(Array.isArray(data.sessions) ? data.sessions : [])
      setAttachError('')
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingSessions(false)
    }
  }

  useEffect(() => {
    void loadSessions()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance?.id, nodeId, instance?.revision, conversations.length])

  const attach = async (allowBaseOnly: boolean): Promise<void> => {
    if (attachId === '') return
    setAttachError('')
    setMismatch(null)
    const result = onSessionAction !== undefined
      ? await onSessionAction('attach-conversation', {
          nodeId,
          sessionId: attachId,
          ...(allowBaseOnly ? { allowBaseOnly: true } : {}),
        })
      : (await onAction?.('attach-conversation', {
          nodeId,
          sessionId: attachId,
          ...(allowBaseOnly ? { allowBaseOnly: true } : {}),
        }))
        ? { ok: true }
        : { ok: false, error: tr("绑定失败") }
    if (!result.ok) {
      if (result.code === 'preset-mismatch') setMismatch(result.error ?? tr("当前会话预设与节点宿主组成覆盖不一致"))
      else setAttachError(result.error ?? tr("绑定失败"))
      return
    }
    setAttachId('')
  }

  const available = sessions.filter(
    (session) => !conversations.some((conv) => conv.sessionId === session.sessionId),
  )
  const boundId = state?.activeConversationId ?? undefined

  return (
    <Section title={tr("会话")}>
      {conversations.length > 0 ? (
        <ul className="wf-workbench__list">
          {conversations.map((conv) => (
            <li key={conv.sessionId}>
              <div>
                {conv.title} · {conv.presetId} · {conv.sessionId}
                {boundId === conv.sessionId ? ' · ' + tr("当前") : ''}
                {conv.source === 'existing' ? ' · ' + tr("已有会话") : ''}
                {conv.presetApplied === 'base-only' && (
                  <span className="wf-badge wf-badge--warn">{tr("未应用节点宿主组成覆盖")}</span>
                )}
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
                <button
                  className="wf-btn wf-btn--xs wf-btn--danger"
                  disabled={busyAction !== ''}
                  onClick={() => call('remove-conversation', { sessionId: conv.sessionId })}
                >
                  {tr("移除")}</button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="wf-muted">{tr("尚无绑定会话")}</div>
      )}
      <div className="wf-btnrow">
        <button className="wf-btn wf-btn--xs" disabled={busyAction === 'add-conversation'} onClick={() => call('add-conversation', {})}>
          {tr("新建会话")}</button>
        <button className="wf-btn wf-btn--xs" disabled={loadingSessions} onClick={() => void loadSessions()}>
          {translateRefresh(loadingSessions)}</button>
      </div>
      <div className="wf-btnrow wf-attach-row">
        <select
          className="wf-select"
          value={attachId}
          aria-label={tr("选择已有会话")}
          onChange={(e) => {
            setAttachId(e.target.value)
            setMismatch(null)
            setAttachError('')
          }}
        >
          <option value="">{tr("选择已有会话…")}</option>
          {available.map((session) => (
            <option key={session.sessionId} value={session.sessionId}>
              {session.title} · {session.presetId ?? tr("未记录预设")} · {session.sessionId}
            </option>
          ))}
        </select>
        <button
          className="wf-btn wf-btn--xs"
          disabled={attachId === '' || busyAction === 'attach-conversation'}
          onClick={() => void attach(false)}
        >
          {tr("绑定已有会话")}</button>
      </div>
      {attachError !== '' && <div className="wf-apperror">{attachError}</div>}
      {mismatch !== null && (
        <div className="wf-mismatch">
          <div className="wf-muted">{mismatch}</div>
          <div className="wf-btnrow">
            <button
              className="wf-btn wf-btn--xs wf-btn--primary"
              onClick={() => {
                call('add-conversation', {})
                setMismatch(null)
              }}
            >
              {tr("新建会话并应用当前覆盖")}</button>
            <button className="wf-btn wf-btn--xs" onClick={() => void attach(true)}>
              {tr("继续使用该会话（不应用提示词/skills/tools 覆盖）")}</button>
            <button className="wf-btn wf-btn--xs" onClick={() => setMismatch(null)}>
              {tr("取消")}</button>
          </div>
        </div>
      )}
      {children}
    </Section>
  )
}

function translateRefresh(loading: boolean): string {
  return loading ? tr("加载中…") : tr("刷新已有会话")
}

/** Chat-node sections: conversations, blueprint confirm/history, feedback. */
function ChatSections({
  instance,
  node,
  state,
  onAction,
  onSessionAction,
  busyAction,
}: {
  instance?: WorkflowInstance
  node: WorkflowNode
  state: NodeInstanceState | undefined
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>
  onSessionAction?: (action: string, payload?: Record<string, unknown>) => Promise<SessionActionResult>
  busyAction?: string
}) {
  const nodeId = node.id
  const call = (action: string, payload: Record<string, unknown> = {}): void => {
    void onAction?.(action, { ...payload, nodeId })
  }
  const blueprint = state?.blueprint as
    | {
        revision?: number
        status?: string
        source?: string
        templateId?: string
        ends?: Array<{ id?: string; role?: string; framework?: string }>
        resources?: Array<{ key?: string; label?: string; required?: boolean }>
        activatedAt?: string
        confirmedAt?: string
        messageRef?: string
        changeNote?: string
      }
    | undefined
  const history = (state?.blueprintHistory ?? []) as Array<{
    revision?: number
    status?: string
    templateId?: string
    source?: string
    confirmedAt?: string
    messageRef?: string
  }>
  const canSubmit = state?.status === 'working' || state?.status === 'changes_requested'
  return (
    <>
      <ConversationsSection
        instance={instance}
        state={state}
        nodeId={nodeId}
        onAction={onAction}
        onSessionAction={onSessionAction}
        busyAction={busyAction}
      >
        <button
          className="wf-btn wf-btn--xs"
          disabled={!canSubmit || busyAction === 'submit-review'}
          onClick={() => call('submit-review', {})}
        >
          {tr("提交评审")}</button>
      </ConversationsSection>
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
            {Array.isArray(blueprint.resources) && blueprint.resources.length > 0 && (
              <details>
                <summary>{tr("资源清单")}（{blueprint.resources.length}）</summary>
                <ul className="wf-workbench__list">
                  {blueprint.resources.map((res, index) => (
                    <li key={res.key ?? index}>
                      {res.key} · {res.label}{res.required === true ? ` · ${tr("必填")}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {blueprint.confirmedAt !== undefined && blueprint.confirmedAt !== '' && (
              <div className="wf-muted">{tr("确认时间")}：{blueprint.confirmedAt}{blueprint.messageRef !== undefined ? ` · ${blueprint.messageRef}` : ''}</div>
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
        {history.length > 0 && (
          <details className="wf-inspector__details">
            <summary>{tr("历史版本")}（{history.length}）</summary>
            <ol className="wf-timeline">
              {history.map((item, index) => (
                <li key={index} className="wf-timeline__row">
                  <span className="wf-timeline__type">revision {String(item.revision ?? '—')} · {String(item.status ?? '')} · {String(item.source ?? '')}</span>
                  <span className="wf-timeline__time">{String(item.confirmedAt ?? '')}{item.messageRef !== undefined ? ` · ${item.messageRef}` : ''}</span>
                </li>
              ))}
            </ol>
          </details>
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

function ResourceRequirements({
  defs,
  state,
  events,
  nodeId,
  onAction,
  busyAction,
}: {
  defs: BlueprintResourceDef[]
  state: NodeInstanceState | undefined
  events: InstanceEvent[]
  nodeId: string
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>
  busyAction?: string
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const stored = state?.resourceValues ?? {}
  const provided = defs.filter((def) => {
    const value = stored[def.key]
    return value !== undefined && value.trim() !== '' && value !== 'secretRef:'
  })
  const missing = defs
    .filter((def) => def.required === true)
    .filter((def) => !provided.some((item) => item.key === def.key))
    .map((def) => def.key)
  const resourceEvents = events.filter((event) => event.nodeId === nodeId && event.type === 'resource/provided')
  const submit = async (): Promise<void> => {
    const payload: Record<string, unknown> = {}
    for (const def of defs) {
      const raw = values[def.key]
      if (raw === undefined || raw.trim() === '') continue
      payload[def.key] = raw.trim()
    }
    if (Object.keys(payload).length === 0) return
    const ok = await onAction?.('provide-resources', { nodeId, values: payload })
    if (ok === true) setValues({})
  }
  if (defs.length === 0) {
    return <div className="wf-muted">{tr("无资源要求数据")}</div>
  }
  return (
    <div className="wf-resources">
      <div className="wf-muted">
        {tr("已提供 {provided}/{total}", { provided: provided.length, total: defs.length })}
        {missing.length > 0 && ` · ${tr("缺失")}：${missing.join(', ')}`}
      </div>
      {defs.map((def) => {
        const current = stored[def.key]
        return (
          <label className="wf-field" key={def.key}>
            <span>
              {def.label}（{def.key}）{def.required === true ? ` · ${tr("必填")}` : ` · ${tr("可选")}`}
              {current !== undefined && current !== '' && <span className="wf-badge">{tr("已提供")}</span>}
            </span>
            {def.kind === 'choice' && def.options !== undefined && def.options.length > 0 ? (
              <select
                className="wf-select"
                value={values[def.key] ?? ''}
                onChange={(e) => setValues({ ...values, [def.key]: e.target.value })}
              >
                <option value="">{tr("请选择")}</option>
                {def.options.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            ) : (
              <input
                className="wf-input wf-preset-field__control"
                type={def.kind === 'url' ? 'url' : 'text'}
                value={values[def.key] ?? ''}
                placeholder={def.kind === 'secret-ref' ? tr("密钥引用（如 vault://... 或环境变量名）") : (def.placeholder ?? tr("填写值"))}
                onChange={(e) => setValues({ ...values, [def.key]: e.target.value })}
              />
            )}
            {def.description !== undefined && <small className="wf-muted">{def.description}</small>}
            {current !== undefined && current !== '' && (
              <small className="wf-muted">{tr("当前值")}：{maskResourceValue(def, current)}</small>
            )}
          </label>
        )
      })}
      <div className="wf-btnrow">
        <button
          className="wf-btn wf-btn--xs"
          disabled={busyAction === 'provide-resources' || Object.keys(values).length === 0}
          onClick={() => void submit()}
        >
          {tr("保存资源")}</button>
      </div>
      {resourceEvents.length > 0 && (
        <details className="wf-inspector__details">
          <summary>{tr("资源修改记录")}（{resourceEvents.length}）</summary>
          <ol className="wf-timeline">
            {resourceEvents.map((event) => (
              <li key={event.seq} className="wf-timeline__row">
                <span className="wf-timeline__time">{event.at}</span>
                <span className="wf-timeline__type">{JSON.stringify(event.data ?? {})}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}

/** Review-node sections: conversations, pre-review, confirmation, resources, rounds. */
function ReviewSections({
  instance,
  node,
  state,
  events,
  onAction,
  onSessionAction,
  busyAction,
}: {
  instance?: WorkflowInstance
  node: WorkflowNode
  state: NodeInstanceState | undefined
  events: InstanceEvent[]
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>
  onSessionAction?: (action: string, payload?: Record<string, unknown>) => Promise<SessionActionResult>
  busyAction?: string
}) {
  const nodeId = node.id
  const [comment, setComment] = useState('')
  const call = (action: string, payload: Record<string, unknown> = {}): void => {
    void onAction?.(action, { ...payload, nodeId })
  }
  const pre = state?.preReview as ReviewRoundRecord['preReview'] | undefined
  const confirmation = state?.confirmation as ReviewRoundRecord['confirmation'] | undefined
  const rounds = (state?.rounds ?? []) as ReviewRoundRecord[]
  const canConfirm = state?.status === 'in_review' && pre !== undefined && pre.error === undefined
  const snapshot = instance?.definitionSnapshot
  const candidates = snapshot === undefined
    ? []
    : upstreamChatCandidates(
        {
          nodes: snapshot.nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
          edges: snapshot.edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
        },
        nodeId,
      )
  const upstreamId = candidates[0]?.id
  const upstreamBlueprint = frozenBlueprintOfClient(instance, upstreamId)
  const defs = reviewRequiredResources({ data: node.data }, upstreamBlueprint)
  const effective = state?.effectivePresetConfig as { stageKey?: string } | undefined
  return (
    <>
      <ConversationsSection
        instance={instance}
        state={state}
        nodeId={nodeId}
        onAction={onAction}
        onSessionAction={onSessionAction}
        busyAction={busyAction}
      />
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
        <ResourceRequirements
          defs={defs}
          state={state}
          events={events}
          nodeId={nodeId}
          onAction={onAction}
          busyAction={busyAction}
        />
      </Section>
      <Section title={tr("评审轮次")}>
        {rounds.length > 0 ? (
          <ol className="wf-timeline">
            {rounds.map((round, index) => {
              const roundPre = round.preReview ?? {}
              const roundConfirm = round.confirmation ?? {}
              return (
                <li key={index} className="wf-timeline__row wf-round-row">
                  <details>
                    <summary>
                      #{String(round.round ?? index + 1)} · {String(roundConfirm.verdict ?? roundPre.verdict ?? '')} · {String(round.targetNodeId ?? '')} · {String(round.timestamp ?? '')}
                    </summary>
                    <div className="wf-readout">
                      {roundPre.summary !== undefined && <div>{tr("预审摘要")}：{roundPre.summary}</div>}
                      {Array.isArray(roundPre.issues) && roundPre.issues.length > 0 && (
                        <details>
                          <summary>{tr("预审问题")}（{roundPre.issues.length}）</summary>
                          <ul className="wf-workbench__list">
                            {roundPre.issues.map((issue, issueIndex) => (
                              <li key={issueIndex}>[{issue.severity}] {issue.category}: {issue.detail}{issue.suggestion !== undefined ? `（${issue.suggestion}）` : ''}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {roundConfirm.verdict !== undefined && (
                        <div>{tr("人确认")}：{roundConfirm.verdict} · {String(roundConfirm.confirmedAt ?? '')}{roundConfirm.comment !== undefined ? ` · ${roundConfirm.comment}` : ''}</div>
                      )}
                      {round.blueprintRevision !== undefined && round.blueprintRevision !== null && (
                        <div>{tr("评审依据蓝图版本")}：revision {String(round.blueprintRevision)}</div>
                      )}
                      {round.feedback !== undefined && round.feedback !== '' && (
                        <details>
                          <summary>{tr("注入的反馈")}</summary>
                          <pre className="wf-json">{round.feedback}</pre>
                        </details>
                      )}
                      {Array.isArray(round.sessions) && round.sessions.length > 0 && (
                        <div>{tr("反馈目标会话")}：{round.sessions.join(', ')}</div>
                      )}
                      <details className="wf-inspector__details">
                        <summary>{tr("查看本轮 JSON")}</summary>
                        <pre className="wf-json">{JSON.stringify(round, null, 2)}</pre>
                      </details>
                    </div>
                  </details>
                </li>
              )
            })}
          </ol>
        ) : (
          <div className="wf-muted">{tr("尚无评审轮次")}</div>
        )}
      </Section>
      {effective?.stageKey !== undefined && effective.stageKey !== '' && (
        <div className="wf-muted">{tr("本次评审使用的阶段")}：{effective.stageKey}</div>
      )}
    </>
  )
}

export interface InstanceNodeInspectorProps {
  instance?: WorkflowInstance
  node: WorkflowNode
  state: NodeInstanceState | undefined
  events: InstanceEvent[]
  busyAction?: string
  onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>
  onSessionAction?: (action: string, payload?: Record<string, unknown>) => Promise<SessionActionResult>
}

export function InstanceNodeInspector({ instance, node, state, events, busyAction, onAction, onSessionAction }: InstanceNodeInspectorProps) {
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
  const logs = runNode?.logs ?? state?.logs ?? []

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
          <ReadonlyField label={tr("预设")} value={raw.presetId ?? tr("开发者模式")} />
          {'stageKey' in raw && <ReadonlyField label={tr("阶段")} value={raw.stageKey} />}
          {'presetOverrides' in raw && <ReadonlyField label={tr("预设默认项覆盖")} value={raw.presetOverrides} mono />}
          <ChatSections
            instance={instance}
            node={node}
            state={state}
            onAction={onAction}
            onSessionAction={onSessionAction}
            busyAction={busyAction}
          />
        </>
      )}

      {kind === 'review' && (
        <>
          <ReadonlyField label={tr("预设")} value={raw.presetId ?? tr("开发者模式")} />
          {'stageKey' in raw && <ReadonlyField label={tr("阶段")} value={raw.stageKey} />}
          {'prompt' in raw && <ReadonlyField label={tr("评审提示词")} value={raw.prompt} mono />}
          {'maxRounds' in raw && <ReadonlyField label={tr("最大返工轮数")} value={raw.maxRounds} />}
          {'revertTargetNodeId' in raw && (
            <ReadonlyField label={tr("打回目标节点")} value={raw.revertTargetNodeId} />
          )}
          <ReviewSections
            instance={instance}
            node={node}
            state={state}
            events={events}
            onAction={onAction}
            onSessionAction={onSessionAction}
            busyAction={busyAction}
          />
        </>
      )}

      {(state?.derivedPresetId !== undefined || state?.effectivePresetConfig !== undefined) && (
        <Section title={tr("生效预设快照")}>
          {state?.derivedPresetId !== undefined && <ReadonlyField label={tr("派生预设")} value={state.derivedPresetId} />}
          {state?.effectivePresetConfig !== undefined && (
            <details className="wf-inspector__details">
              <summary>{tr("查看生效预设配置")}</summary>
              <pre className="wf-json">{JSON.stringify(state.effectivePresetConfig, null, 2)}</pre>
            </details>
          )}
        </Section>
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
          {state.output !== undefined && <ReadonlyField label={tr("输出 Output")} value={outputText(state.output)} mono />}
          {state.durationMs !== undefined && <ReadonlyField label={tr("耗时")} value={`${state.durationMs}ms`} />}
          {runLoading && <div className="wf-muted">{tr("加载运行结果…")}</div>}
          {runNode !== null && (
            <>
              {runNode.status !== 'ok' && (
                <ReadonlyField label={tr("节点状态")} value={runNode.status === 'error' ? tr("失败") : tr("跳过")} />
              )}
              {runNode.output !== undefined && (
                <ReadonlyField label={tr("输出 Output")} value={outputText(runNode.output)} mono />
              )}
              {runNode.logs !== undefined && runNode.logs.length > 0 && <ReadonlyField label={tr("日志 Logs")} value={runNode.logs.join('\n')} mono />}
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
          {logs.length > 0 && <ReadonlyField label={tr("日志 Logs")} value={logs.join('\n')} mono />}
          {errorText !== '' && <ReadonlyField label={tr("错误 Error")} value={errorText} mono />}
          {!runLoading &&
            state.lastRunId === undefined &&
            state.error === undefined &&
            state.output === undefined &&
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
