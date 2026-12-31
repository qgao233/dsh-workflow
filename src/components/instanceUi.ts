/**
 * Shared presentation helpers for instance pages (labels + time formatting).
 * Type-only imports keep node-only modules out of the browser bundle.
 */
import type { InstanceStatus, InstanceTrigger } from '../instance.js'

export const INSTANCE_STATUS_LABEL: Record<InstanceStatus, string> = {
  idle: '未运行',
  running: '运行中',
  waiting: '等待中',
  succeeded: '运行成功',
  failed: '失败',
  cancelled: '已取消',
}

export const INSTANCE_TRIGGER_LABEL: Record<InstanceTrigger, string> = {
  manual: '手动',
  schedule: '定时',
  listen: '监听',
  webhook: 'Webhook',
}

export function formatTime(iso: string | undefined): string {
  if (iso === undefined || iso === '') return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

export function isActiveInstanceStatus(status: InstanceStatus): boolean {
  return status === 'idle' || status === 'running' || status === 'waiting'
}

/** Turn an unmatched/stale-host response into an actionable message. */
export function instanceHttpError(status: number, serverError?: string): string {
  if (status === 405) {
    return '宿主插件仍在运行旧版本（HTTP 405，未注册实例路由）：请重启 DSH 或重新加载 dsh-workflow 插件后重试'
  }
  return serverError !== undefined && serverError !== '' ? serverError : `HTTP ${status}`
}
