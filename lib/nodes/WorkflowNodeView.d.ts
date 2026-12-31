import { type NodeProps } from '@xyflow/react';
import type { WorkflowNode } from '../model.js';
export type NodeDisplayMode = {
    collapsed: boolean;
    editable?: boolean;
};
export declare const NodeDisplayContext: import("react").Context<NodeDisplayMode>;
export declare function WorkflowNodeView({ id, data, selected }: NodeProps<WorkflowNode>): import("react").JSX.Element;
