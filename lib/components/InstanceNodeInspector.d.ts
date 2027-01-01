import type { InstanceEvent, NodeInstanceState, WorkflowInstance } from '../instance.js';
import type { WorkflowNode } from '../model.js';
interface SessionActionResult {
    ok: boolean;
    code?: string;
    error?: string;
}
export interface InstanceNodeInspectorProps {
    instance?: WorkflowInstance;
    node: WorkflowNode;
    state: NodeInstanceState | undefined;
    events: InstanceEvent[];
    busyAction?: string;
    onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>;
    onSessionAction?: (action: string, payload?: Record<string, unknown>) => Promise<SessionActionResult>;
}
export declare function InstanceNodeInspector({ instance, node, state, events, busyAction, onAction, onSessionAction }: InstanceNodeInspectorProps): import("react").JSX.Element;
export {};
