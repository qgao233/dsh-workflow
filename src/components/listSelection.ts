/** Shared multi-select state for list pages (checkbox mode toggled by "选择"). */
import { useCallback, useState } from 'react'

export function useListSelection() {
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  const enter = useCallback((): void => setSelecting(true), [])
  const exit = useCallback((): void => {
    setSelecting(false)
    setSelected(new Set())
  }, [])
  const clear = useCallback((): void => setSelected(new Set()), [])
  const toggle = useCallback((id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const selectAll = useCallback((ids: string[]): void => {
    setSelected(new Set(ids))
  }, [])
  const selectIds = useCallback((ids: string[]): void => {
    setSelected(new Set(ids))
  }, [])
  const remove = useCallback((ids: string[]): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) next.delete(id)
      return next
    })
  }, [])
  const add = useCallback((ids: string[]): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) next.add(id)
      return next
    })
  }, [])

  return { selecting, selected, enter, exit, clear, toggle, selectAll, selectIds, remove, add }
}
