/** MIME type used when dragging a workflow row onto the canvas. */
export declare const WORKFLOW_DRAG_TYPE = "application/x-dsh-workflow";
/**
 * Load one workflow into the canvas.
 *
 * A template opens as an *unsaved* canvas (`workflowId = null`): Save then mints
 * a new file, so the shipped `examples/` copy can never be overwritten and a
 * plugin upgrade stays free to replace it.
 */
export declare function loadWorkflowFile(id: string): Promise<void>;
export declare function WorkflowLibrary(): import("react").JSX.Element;
