/**
 * The shell's light/dark scheme, mirrored for the canvas.
 *
 * Colours follow the host entirely through CSS custom properties resolved on
 * `.wf-panel` (see canvas.css), so no JavaScript palette switch is needed. This
 * store mirrors the scheme onto `data-theme` for `color-scheme` (native
 * controls) and the theme diagnostics, and the client context lives in `ui.ts`,
 * far above these components.
 *
 * @module hostTheme
 */
export type ColorScheme = 'light' | 'dark';
type Listener = () => void;
/** Record the host's scheme and notify the canvas when it actually changes. */
export declare function setColorScheme(next: ColorScheme): void;
/** `useSyncExternalStore` subscriber for the current scheme. */
export declare function subscribeColorScheme(listener: Listener): () => void;
export declare function getColorScheme(): ColorScheme;
/**
 * What the canvas actually resolved for its palette.
 *
 * `host*` values are read from the panel, not from `<html>`: the shell's alias
 * layer is applied inside the layout subtree, so `getComputedStyle(documentElement)`
 * reports nothing even when the panel inherits a real value. `panelTheme` is the
 * mirrored scheme; `wfBg`/`wfPanel` are what our own tokens resolved to. When
 * `wfBg` is null while `hostBg` is set, the token wiring broke; when `wfBg`
 * equals the literal fallback, the host variable is missing.
 */
export declare function themeDiagnostics(): Record<string, unknown>;
/** Report the resolved palette to the host so it can be inspected from disk. */
export declare function reportTheme(): void;
export {};
