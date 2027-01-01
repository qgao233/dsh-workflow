import { tr } from '../i18n/index.js'
/**
 * Read-only field summaries shared by canvas node cards (instance / compact
 * read view) and the right-hand summary Inspector.
 *
 * @module nodes/nodeFields
 */
import type { WorkflowNodeData, WorkflowNodeType } from '../model.js'

export const NODE_KIND_LABELS: Record<WorkflowNodeType, string> = {
  get trigger() { return tr("触发器") },
  get schedule() { return tr("定时") },
  get listen() { return tr("监听") },
  get agent() { return tr("子智能体") },
  if: 'If',
  switch: 'Switch',
  loop: 'Loop',
  while: 'While',
  get code() { return tr("脚本") },
  get chat() { return tr("对话") },
  get review() { return tr("审批") },
  get output() { return tr("输出") },
  get note() { return tr("备注") },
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
      fields.push({ label: tr("触发文本"), value: textValue(d.text) })
      break
    case 'schedule':
      fields.push(
        { label: tr("任务文字"), value: textValue(d.text) },
        { label: 'Cron', value: textValue(d.cron) },
        { label: tr("时区"), value: textValue(d.timezone, tr("系统默认时区")) },
      )
      break
    case 'listen':
      fields.push(
        { label: tr("最小触发间隔"), value: textValue(d.minIntervalMs, '500') },
        { label: tr("语言类型"), value: 'ESM JS' },
        { label: tr("监听脚本"), value: oneLine(d.code) },
      )
      break
    case 'agent':
      fields.push(
        { label: tr("模型"), value: textValue(d.model, tr("官方默认（继承）")) },
        { label: 'System Prompt', value: oneLine(d.prompt) },
        { label: tr("运行超时（秒）"), value: textValue(d.timeout, tr("不限制")) },
        { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") },
      )
      break
    case 'if':
      fields.push({ label: tr("条件"), value: textValue(d.condition) })
      break
    case 'switch':
      fields.push(
        { label: tr("判断表达式"), value: textValue(d.condition) },
        { label: 'Case', value: textValue(d.cases) },
      )
      break
    case 'loop':
      fields.push(
        { label: tr("循环方式"), value: d.mode === 'count' ? tr("固定次数") : tr("遍历数组") },
        d.mode === 'count'
          ? { label: tr("次数"), value: textValue(d.count) }
          : { label: tr("数组表达式"), value: textValue(d.itemsExpr) },
        { label: tr("次数上限"), value: textValue(d.maxIters, '100') },
        { label: tr("收集结果"), value: d.collect === true ? tr("是") : tr("否") },
      )
      break
    case 'while':
      fields.push(
        { label: tr("继续条件"), value: textValue(d.condition) },
        { label: tr("次数上限"), value: textValue(d.maxIters, '100') },
        { label: tr("收集结果"), value: d.collect === true ? tr("是") : tr("否") },
      )
      break
    case 'code':
      fields.push(
        { label: tr("语言类型"), value: 'ESM JS' },
        { label: tr("代码"), value: oneLine(d.code) },
        { label: tr("运行超时（秒）"), value: textValue(d.timeout, tr("最长 10 分钟")) },
        { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") },
      )
      break
    case 'review':
      fields.push(
        { label: tr("预设"), value: textValue(d.presetId, tr("开发者模式")) },
        { label: tr("阶段"), value: textValue(d.stageKey) },
        { label: tr("模型"), value: textValue(d.model, tr("官方默认（继承）")) },
        { label: tr("评审提示词"), value: oneLine(d.prompt) },
        { label: tr("运行超时（秒）"), value: textValue(d.timeout, tr("不限制")) },
        { label: tr("失败时行为"), value: d.onError === 'continue' ? tr("继续用空值") : tr("停止分支") },
        { label: tr("结构化标准"), value: d.useStructuredConfig === true ? tr("已开启") : tr("关闭") },
        { label: tr("最大返工轮数"), value: textValue(d.maxRounds, tr("阶段默认/不限制")) },
      )
      break
    case 'chat':
      fields.push(
        { label: tr("场景"), value: textValue(d.scene, 'software-engineering') },
        { label: tr("预设"), value: textValue(d.presetId, tr("开发者模式")) },
        { label: tr("阶段"), value: textValue(d.stageKey) },
        { label: tr("预设默认项覆盖"), value: d.presetOverrides !== undefined && Object.keys(d.presetOverrides).length > 0 ? tr("已覆盖") : tr("未覆盖") },
      )
      break
    case 'output':
      fields.push({ label: tr("模板"), value: textValue(d.template) })
      break
    case 'note':
      fields.push({ label: tr("备注"), value: textValue(d.text) })
      break
  }
  if (d.kind !== 'note') {
    fields.push(
      { label: tr("重试次数"), value: textValue(d.retries, '0') },
      { label: tr("重试间隔（ms）"), value: textValue(d.retryDelayMs, '0') },
      { label: tr("备注"), value: textValue(d.notes) },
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
