import type { InstanceEvent, NodeInstanceState } from '../instance.js';
import type { WorkflowNode } from '../model.js';
export interface InstanceNodeInspectorProps {
    node: WorkflowNode;
    state: NodeInstanceState | undefined;
    events: InstanceEvent[];
}
export declare function InstanceNodeInspector({ node, state, events }: InstanceNodeInspectorProps): import("react").JSX.Element;
