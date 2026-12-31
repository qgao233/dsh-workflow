import type { WorkflowInstance } from '../instance.js';
export interface InstanceGraphViewProps {
    instance: WorkflowInstance;
    selectedNodeId: string | null;
    onSelectNode: (nodeId: string | null) => void;
    nodesCollapsed?: boolean;
}
export declare function InstanceGraphView({ instance, selectedNodeId, onSelectNode, nodesCollapsed, }: InstanceGraphViewProps): import("react").JSX.Element;
