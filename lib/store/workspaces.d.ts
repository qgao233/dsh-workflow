import type { WorkspaceOption } from '../components/WorkspacePicker.js';
export interface WorkspaceState {
    options: WorkspaceOption[];
    error: string;
    loading: boolean;
    loaded: boolean;
    defaultWorkspaceId: string | null;
    lastWorkspaceId: string | null;
    fetchWorkspaces: (force?: boolean) => Promise<void>;
    /** Ensure a valid workspace is selected (falling back to default/first); returns its id or null. */
    ensureSelected: () => Promise<string | null>;
}
export declare const useWorkspaceStore: import("zustand").UseBoundStore<import("zustand").StoreApi<WorkspaceState>>;
