import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Resizable master-detail split used by the list pages.
 *
 * Default ratio is 1:1; users can drag the center divider, double-click it to
 * reset to 1:1, or use ArrowLeft/ArrowRight/Home/Enter when it has focus. The
 * ratio is persisted per page under `storageKey`.
 *
 * @module components/ResizableSplit
 */
import { useEffect, useRef, useState } from 'react';
const MIN_RATIO = 0.25;
const MAX_RATIO = 0.75;
const DEFAULT_RATIO = 0.5;
function clampRatio(value) {
    return Math.min(MAX_RATIO, Math.max(MIN_RATIO, value));
}
function readStoredRatio(key) {
    try {
        const raw = window.localStorage.getItem(key);
        const parsed = raw === null ? Number.NaN : Number(raw);
        if (Number.isFinite(parsed))
            return clampRatio(parsed);
    }
    catch {
        /* private mode / disabled storage fallback */
    }
    return DEFAULT_RATIO;
}
export function ResizableSplit({ storageKey, open, left, right, }) {
    const [ratio, setRatio] = useState(() => readStoredRatio(storageKey));
    const [dragging, setDragging] = useState(false);
    const containerRef = useRef(null);
    useEffect(() => {
        try {
            window.localStorage.setItem(storageKey, String(ratio));
        }
        catch {
            /* storage is optional */
        }
    }, [storageKey, ratio]);
    const updateFromClientX = (clientX) => {
        const el = containerRef.current;
        if (el === null)
            return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0)
            return;
        setRatio(clampRatio((clientX - rect.left) / rect.width));
    };
    const onPointerDown = (event) => {
        if (event.button !== 0)
            return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        const onMove = (moveEvent) => updateFromClientX(moveEvent.clientX);
        const finish = (upEvent) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            setDragging(false);
            updateFromClientX(upEvent.clientX);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    };
    const onKeyDown = (event) => {
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            setRatio((value) => clampRatio(value - 0.02));
        }
        else if (event.key === 'ArrowRight') {
            event.preventDefault();
            setRatio((value) => clampRatio(value + 0.02));
        }
        else if (event.key === 'Home' || event.key === 'Enter') {
            event.preventDefault();
            setRatio(DEFAULT_RATIO);
        }
    };
    const classes = ['wf-md'];
    if (dragging)
        classes.push('wf-md--dragging');
    classes.push(open ? 'wf-md--open' : 'wf-md--closed');
    return (_jsxs("div", { ref: containerRef, className: classes.join(' '), style: { ['--md-left']: `${(ratio * 100).toFixed(2)}%` }, children: [_jsx("div", { className: "wf-md__main", children: left }), open && (_jsxs(_Fragment, { children: [_jsx("div", { className: "wf-md__resizer", role: "separator", "aria-orientation": "vertical", "aria-label": "\u8C03\u6574\u5217\u8868\u4E0E\u9884\u89C8\u6BD4\u4F8B", "aria-valuemin": Math.round(MIN_RATIO * 100), "aria-valuemax": Math.round(MAX_RATIO * 100), "aria-valuenow": Math.round(ratio * 100), tabIndex: 0, title: "\u62D6\u52A8\u8C03\u6574\u5DE6\u53F3\u6BD4\u4F8B\uFF0C\u53CC\u51FB\u6062\u590D 1:1", onPointerDown: onPointerDown, onDoubleClick: () => setRatio(DEFAULT_RATIO), onKeyDown: onKeyDown, children: _jsx("span", { className: "wf-md__resizer-handle", "aria-hidden": "true" }) }), _jsx("aside", { className: "wf-md__detail", "aria-label": "\u8BE6\u60C5\u9884\u89C8", children: right })] }))] }));
}
