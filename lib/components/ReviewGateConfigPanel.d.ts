/**
 * Editable chat/review configuration shown in the designer Inspector (and
 * reachable from the node card fields): preset selection, stage catalog,
 * preset-default overrides, review literal config, structured criteria /
 * resources, revert target and maxRounds.
 *
 * @module components/ReviewGateConfigPanel
 */
import type { WorkflowNode, WorkflowNodeData } from '../model.js';
export declare function ReviewGateConfigPanel({ node, onChange, }: {
    node: WorkflowNode;
    onChange: (patch: Partial<WorkflowNodeData>) => void;
}): import("react").JSX.Element;
