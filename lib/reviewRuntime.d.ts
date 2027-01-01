/**
 * In-process bridge between the preset-scoped tool plugin (`@qgao233/dsh-workflow/tools`)
 * and the main workflow plugin. Both entries load from the same package in the
 * host process, so a module-level handler is sufficient and no host service
 * plumbing is needed.
 *
 * @module reviewRuntime
 */
export interface ReviewToolCall {
    tool: 'confirm_project_blueprint' | 'provide_approval_resources';
    args: Record<string, unknown>;
    /** Session the tool call came from; resolved to its instance/node binding. */
    sessionId?: string;
}
export interface ReviewToolResult {
    ok: boolean;
    [key: string]: unknown;
}
type ReviewToolHandler = (call: ReviewToolCall) => Promise<ReviewToolResult>;
export declare function setReviewToolHandler(next: ReviewToolHandler): () => void;
export declare function isReviewToolHandlerInstalled(): boolean;
export declare function callReviewTool(call: ReviewToolCall): Promise<ReviewToolResult>;
export {};
