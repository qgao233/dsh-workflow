/**
 * In-process bridge between the preset-scoped tool plugin (`@qgao233/dsh-workflow/tools`)
 * and the main workflow plugin. Both entries load from the same package in the
 * host process, so a module-level handler is sufficient and no host service
 * plumbing is needed.
 *
 * @module reviewRuntime
 */
let handler;
export function setReviewToolHandler(next) {
    handler = next;
    return () => {
        if (handler === next)
            handler = undefined;
    };
}
export function isReviewToolHandlerInstalled() {
    return handler !== undefined;
}
export async function callReviewTool(call) {
    if (handler === undefined) {
        return {
            ok: false,
            status: 'error',
            errors: ['review-gate 运行时未就绪：请确认主插件已在本宿主加载并重启 DSH'],
        };
    }
    try {
        return await handler(call);
    }
    catch (error) {
        return {
            ok: false,
            status: 'error',
            errors: [error instanceof Error ? error.message : String(error)],
        };
    }
}
