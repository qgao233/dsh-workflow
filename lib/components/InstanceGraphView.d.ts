import type { WorkflowInstance } from '../instance.js';
export interface InstanceGraphViewProps {
    instance: WorkflowInstance;
    selectedNodeId: string | null;
    onSelectNode: (nodeId: string | null) => void;
}
export declare function InstanceGraphView({ instance, selectedNodeId, onSelectNode }: InstanceGraphViewProps): import("react").JSX.Element;
