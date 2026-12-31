import { tr } from '../i18n/index.js'
/**
 * Shared presentation helpers for instance pages (labels + time formatting).
 * Type-only imports keep node-only modules out of the browser bundle.
 */
import type { InstanceRuntimeNodeKind, InstanceStatus, InstanceTrigger } from '../instance.js'

export const INSTANCE_STATUS_LABEL: Record<InstanceStatus, string> = {
  get idle() { return tr("未运行") },
  get running() { return tr("运行中") },
  get waiting() { return tr("等待中") },
  get succeeded() { return tr("运行成功") },
  get failed() { return tr("失败") },
  get cancelled() { return tr("已取消") },
}

export const INSTANCE_TRIGGER_LABEL: Record<InstanceTrigger, string> = {
  get manual() { return tr("手动") },
  get schedule() { return tr("定时") },
  get listen() { return tr("监听") },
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

/** Collect schedule/listen runtime node kinds from a definition snapshot. */
export function runtimeKindsOfNodes(
  nodes: Array<{ data?: { kind?: string } }> | undefined,
): InstanceRuntimeNodeKind[] {
  const kinds: InstanceRuntimeNodeKind[] = []
  const seen = new Set<InstanceRuntimeNodeKind>()
  for (const node of nodes ?? []) {
    const kind = node.data?.kind
    if ((kind === 'schedule' || kind === 'listen') && !seen.has(kind)) {
      seen.add(kind)
      kinds.push(kind)
    }
  }
  return kinds
}

/** Prominent badge label for long-running instances. */
export function runtimeBadgeLabel(kinds: InstanceRuntimeNodeKind[] | undefined): string {
  if (kinds === undefined || kinds.length === 0) return ''
  const names = kinds.map((kind) => (kind === 'schedule' ? tr("定时") : tr("监听")))
  return tr('常驻 · {names}', { names: names.join(' / ') })
}

export function runtimeBadgeTitle(): string {
  return tr("该实例包含定时/监听节点：运行后持续生效并进入运行时，需要人工停止")
}

/** Turn an unmatched/stale-host response into an actionable message. */
export function instanceHttpError(status: number, serverError?: string): string {
  if (status === 405) {
    return tr("宿主插件仍在运行旧版本（HTTP 405，未注册实例路由）：请重启 DSH 或重新加载 dsh-workflow 插件后重试")
  }
  return serverError !== undefined && serverError !== '' ? serverError : `HTTP ${status}`
}
