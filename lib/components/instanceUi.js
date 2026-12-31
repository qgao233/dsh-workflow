export const INSTANCE_STATUS_LABEL = {
    idle: '未运行',
    running: '运行中',
    waiting: '等待中',
    succeeded: '运行成功',
    failed: '失败',
    cancelled: '已取消',
};
export const INSTANCE_TRIGGER_LABEL = {
    manual: '手动',
    schedule: '定时',
    listen: '监听',
    webhook: 'Webhook',
};
export function formatTime(iso) {
    if (iso === undefined || iso === '')
        return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
export function isActiveInstanceStatus(status) {
    return status === 'idle' || status === 'running' || status === 'waiting';
}
/** Collect schedule/listen runtime node kinds from a definition snapshot. */
export function runtimeKindsOfNodes(nodes) {
    const kinds = [];
    const seen = new Set();
    for (const node of nodes ?? []) {
        const kind = node.data?.kind;
        if ((kind === 'schedule' || kind === 'listen') && !seen.has(kind)) {
            seen.add(kind);
            kinds.push(kind);
        }
    }
    return kinds;
}
/** Prominent badge label for long-running instances. */
export function runtimeBadgeLabel(kinds) {
    if (kinds === undefined || kinds.length === 0)
        return '';
    const names = kinds.map((kind) => (kind === 'schedule' ? '定时' : '监听'));
    return `常驻 · ${names.join(' / ')}`;
}
export function runtimeBadgeTitle() {
    return '该实例包含定时/监听节点：运行后持续生效并进入运行时，需要人工停止';
}
/** Turn an unmatched/stale-host response into an actionable message. */
export function instanceHttpError(status, serverError) {
    if (status === 405) {
        return '宿主插件仍在运行旧版本（HTTP 405，未注册实例路由）：请重启 DSH 或重新加载 dsh-workflow 插件后重试';
    }
    return serverError !== undefined && serverError !== '' ? serverError : `HTTP ${status}`;
}
