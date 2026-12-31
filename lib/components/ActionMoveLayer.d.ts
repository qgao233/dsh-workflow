/**
 * Fixed-position action bar that animates from one measured rectangle to
 * another (item actions → preview workbench, and back on close).
 *
 * @module components/ActionMoveLayer
 */
import { type ReactNode } from 'react';
export declare function ActionMoveLayer({ from, to, onDone, children, }: {
    from: DOMRect;
    to: DOMRect;
    onDone: () => void;
    children: ReactNode;
}): import("react").JSX.Element;
