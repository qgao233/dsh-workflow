/**
 * In-process bridge between the preset-scoped tool plugin (`@qgao233/dsh-workflow/tools`)
 * and the main workflow plugin. Both entries load from the same package in the
 * host process, so a module-level handler is sufficient and no host service
 * plumbing is needed.
 *
 * @module reviewRuntime
 */

export interface ReviewToolCall {
  tool: 'confirm_project_blueprint' | 'provide_approval_resources'
  args: Record<string, unknown>
  /** Session the tool call came from; resolved to its instance/node binding. */
  sessionId?: string
}

export interface ReviewToolResult {
  ok: boolean
  [key: string]: unknown
}

type ReviewToolHandler = (call: ReviewToolCall) => Promise<ReviewToolResult>

let handler: ReviewToolHandler | undefined

export function setReviewToolHandler(next: ReviewToolHandler): () => void {
  handler = next
  return () => {
    if (handler === next) handler = undefined
  }
}

export function isReviewToolHandlerInstalled(): boolean {
  return handler !== undefined
}

export async function callReviewTool(call: ReviewToolCall): Promise<ReviewToolResult> {
  if (handler === undefined) {
    return {
      ok: false,
      status: 'error',
      errors: ['review-gate 运行时未就绪：请确认主插件已在本宿主加载并重启 DSH'],
    }
  }
  try {
    return await handler(call)
  } catch (error) {
    return {
      ok: false,
      status: 'error',
      errors: [error instanceof Error ? error.message : String(error)],
    }
  }
}
