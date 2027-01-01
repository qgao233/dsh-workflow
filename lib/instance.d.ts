import type { WorkflowDocument } from './model.js';
/** `idle` = 已创建但尚未手动运行（未运行）。 */
export type InstanceStatus = 'idle' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled';
export type NodeInstanceStatus = 'pending' | 'working' | 'in_review' | 'changes_requested' | 'approved' | 'failed' | 'skipped';
export type InstanceTrigger = 'manual' | 'schedule' | 'listen' | 'webhook';
export interface InstanceConversation {
    sessionId: string;
    title: string;
    presetId: string;
    source: 'created' | 'existing';
    workspaceId: string;
    includeInSummary?: boolean;
    presetApplied?: 'full' | 'base-only';
}
/** Reserved review-gate extension fields live here so instances are the single runtime container. */
export interface NodeInstanceState {
    status: NodeInstanceStatus;
    conversations?: InstanceConversation[];
    activeConversationId?: string | null;
    effectivePresetConfig?: Record<string, unknown>;
    derivedPresetId?: string;
    blueprint?: unknown;
    blueprintHistory?: unknown[];
    preReview?: unknown;
    confirmation?: unknown;
    rounds?: unknown[];
    resourceValues?: Record<string, string>;
    resourceMissing?: string[];
    feedback?: string;
    /** Output value produced by an automatic node inside review-gate mode. */
    output?: unknown;
    /** Logs of the last automatic-node execution. */
    logs?: string[];
    /** Elapsed milliseconds of the last automatic-node execution. */
    durationMs?: number;
    lastRunId?: string;
    error?: string;
}
export interface InstanceEvent {
    seq: number;
    at: string;
    type: string;
    nodeId?: string;
    data?: Record<string, unknown>;
}
/** Bounded idempotency log for `instances/action` (last 20 requestIds). */
export interface InstanceRequestRecord {
    requestId: string;
    at: string;
    result: Record<string, unknown>;
}
export interface WorkflowInstance {
    id: string;
    /** 用户可自定义的实例名称（列表/画布头部显示；不再拼接 #id）。 */
    name: string;
    workflowId?: string;
    /** 结构（工作流）名称；在实例列表与实例头部元数据中展示。 */
    workflowName: string;
    definitionSnapshot: WorkflowDocument;
    trigger: InstanceTrigger;
    sourceRef?: {
        scheduleId?: string;
        listenerNodeId?: string;
        event?: string;
        requestId?: string;
    };
    workspaceId: string | null;
    input?: unknown;
    createdBy?: string;
    createdAt: string;
    updatedAt: string;
    revision: number;
    status: InstanceStatus;
    currentNodeIds: string[];
    nodeStates: Record<string, NodeInstanceState>;
    events: InstanceEvent[];
    recentRequests?: InstanceRequestRecord[];
}
export type InstanceRuntimeNodeKind = 'schedule' | 'listen';
export interface InstanceSummary {
    id: string;
    name: string;
    workflowId?: string;
    workflowName: string;
    status: InstanceStatus;
    trigger: InstanceTrigger;
    sourceRef?: WorkflowInstance['sourceRef'];
    currentNodeIds: string[];
    currentNodeLabels: string[];
    /** Runtime node kinds present in the frozen definition (schedule / listen). */
    runtimeKinds: InstanceRuntimeNodeKind[];
    createdAt: string;
    updatedAt: string;
    revision: number;
}
export declare const INSTANCE_RETENTION_DAYS = 30;
export declare const INSTANCE_RETENTION_RECORDS = 200;
export declare function instancesDir(): string;
export declare function newInstanceId(now?: number): string;
/** Resolve a user-facing instance name, appending `_1`, `_2`… on collisions. */
export declare function uniqueInstanceName(requested: unknown, existingNames: Iterable<string>): string;
/** Next unique instance name against all stored instances. */
export declare function nextInstanceName(requested: unknown): string;
/** Deep-clone a workflow definition for an instance snapshot, stripping local trial results. */
export declare function cloneDefinitionSnapshot(doc: WorkflowDocument): WorkflowDocument;
/**
 * Stable fingerprint of the structural part of a workflow definition (nodes +
 * config + edges; layout position/style excluded). Data imports require this
 * to match the instance's frozen snapshot.
 */
export declare function computeStructureFingerprint(doc: WorkflowDocument): string;
export declare function appendEvent(instance: WorkflowInstance, type: string, options?: {
    nodeId?: string;
    data?: Record<string, unknown>;
}): InstanceEvent;
export declare function readInstance(id: string): WorkflowInstance | undefined;
/** Atomic instance write: same-directory temp file + rename (never a torn JSON file). */
export declare function writeInstance(instance: WorkflowInstance): void;
/** Delete one instance file permanently; returns false when missing or unremovable. */
export declare function deleteInstanceRecord(id: string): boolean;
export declare function runtimeKindsOfDefinition(doc: WorkflowInstance['definitionSnapshot'] | undefined): InstanceRuntimeNodeKind[];
export declare function instanceSummary(instance: WorkflowInstance): InstanceSummary;
export declare function listInstanceRecords(): WorkflowInstance[];
export declare function withInstanceLock<T>(instanceId: string, fn: () => Promise<T> | T): Promise<T>;
export declare function isTerminalStatus(status: InstanceStatus): boolean;
export declare function isActiveStatus(status: InstanceStatus): boolean;
export declare function countActiveInstances(predicate: (instance: WorkflowInstance) => boolean): number;
/**
 * Drop terminal instances past retention (30 days / newest 200); active instances
 * are never pruned and never count toward the record cap.
 */
export declare function pruneInstances(now?: number): void;
/** Initial per-node state for every node in the frozen definition. */
export declare function initialNodeStates(doc: WorkflowDocument): Record<string, NodeInstanceState>;
/** Instance stats for the health/diagnostics report. */
export declare function instanceStats(): Record<string, unknown>;
