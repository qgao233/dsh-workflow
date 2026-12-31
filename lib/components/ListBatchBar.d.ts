/** Batch action bar shown above a list while multi-select mode is active. */
import type { ReactNode } from 'react';
export declare function ListBatchBar({ totalOnPage, selectedCount, allOnPageSelected, onToggleAll, onExit, children, }: {
    totalOnPage: number;
    selectedCount: number;
    allOnPageSelected: boolean;
    onToggleAll: () => void;
    onExit: () => void;
    children?: ReactNode;
}): import("react").JSX.Element;
