/**
 * A single workflow node card rendered on the canvas.
 *
 * Header shows the node type plus collapse/expand and "more" actions; only the
 * header is draggable. The body (expanded by default) holds the editable
 * configuration form (node title included as the first field) with the first
 * 5 fields visible and a "更多" toggle for the rest.
 *
 * @module nodes/WorkflowNodeView
 */
import { type NodeProps } from '@xyflow/react';
import type { WorkflowNode } from '../model.js';
export type NodeDisplayMode = {
    collapsed: boolean;
    editable?: boolean;
};
export declare const NodeDisplayContext: import("react").Context<NodeDisplayMode>;
export declare function WorkflowNodeView({ id, data, selected }: NodeProps<WorkflowNode>): import("react").JSX.Element;
