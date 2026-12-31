/**
 * Read-only field summaries shared by canvas node cards (instance / compact
 * read view) and the right-hand summary Inspector.
 *
 * @module nodes/nodeFields
 */
import type { WorkflowNodeData, WorkflowNodeType } from '../model.js'

export const NODE_KIND_LABELS: Record<WorkflowNodeType, string> = {
  trigger: '触发器',
  schedule: '定时',
  listen: '监听',
  agent: 'Agent',
  if: 'If',
  switch: 'Switch',
  loop: 'Loop',
  while: 'While',
  code: 'Python 脚本',
  output: '输出',
  note: '备注',
}

export interface NodeFieldSummary {
  label: string
  value: string
}

function textValue(value: string | undefined, fallback = '—'): string {
  return value !== undefined && value.trim() !== '' ? value : fallback
}

function oneLine(value: string | undefined): string {
  if (value === undefined || value.trim() === '') return '—'
  return value.replace(/\s+/g, ' ').trim()
}

export function nodeFieldSummaries(d: WorkflowNodeData): NodeFieldSummary[] {
  const fields: NodeFieldSummary[] = []
  switch (d.kind) {
    case 'trigger':
      fields.push({ label: '触发文本', value: textValue(d.text) })
      break
    case 'schedule':
      fields.push(
        { label: '任务文字', value: textValue(d.text) },
        { label: 'Cron', value: textValue(d.cron) },
        { label: '时区', value: textValue(d.timezone, '系统默认时区') },
      )
      break
    case 'listen':
      fields.push(
        { label: '最小触发间隔', value: textValue(d.minIntervalMs, '500') },
        { label: '监听脚本', value: oneLine(d.code) },
      )
      break
    case 'agent':
      fields.push(
        { label: '模型', value: textValue(d.model, '官方默认（继承）') },
        { label: 'System Prompt', value: oneLine(d.prompt) },
        { label: '运行超时（秒）', value: textValue(d.timeout, '不限制') },
        { label: '失败时行为', value: d.onError === 'continue' ? '继续用空值' : '停止分支' },
      )
      break
    case 'if':
      fields.push({ label: '条件', value: textValue(d.condition) })
      break
    case 'switch':
      fields.push(
        { label: '判断表达式', value: textValue(d.condition) },
        { label: 'Case', value: textValue(d.cases) },
      )
      break
    case 'loop':
      fields.push(
        { label: '循环方式', value: d.mode === 'count' ? '固定次数' : '遍历数组' },
        d.mode === 'count'
          ? { label: '次数', value: textValue(d.count) }
          : { label: '数组表达式', value: textValue(d.itemsExpr) },
        { label: '次数上限', value: textValue(d.maxIters, '100') },
        { label: '收集结果', value: d.collect === true ? '是' : '否' },
      )
      break
    case 'while':
      fields.push(
        { label: '继续条件', value: textValue(d.condition) },
        { label: '次数上限', value: textValue(d.maxIters, '100') },
        { label: '收集结果', value: d.collect === true ? '是' : '否' },
      )
      break
    case 'code':
      fields.push(
        { label: '运行超时（秒）', value: textValue(d.timeout, '最长 10 分钟') },
        { label: '失败时行为', value: d.onError === 'continue' ? '继续用空值' : '停止分支' },
        { label: '代码', value: oneLine(d.code) },
      )
      break
    case 'output':
      fields.push({ label: '模板', value: textValue(d.template) })
      break
    case 'note':
      fields.push({ label: '备注', value: textValue(d.text) })
      break
  }
  if (d.kind !== 'note') {
    fields.push(
      { label: '重试次数', value: textValue(d.retries, '0') },
      { label: '重试间隔（ms）', value: textValue(d.retryDelayMs, '0') },
      { label: '备注', value: textValue(d.notes) },
    )
  }
  return fields
}

export interface AgentModelOption {
  provider: string
  id: string
  name: string
}

let modelsPromise: Promise<AgentModelOption[]> | null = null

/** Load available model routes once and share the result across agent nodes. */
export function loadAgentModels(): Promise<AgentModelOption[]> {
  if (modelsPromise === null) {
    modelsPromise = fetch('/dsh-workflow/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { models?: AgentModelOption[] }
        return Array.isArray(data.models) ? data.models : []
      })
      .catch(() => [])
  }
  return modelsPromise
}
