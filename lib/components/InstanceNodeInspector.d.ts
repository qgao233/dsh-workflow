import type { InstanceEvent, NodeInstanceState } from '../instance.js';
import type { WorkflowNode } from '../model.js';
export interface InstanceNodeInspectorProps {
    node: WorkflowNode;
    state: NodeInstanceState | undefined;
    events: InstanceEvent[];
    busyAction?: string;
    onAction?: (action: string, payload?: Record<string, unknown>) => Promise<boolean>;
}
export declare function InstanceNodeInspector({ node, state, events, busyAction, onAction }: InstanceNodeInspectorProps): import("react").JSX.Element;
