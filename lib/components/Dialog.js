import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * In-page dialog system replacing native browser alert / confirm / prompt.
 * Dialogs are queued and rendered by the single <DialogHost /> mounted in
 * AppShell, styled with the same theme tokens as the rest of the canvas.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { overlayHost } from './overlayHost.js';
const queue = [];
const listeners = new Set();
let current = null;
let sequence = 0;
function notify() {
    for (const listener of listeners)
        listener();
}
function startNext() {
    if (current !== null)
        return;
    current = queue.shift() ?? null;
    if (current !== null)
        notify();
}
function enqueue(request) {
    queue.push({ ...request, id: ++sequence });
    startNext();
}
function finish(value) {
    const request = current;
    if (request === null)
        return;
    current = null;
    notify();
    request.resolve(value);
    startNext();
}
function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
function getSnapshot() {
    return current;
}
function cancelValue(kind) {
    if (kind === 'confirm')
        return false;
    if (kind === 'prompt')
        return null;
    return null;
}
export function dialogAlert(title, options = {}) {
    return new Promise((resolve) => {
        enqueue({
            kind: 'alert',
            title,
            detail: options.detail,
            confirmText: options.confirmText ?? tr("知道了"),
            cancelText: tr("取消"),
            danger: false,
            resolve: () => resolve(),
        });
    });
}
export function dialogConfirm(title, options = {}) {
    return new Promise((resolve) => {
        enqueue({
            kind: 'confirm',
            title,
            detail: options.detail,
            confirmText: options.confirmText ?? tr("确定"),
            cancelText: options.cancelText ?? tr("取消"),
            danger: options.danger === true,
            resolve: (value) => resolve(value === true),
        });
    });
}
export function dialogPrompt(title, defaultValue = '', options = {}) {
    return new Promise((resolve) => {
        enqueue({
            kind: 'prompt',
            title,
            detail: options.detail,
            confirmText: options.confirmText ?? tr("确定"),
            cancelText: options.cancelText ?? tr("取消"),
            danger: false,
            defaultValue,
            placeholder: options.placeholder,
            resolve: (value) => resolve(typeof value === 'string' ? value : null),
        });
    });
}
export function DialogHost() {
    const request = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const [value, setValue] = useState('');
    const inputRef = useRef(null);
    const confirmRef = useRef(null);
    useEffect(() => {
        if (request === null)
            return;
        setValue(request.kind === 'prompt' ? (request.defaultValue ?? '') : '');
        const timer = window.setTimeout(() => {
            if (request.kind === 'prompt')
                inputRef.current?.focus();
            else
                confirmRef.current?.focus();
        }, 0);
        return () => window.clearTimeout(timer);
    }, [request]);
    useEffect(() => {
        if (request === null)
            return;
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                finish(cancelValue(request.kind));
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [request]);
    if (request === null)
        return null;
    const onSubmit = (event) => {
        event.preventDefault();
        if (request.kind === 'prompt')
            finish(value);
        else if (request.kind === 'confirm')
            finish(true);
        else
            finish(null);
    };
    const eyebrow = request.kind === 'confirm' ? 'CONFIRM' : request.kind === 'prompt' ? 'INPUT' : 'NOTICE';
    return createPortal(_jsx("div", { className: "wf-dialog-backdrop", onMouseDown: (event) => {
            if (event.target === event.currentTarget)
                finish(cancelValue(request.kind));
        }, children: _jsxs("form", { className: "wf-dialog", role: "dialog", "aria-modal": "true", "aria-label": request.title, onSubmit: onSubmit, children: [_jsx("div", { className: "wf-dialog__eyebrow", children: eyebrow }), _jsx("h3", { className: "wf-dialog__title", children: request.title }), request.detail !== undefined && request.detail !== '' && (_jsx("p", { className: "wf-dialog__message", children: request.detail })), request.kind === 'prompt' && (_jsx("input", { ref: inputRef, className: "wf-input wf-dialog__input", value: value, placeholder: request.placeholder, onChange: (e) => setValue(e.target.value), "aria-label": request.title })), _jsxs("div", { className: "wf-dialog__actions", children: [request.kind !== 'alert' && (_jsx("button", { type: "button", className: "wf-btn", onClick: () => finish(cancelValue(request.kind)), children: request.cancelText })), _jsx("button", { ref: confirmRef, type: "submit", className: `wf-btn ${request.danger ? 'wf-btn--danger' : 'wf-btn--primary'}`, children: request.confirmText })] })] }) }), overlayHost());
}
