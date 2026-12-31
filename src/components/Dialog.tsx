import { tr } from '../i18n/index.js'
/**
 * In-page dialog system replacing native browser alert / confirm / prompt.
 * Dialogs are queued and rendered by the single <DialogHost /> mounted in
 * AppShell, styled with the same theme tokens as the rest of the canvas.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { overlayHost } from './overlayHost.js'

type DialogKind = 'alert' | 'confirm' | 'prompt'

interface DialogRequest {
  id: number
  kind: DialogKind
  title: string
  detail?: string
  confirmText: string
  cancelText: string
  danger: boolean
  defaultValue?: string
  placeholder?: string
  resolve: (value: string | boolean | null) => void
}

const queue: DialogRequest[] = []
const listeners = new Set<() => void>()
let current: DialogRequest | null = null
let sequence = 0

function notify(): void {
  for (const listener of listeners) listener()
}

function startNext(): void {
  if (current !== null) return
  current = queue.shift() ?? null
  if (current !== null) notify()
}

function enqueue(request: Omit<DialogRequest, 'id'>): void {
  queue.push({ ...request, id: ++sequence })
  startNext()
}

function finish(value: string | boolean | null): void {
  const request = current
  if (request === null) return
  current = null
  notify()
  request.resolve(value)
  startNext()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): DialogRequest | null {
  return current
}

function cancelValue(kind: DialogKind): string | boolean | null {
  if (kind === 'confirm') return false
  if (kind === 'prompt') return null
  return null
}

export function dialogAlert(
  title: string,
  options: { detail?: string; confirmText?: string } = {},
): Promise<void> {
  return new Promise((resolve) => {
    enqueue({
      kind: 'alert',
      title,
      detail: options.detail,
      confirmText: options.confirmText ?? tr("知道了"),
      cancelText: tr("取消"),
      danger: false,
      resolve: () => resolve(),
    })
  })
}

export function dialogConfirm(
  title: string,
  options: {
    detail?: string
    confirmText?: string
    cancelText?: string
    danger?: boolean
  } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    enqueue({
      kind: 'confirm',
      title,
      detail: options.detail,
      confirmText: options.confirmText ?? tr("确定"),
      cancelText: options.cancelText ?? tr("取消"),
      danger: options.danger === true,
      resolve: (value) => resolve(value === true),
    })
  })
}

export function dialogPrompt(
  title: string,
  defaultValue = '',
  options: {
    detail?: string
    placeholder?: string
    confirmText?: string
    cancelText?: string
  } = {},
): Promise<string | null> {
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
    })
  })
}

export function DialogHost() {
  const request = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const confirmRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (request === null) return
    setValue(request.kind === 'prompt' ? (request.defaultValue ?? '') : '')
    const timer = window.setTimeout(() => {
      if (request.kind === 'prompt') inputRef.current?.focus()
      else confirmRef.current?.focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [request])

  useEffect(() => {
    if (request === null) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(cancelValue(request.kind))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [request])

  if (request === null) return null

  const onSubmit = (event: FormEvent): void => {
    event.preventDefault()
    if (request.kind === 'prompt') finish(value)
    else if (request.kind === 'confirm') finish(true)
    else finish(null)
  }

  const eyebrow = request.kind === 'confirm' ? 'CONFIRM' : request.kind === 'prompt' ? 'INPUT' : 'NOTICE'

  return createPortal(
    <div
      className="wf-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) finish(cancelValue(request.kind))
      }}
    >
      <form className="wf-dialog" role="dialog" aria-modal="true" aria-label={request.title} onSubmit={onSubmit}>
        <div className="wf-dialog__eyebrow">{eyebrow}</div>
        <h3 className="wf-dialog__title">{request.title}</h3>
        {request.detail !== undefined && request.detail !== '' && (
          <p className="wf-dialog__message">{request.detail}</p>
        )}
        {request.kind === 'prompt' && (
          <input
            ref={inputRef}
            className="wf-input wf-dialog__input"
            value={value}
            placeholder={request.placeholder}
            onChange={(e) => setValue(e.target.value)}
            aria-label={request.title}
          />
        )}
        <div className="wf-dialog__actions">
          {request.kind !== 'alert' && (
            <button
              type="button"
              className="wf-btn"
              onClick={() => finish(cancelValue(request.kind))}
            >
              {request.cancelText}
            </button>
          )}
          <button
            ref={confirmRef}
            type="submit"
            className={`wf-btn ${request.danger ? 'wf-btn--danger' : 'wf-btn--primary'}`}
          >
            {request.confirmText}
          </button>
        </div>
      </form>
    </div>,
    overlayHost(),
  )
}
