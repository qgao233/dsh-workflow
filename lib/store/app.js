/**
 * Application shell navigation state: primary page, workflow list/designer,
 * selected instance and selected node in an instance detail.
 *
 * Persisted to localStorage so reopening the panel lands on the last page
 * (primary view + workflowId/instanceId), as required by the Instance UI spec.
 *
 * @module store/app
 */
import { create } from 'zustand';
const STORAGE_KEY = 'dsh-workflow:ui-state';
function readPersisted() {
    try {
        if (typeof localStorage === 'undefined')
            return null;
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw === null)
            return null;
        const parsed = JSON.parse(raw);
        const view = parsed.view === 'workflows' ||
            parsed.view === 'instances' ||
            parsed.view === 'automation' ||
            parsed.view === 'runs' ||
            parsed.view === 'presets'
            ? parsed.view
            : 'instances';
        const workflowPane = parsed.workflowPane === 'designer' ? 'designer' : 'list';
        return {
            view,
            workflowPane,
            workflowId: typeof parsed.workflowId === 'string' ? parsed.workflowId : null,
            instanceId: typeof parsed.instanceId === 'string' ? parsed.instanceId : null,
        };
    }
    catch {
        return null;
    }
}
function persist(state) {
    try {
        if (typeof localStorage === 'undefined')
            return;
        const data = {
            view: state.view,
            workflowPane: state.workflowPane,
            workflowId: state.workflowId,
            instanceId: state.instanceId,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }
    catch {
        /* persistence is best-effort */
    }
}
const saved = readPersisted();
export const useAppStore = create((set, get) => ({
    view: saved?.view ?? 'instances',
    workflowPane: saved?.workflowPane ?? 'list',
    workflowId: saved?.workflowId ?? null,
    instanceId: saved?.instanceId ?? null,
    selectedInstanceNodeId: null,
    navCollapsed: false,
    setView: (view) => {
        set((state) => ({
            view,
            ...(view === 'instances' ? { selectedInstanceNodeId: null } : {}),
            ...(view === 'workflows' ? { workflowPane: 'list' } : {}),
        }));
        persist(get());
    },
    openWorkflowList: () => {
        set({ view: 'workflows', workflowPane: 'list' });
        persist(get());
    },
    openDesigner: (workflowId) => {
        set({ view: 'workflows', workflowPane: 'designer', workflowId });
        persist(get());
    },
    openInstance: (instanceId) => {
        set({ view: 'instances', instanceId, selectedInstanceNodeId: null });
        persist(get());
    },
    selectInstanceNode: (nodeId) => set({ selectedInstanceNodeId: nodeId }),
    setNavCollapsed: (collapsed) => set({ navCollapsed: collapsed }),
}));
