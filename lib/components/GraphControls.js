import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Shared bottom-left canvas controls: zoom in/out, optional interactivity lock,
 * a dedicated "fit view" button and a fullscreen toggle for the canvas area.
 */
import { useEffect, useState } from 'react';
import { ControlButton, Controls, useReactFlow } from '@xyflow/react';
import { tr, useLocaleRevision } from '../i18n/index.js';
/** Localized accessibility labels/bookmarks passed to React Flow's built-in controls. */
export function graphAriaLabelConfig() {
    return {
        'controls.ariaLabel': tr('画布控制栏'),
        'controls.zoomIn.ariaLabel': tr('放大'),
        'controls.zoomOut.ariaLabel': tr('缩小'),
        'controls.fitView.ariaLabel': tr('适应视图'),
        'controls.interactive.ariaLabel': tr('切换交互锁定'),
        'minimap.ariaLabel': tr('小地图'),
    };
}
function FocusIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", width: "16", height: "16", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [_jsx("circle", { cx: "12", cy: "12", r: "6.4" }), _jsx("circle", { cx: "12", cy: "12", r: "1.8", fill: "currentColor", stroke: "none" }), _jsx("path", { d: "M12 2.6v3.2M12 18.2v3.2M2.6 12h3.2M18.2 12h3.2" })] }));
}
function FullscreenIcon({ active }) {
    return active ? (_jsx("svg", { viewBox: "0 0 24 24", width: "16", height: "16", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: _jsx("path", { d: "M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M15 4v3.5A1.5 1.5 0 0 0 16.5 9H20M9 20v-3.5A1.5 1.5 0 0 0 7.5 15H4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20" }) })) : (_jsx("svg", { viewBox: "0 0 24 24", width: "16", height: "16", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: _jsx("path", { d: "M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" }) }));
}
export function GraphControls({ showInteractive = true }) {
    useLocaleRevision();
    const { fitView } = useReactFlow();
    const [fullscreen, setFullscreen] = useState(false);
    useEffect(() => {
        const sync = () => setFullscreen(document.fullscreenElement !== null);
        sync();
        document.addEventListener('fullscreenchange', sync);
        return () => document.removeEventListener('fullscreenchange', sync);
    }, []);
    const toggleFullscreen = (event) => {
        if (document.fullscreenElement !== null) {
            void document.exitFullscreen();
            return;
        }
        const canvas = event.currentTarget.closest('.wf-main') ??
            event.currentTarget.closest('.wf-canvas') ??
            document.documentElement;
        void canvas.requestFullscreen?.();
    };
    return (_jsxs(Controls, { showFitView: false, showInteractive: showInteractive, children: [_jsx(ControlButton, { className: "wf-controls-btn wf-controls-fitview", onClick: () => void fitView({ padding: 0.12, maxZoom: 1, duration: 200 }), title: tr("适应视图"), "aria-label": tr("适应视图"), children: _jsx(FocusIcon, {}) }), _jsx(ControlButton, { className: "wf-controls-btn wf-controls-fullscreen", onClick: toggleFullscreen, title: fullscreen ? tr("退出全屏") : tr("全屏"), "aria-label": fullscreen ? tr("退出全屏") : tr("全屏"), children: _jsx(FullscreenIcon, { active: fullscreen }) })] }));
}
