/** Shared multi-select state for list pages (checkbox mode toggled by "选择"). */
import { useCallback, useState } from 'react';
export function useListSelection() {
    const [selecting, setSelecting] = useState(false);
    const [selected, setSelected] = useState(() => new Set());
    const enter = useCallback(() => setSelecting(true), []);
    const exit = useCallback(() => {
        setSelecting(false);
        setSelected(new Set());
    }, []);
    const clear = useCallback(() => setSelected(new Set()), []);
    const toggle = useCallback((id) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id))
                next.delete(id);
            else
                next.add(id);
            return next;
        });
    }, []);
    const selectAll = useCallback((ids) => {
        setSelected(new Set(ids));
    }, []);
    const selectIds = useCallback((ids) => {
        setSelected(new Set(ids));
    }, []);
    const remove = useCallback((ids) => {
        setSelected((prev) => {
            const next = new Set(prev);
            for (const id of ids)
                next.delete(id);
            return next;
        });
    }, []);
    const add = useCallback((ids) => {
        setSelected((prev) => {
            const next = new Set(prev);
            for (const id of ids)
                next.add(id);
            return next;
        });
    }, []);
    return { selecting, selected, enter, exit, clear, toggle, selectAll, selectIds, remove, add };
}
