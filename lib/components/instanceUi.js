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
/** Turn an unmatched/stale-host response into an actionable message. */
export function instanceHttpError(status, serverError) {
    if (status === 405) {
        return '宿主插件仍在运行旧版本（HTTP 405，未注册实例路由）：请重启 DSH 或重新加载 dsh-workflow 插件后重试';
    }
    return serverError !== undefined && serverError !== '' ? serverError : `HTTP ${status}`;
}
