/**
 * Zustand store for the canvas — nodes, edges, selection, and the exported
 * workflow document. Kept framework-agnostic so the same store can back both
 * the standalone demo UI and the embedded DSH client plugin.
 *
 * @module store
 */
import { create } from 'zustand';
import { applyNodeChanges, applyEdgeChanges, addEdge } from '@xyflow/react';
import { createNode, toStepList } from '../model.js';
const FRESH_WORKFLOW_NAME = 'Untitled workflow';
/** A brand-new canvas starts with one trigger so there is always an entry point. */
function freshWorkflowNodes() {
    return [
        {
            id: 'trigger-1',
            type: 'workflow',
            position: { x: 80, y: 200 },
            data: { kind: 'trigger', label: 'Start' },
            style: { width: 180 },
        },
    ];
}
export const useCanvasStore = create((set, get) => ({
    nodes: freshWorkflowNodes(),
    edges: [],
    activeEdgeIds: [],
    selectedId: null,
    selectedEdgeId: null,
    workflowName: FRESH_WORKFLOW_NAME,
    workflowId: null,
    workflowSource: 'user',
    workflowsVersion: 0,
    executionWorkspaceId: null,
    executionWorkspaceTitle: null,
    viewingRun: null,
    fitViewNonce: 0,
    trialRunAt: null,
    nodeCardsCollapsed: false,
    bufferBeforeRunView: null,
    onNodesChange: (changes) => set((s) => ({ nodes: applyNodeChanges(changes, s.nodes) })),
    onEdgesChange: (changes) => set((s) => {
        const edges = applyEdgeChanges(changes, s.edges);
        const edgeIds = new Set(edges.map((edge) => edge.id));
        return {
            edges,
            activeEdgeIds: s.activeEdgeIds.filter((id) => edgeIds.has(id)),
        };
    }),
    onConnect: (conn) => set((s) => ({ edges: addEdge({ ...conn, data: { label: undefined } }, s.edges) })),
    addNodeAt: (kind, label, position) => {
        const n = createNode(kind, label, position);
        set((s) => ({ nodes: [...s.nodes, n], selectedId: n.id, selectedEdgeId: null }));
        return n.id;
    },
    updateNodeData: (id, patch) => set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)),
    })),
    clearActiveEdges: () => set({ activeEdgeIds: [] }),
    markEdgeActive: (id) => set((s) => (s.activeEdgeIds.includes(id) ? {} : { activeEdgeIds: [...s.activeEdgeIds, id] })),
    removeNode: (id) => set((s) => {
        const edges = s.edges.filter((e) => e.source !== id && e.target !== id);
        const edgeIds = new Set(edges.map((edge) => edge.id));
        return {
            nodes: s.nodes.filter((n) => n.id !== id),
            edges,
            activeEdgeIds: s.activeEdgeIds.filter((edgeId) => edgeIds.has(edgeId)),
            selectedId: s.selectedId === id ? null : s.selectedId,
            selectedEdgeId: null,
        };
    }),
    removeEdge: (id) => set((s) => ({
        edges: s.edges.filter((e) => e.id !== id),
        activeEdgeIds: s.activeEdgeIds.filter((edgeId) => edgeId !== id),
        selectedEdgeId: s.selectedEdgeId === id ? null : s.selectedEdgeId,
    })),
    select: (id) => set({ selectedId: id, selectedEdgeId: null }),
    selectEdge: (id) => set({ selectedEdgeId: id, selectedId: null }),
    setWorkflowName: (name) => set({ workflowName: name }),
    setWorkflowId: (id) => set((state) => ({
        workflowId: id,
        // A template turns into the user's own workflow once it is saved as a new file.
        workflowSource: id !== null && state.workflowSource === 'template' ? 'user' : state.workflowSource,
    })),
    bumpWorkflows: () => set((s) => ({ workflowsVersion: s.workflowsVersion + 1 })),
    setExecutionWorkspace: (id, title) => set({ executionWorkspaceId: id, executionWorkspaceTitle: title }),
    showRun: (run) => set((state) => {
        const byRunNode = new Map(run.nodes.map((node) => [node.id, node]));
        const baseNodes = run.doc?.nodes ?? state.nodes;
        const nodes = baseNodes.map((node) => {
            const result = byRunNode.get(node.id);
            if (result === undefined)
                return { ...node, data: { ...node.data, lastRun: undefined } };
            return {
                ...node,
                data: {
                    ...node.data,
                    lastRun: {
                        logs: result.logs ?? [],
                        ...(result.output === undefined ? {} : { value: result.output }),
                        ...(result.error === undefined ? {} : { error: result.error }),
                        at: new Date(run.startedAt).toLocaleString(),
                        duration: result.ms,
                    },
                },
            };
        });
        return {
            // Park the live buffer only once: replaying from inside replay would
            // otherwise overwrite it with the previous replay's snapshot.
            bufferBeforeRunView: state.viewingRun === null
                ? {
                    nodes: state.nodes,
                    edges: state.edges,
                    workflowName: state.workflowName,
                    executionWorkspaceId: state.executionWorkspaceId,
                    executionWorkspaceTitle: state.executionWorkspaceTitle,
                }
                : state.bufferBeforeRunView,
            nodes,
            edges: run.doc?.edges ?? state.edges,
            workflowName: run.doc?.name ?? run.workflowName,
            executionWorkspaceId: run.doc?.executionWorkspaceId ?? state.executionWorkspaceId,
            executionWorkspaceTitle: run.doc?.executionWorkspaceTitle ?? state.executionWorkspaceTitle,
            activeEdgeIds: [],
            selectedId: null,
            selectedEdgeId: null,
            viewingRun: {
                runId: run.runId,
                workflowName: run.workflowName,
                trigger: run.trigger,
                startedAt: run.startedAt,
                status: run.status,
            },
            fitViewNonce: state.fitViewNonce + 1,
        };
    }),
    setTrialRunAt: (at) => set({ trialRunAt: at }),
    toggleNodeCardsCollapsed: () => set((s) => ({ nodeCardsCollapsed: !s.nodeCardsCollapsed })),
    clearTrialRun: () => set((state) => ({
        trialRunAt: null,
        activeEdgeIds: [],
        nodes: state.nodes.map((node) => node.data.lastRun === undefined ? node : { ...node, data: { ...node.data, lastRun: undefined } }),
    })),
    exitRunView: () => set((state) => {
        const buffer = state.bufferBeforeRunView;
        if (buffer === null)
            return { viewingRun: null };
        return {
            nodes: buffer.nodes,
            edges: buffer.edges,
            workflowName: buffer.workflowName,
            executionWorkspaceId: buffer.executionWorkspaceId,
            executionWorkspaceTitle: buffer.executionWorkspaceTitle,
            fitViewNonce: state.fitViewNonce + 1,
            activeEdgeIds: [],
            selectedId: null,
            selectedEdgeId: null,
            viewingRun: null,
            bufferBeforeRunView: null,
        };
    }),
    exportDocument: () => {
        const state = get();
        return {
            version: 1,
            name: state.workflowName,
            ...(state.executionWorkspaceId === null ? {} : { executionWorkspaceId: state.executionWorkspaceId }),
            ...(state.executionWorkspaceTitle === null ? {} : { executionWorkspaceTitle: state.executionWorkspaceTitle }),
            // Trial/debug results are local-only UI state; never persist them into the definition.
            nodes: state.nodes.map((node) => {
                if (node.data.lastRun === undefined)
                    return node;
                const data = { ...node.data };
                delete data.lastRun;
                return { ...node, data };
            }),
            edges: state.edges,
        };
    },
    toSteps: () => toStepList(get().exportDocument()),
    importDocument: (doc, workflowId, source) => set((state) => ({
        nodes: doc.nodes,
        edges: doc.edges,
        activeEdgeIds: [],
        workflowName: doc.name,
        workflowId: workflowId ?? null,
        workflowSource: source ?? 'user',
        // Opening a workflow (or built-in example) without a saved workspace must
        // not clear the global selection; keep the current/default workspace.
        executionWorkspaceId: state.executionWorkspaceId ?? doc.executionWorkspaceId ?? null,
        executionWorkspaceTitle: state.executionWorkspaceTitle ?? doc.executionWorkspaceTitle ?? null,
        fitViewNonce: state.fitViewNonce + 1,
    })),
    newWorkflow: () => set((state) => ({
        nodes: freshWorkflowNodes(),
        edges: [],
        activeEdgeIds: [],
        selectedId: null,
        selectedEdgeId: null,
        workflowName: FRESH_WORKFLOW_NAME,
        workflowId: null,
        workflowSource: 'user',
        viewingRun: null,
        bufferBeforeRunView: null,
        fitViewNonce: state.fitViewNonce + 1,
    })),
}));
