/**
 * Application shell navigation state: primary page, workflow list/designer,
 * selected instance and selected node in an instance detail.
 *
 * Persisted to localStorage so reopening the panel lands on the last page
 * (primary view + workflowId/instanceId), as required by the Instance UI spec.
 *
 * @module store/app
 */
import { create } from 'zustand'

export type PrimaryView = 'workflows' | 'instances' | 'automation' | 'runs' | 'presets'
export type WorkflowPane = 'list' | 'designer'

const STORAGE_KEY = 'dsh-workflow:ui-state'

interface PersistedState {
  view: PrimaryView
  workflowPane: WorkflowPane
  workflowId: string | null
  instanceId: string | null
}

function readPersisted(): PersistedState | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return null
    const parsed = JSON.parse(raw) as Partial<PersistedState>
    const view: PrimaryView =
      parsed.view === 'workflows' ||
      parsed.view === 'instances' ||
      parsed.view === 'automation' ||
      parsed.view === 'runs' ||
      parsed.view === 'presets'
        ? parsed.view
        : 'instances'
    const workflowPane: WorkflowPane = parsed.workflowPane === 'designer' ? 'designer' : 'list'
    return {
      view,
      workflowPane,
      workflowId: typeof parsed.workflowId === 'string' ? parsed.workflowId : null,
      instanceId: typeof parsed.instanceId === 'string' ? parsed.instanceId : null,
    }
  } catch {
    return null
  }
}

function persist(state: AppState): void {
  try {
    if (typeof localStorage === 'undefined') return
    const data: PersistedState = {
      view: state.view,
      workflowPane: state.workflowPane,
      workflowId: state.workflowId,
      instanceId: state.instanceId,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    /* persistence is best-effort */
  }
}

export interface AppState {
  view: PrimaryView
  workflowPane: WorkflowPane
  workflowId: string | null
  instanceId: string | null
  selectedInstanceNodeId: string | null
  navCollapsed: boolean
  /** Open a primary page (resets list/detail sub-state as appropriate). */
  setView: (view: PrimaryView) => void
  openWorkflowList: () => void
  openDesigner: (workflowId: string | null) => void
  openInstance: (instanceId: string | null) => void
  selectInstanceNode: (nodeId: string | null) => void
  setNavCollapsed: (collapsed: boolean) => void
}

const saved = readPersisted()

export const useAppStore = create<AppState>((set, get) => ({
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
    }))
    persist(get())
  },
  openWorkflowList: () => {
    set({ view: 'workflows', workflowPane: 'list' })
    persist(get())
  },
  openDesigner: (workflowId) => {
    set({ view: 'workflows', workflowPane: 'designer', workflowId })
    persist(get())
  },
  openInstance: (instanceId) => {
    set({ view: 'instances', instanceId, selectedInstanceNodeId: null })
    persist(get())
  },
  selectInstanceNode: (nodeId) => set({ selectedInstanceNodeId: nodeId }),
  setNavCollapsed: (collapsed) => set({ navCollapsed: collapsed }),
}))
