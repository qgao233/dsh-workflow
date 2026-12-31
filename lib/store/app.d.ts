export type PrimaryView = 'workflows' | 'instances' | 'automation' | 'runs' | 'presets';
export type WorkflowPane = 'list' | 'designer';
export interface AppState {
    view: PrimaryView;
    workflowPane: WorkflowPane;
    workflowId: string | null;
    instanceId: string | null;
    selectedInstanceNodeId: string | null;
    navCollapsed: boolean;
    /** Open a primary page (resets list/detail sub-state as appropriate). */
    setView: (view: PrimaryView) => void;
    openWorkflowList: () => void;
    openDesigner: (workflowId: string | null) => void;
    openInstance: (instanceId: string | null) => void;
    selectInstanceNode: (nodeId: string | null) => void;
    setNavCollapsed: (collapsed: boolean) => void;
}
export declare const useAppStore: import("zustand").UseBoundStore<import("zustand").StoreApi<AppState>>;
