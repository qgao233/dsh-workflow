export declare function useListSelection(): {
    selecting: boolean;
    selected: Set<string>;
    enter: () => void;
    exit: () => void;
    clear: () => void;
    toggle: (id: string) => void;
    selectAll: (ids: string[]) => void;
    selectIds: (ids: string[]) => void;
    remove: (ids: string[]) => void;
    add: (ids: string[]) => void;
};
