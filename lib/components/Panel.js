import { jsx as _jsx } from "react/jsx-runtime";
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
import { useEffect, useSyncExternalStore } from 'react';
import { AppShell } from './AppShell.js';
import { getColorScheme, reportTheme, subscribeColorScheme } from '../hostTheme.js';
import { useLocaleRevision } from '../i18n/index.js';
export function Panel({ onExit }) {
    useLocaleRevision();
    const scheme = useSyncExternalStore(subscribeColorScheme, getColorScheme, getColorScheme);
    // Report the palette once the panel exists: the shell's alias tokens are
    // applied inside the layout subtree, so nothing can be read before this
    // element is in the document.
    useEffect(() => {
        reportTheme();
    }, [scheme]);
    return (
    // `data-wf-overlay-host` is where this page's own windows mount (code
    // editor, scheduled-task board, guide): it bounds them to this page instead
    // of the whole application window. See components/overlayHost.ts.
    _jsx("div", { className: "wf-panel", "data-theme": scheme, "data-wf-overlay-host": "", children: _jsx(AppShell, { onExit: onExit }) }));
}
