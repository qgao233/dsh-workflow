/**
 * Read-only field summaries shared by canvas node cards (instance / compact
 * read view) and the right-hand summary Inspector.
 *
 * @module nodes/nodeFields
 */
import type { WorkflowNodeData, WorkflowNodeType } from '../model.js';
export declare const NODE_KIND_LABELS: Record<WorkflowNodeType, string>;
export interface NodeFieldSummary {
    label: string;
    value: string;
}
export declare function nodeFieldSummaries(d: WorkflowNodeData): NodeFieldSummary[];
export interface AgentModelOption {
    provider: string;
    id: string;
    name: string;
}
/** Load available model routes once and share the result across agent nodes. */
export declare function loadAgentModels(): Promise<AgentModelOption[]>;
