/**
 * The workflow canvas as a DSH main-column panel.
 *
 * The client half registers this component in the shell's `main` slot under
 * this package's panel id, and a `sidebar.panellist` row selects it — so the
 * canvas is a page of the shell instead of an overlay the plugin positions
 * itself.
 *
 * Colours come from the host's alias tokens resolved on this element (see
 * canvas.css), so the panel looks like part of the application instead of a
 * themed island. `data-theme` mirrors the host's scheme for `color-scheme`
 * (native controls) and diagnostics, and switching the DSH theme repaints the
 * canvas immediately.
 *
 * @module components/Panel
 */
/** Props the client half supplies; the shell owns the rest of the panel's cell. */
export interface PanelProps {
    /** Return to the conversation panel; absent when the host has no `layout`. */
    onExit?: () => void;
}
export declare function Panel({ onExit }: PanelProps): import("react").JSX.Element;
