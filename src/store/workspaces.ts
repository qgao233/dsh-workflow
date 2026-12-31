/**
 * Shared workspace list state for the AppShell topbar, designer toolbar,
 * launch-instance dialog and trial-run validation.
 *
 * Fetches `/dsh-workflow/workspaces` (whose server report now includes the
 * plugin-owned `defaultWorkspaceId` / `isDefault` flag) and keeps the global
 * selection in `canvasStore.executionWorkspaceId/Title`; when no workspace is
 * selected yet it picks the plugin default workspace first.
 *
 * @module store/workspaces
 */
import { create } from 'zustand'
import { useCanvasStore } from './canvas.js'
import type { WorkspaceOption } from '../components/WorkspacePicker.js'

interface WorkspacesResponse {
  workspaces?: WorkspaceOption[]
  lastWorkspaceId?: string | null
  defaultWorkspaceId?: string | null
  error?: string
}

export interface WorkspaceState {
  options: WorkspaceOption[]
  error: string
  loading: boolean
  loaded: boolean
  defaultWorkspaceId: string | null
  lastWorkspaceId: string | null
  fetchWorkspaces: (force?: boolean) => Promise<void>
  /** Ensure a valid workspace is selected (falling back to default/first); returns its id or null. */
  ensureSelected: () => Promise<string | null>
}

function preferredWorkspace(
  list: WorkspaceOption[],
  defaultWorkspaceId: string | null,
  lastWorkspaceId: string | null,
): WorkspaceOption | undefined {
  return (
    list.find((w) => w.isDefault === true) ??
    (defaultWorkspaceId === null ? undefined : list.find((w) => w.id === defaultWorkspaceId)) ??
    (lastWorkspaceId === null ? undefined : list.find((w) => w.id === lastWorkspaceId)) ??
    list[0]
  )
}

function syncSelection(
  list: WorkspaceOption[],
  defaultWorkspaceId: string | null,
  lastWorkspaceId: string | null,
): void {
  const canvas = useCanvasStore.getState()
  const current = canvas.executionWorkspaceId
  if (current !== null && list.some((w) => w.id === current)) return
  const preferred = preferredWorkspace(list, defaultWorkspaceId, lastWorkspaceId)
  if (preferred !== undefined) canvas.setExecutionWorkspace(preferred.id, preferred.title)
  else if (current !== null) canvas.setExecutionWorkspace(null, null)
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  options: [],
  error: '',
  loading: false,
  loaded: false,
  defaultWorkspaceId: null,
  lastWorkspaceId: null,

  fetchWorkspaces: async (force = false) => {
    if (!force && (get().loading || (get().loaded && get().options.length > 0))) return
    set({ loading: true })
    try {
      const res = await fetch('/dsh-workflow/workspaces', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      const data = (await res.json().catch(() => ({}))) as WorkspacesResponse
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      const list = Array.isArray(data.workspaces) ? data.workspaces : []
      const defaultId = typeof data.defaultWorkspaceId === 'string' ? data.defaultWorkspaceId : null
      const lastId = typeof data.lastWorkspaceId === 'string' ? data.lastWorkspaceId : null
      set({
        options: list,
        error: '',
        loaded: true,
        defaultWorkspaceId: defaultId,
        lastWorkspaceId: lastId,
      })
      syncSelection(list, defaultId, lastId)
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err), loaded: true })
    } finally {
      set({ loading: false })
    }
  },

  ensureSelected: async () => {
    let state = get()
    if (state.options.length === 0) {
      await state.fetchWorkspaces(true)
      state = get()
    }
    const canvas = useCanvasStore.getState()
    const current = canvas.executionWorkspaceId
    if (current !== null && state.options.some((w) => w.id === current)) return current
    const preferred = preferredWorkspace(state.options, state.defaultWorkspaceId, state.lastWorkspaceId)
    if (preferred === undefined) return null
    canvas.setExecutionWorkspace(preferred.id, preferred.title)
    return preferred.id
  },
}))
