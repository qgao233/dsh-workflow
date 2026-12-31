/**
 * Resizable master-detail split used by the list pages.
 *
 * Default ratio is 1:1; users can drag the center divider, double-click it to
 * reset to 1:1, or use ArrowLeft/ArrowRight/Home/Enter when it has focus. The
 * ratio is persisted per page under `storageKey`.
 *
 * @module components/ResizableSplit
 */
import { type ReactNode } from 'react';
export declare function ResizableSplit({ storageKey, open, left, right, }: {
    storageKey: string;
    open: boolean;
    left: ReactNode;
    right: ReactNode;
}): import("react").JSX.Element;
