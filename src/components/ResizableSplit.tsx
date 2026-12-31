import { tr } from '../i18n/index.js'
/**
 * Resizable master-detail split used by the list pages.
 *
 * Default ratio is 1:1; users can drag the center divider, double-click it to
 * reset to 1:1, or use ArrowLeft/ArrowRight/Home/Enter when it has focus. The
 * ratio is persisted per page under `storageKey`.
 *
 * @module components/ResizableSplit
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

const MIN_RATIO = 0.25
const MAX_RATIO = 0.75
const DEFAULT_RATIO = 0.5

function clampRatio(value: number): number {
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, value))
}

function readStoredRatio(key: string): number {
  try {
    const raw = window.localStorage.getItem(key)
    const parsed = raw === null ? Number.NaN : Number(raw)
    if (Number.isFinite(parsed)) return clampRatio(parsed)
  } catch {
    /* private mode / disabled storage fallback */
  }
  return DEFAULT_RATIO
}

export function ResizableSplit({
  storageKey,
  open,
  left,
  right,
}: {
  storageKey: string
  open: boolean
  left: ReactNode
  right: ReactNode
}) {
  const [ratio, setRatio] = useState<number>(() => readStoredRatio(storageKey))
  const [dragging, setDragging] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, String(ratio))
    } catch {
      /* storage is optional */
    }
  }, [storageKey, ratio])

  const updateFromClientX = (clientX: number): void => {
    const el = containerRef.current
    if (el === null) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    setRatio(clampRatio((clientX - rect.left) / rect.width))
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
    const onMove = (moveEvent: PointerEvent): void => updateFromClientX(moveEvent.clientX)
    const finish = (upEvent: PointerEvent): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setDragging(false)
      updateFromClientX(upEvent.clientX)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setRatio((value) => clampRatio(value - 0.02))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setRatio((value) => clampRatio(value + 0.02))
    } else if (event.key === 'Home' || event.key === 'Enter') {
      event.preventDefault()
      setRatio(DEFAULT_RATIO)
    }
  }

  const classes = ['wf-md']
  if (dragging) classes.push('wf-md--dragging')
  classes.push(open ? 'wf-md--open' : 'wf-md--closed')

  return (
    <div
      ref={containerRef}
      className={classes.join(' ')}
      style={{ ['--md-left' as string]: `${(ratio * 100).toFixed(2)}%` }}
    >
      <div className="wf-md__main">{left}</div>
      {open && (
        <>
          <div
            className="wf-md__resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label={tr("调整列表与预览比例")}
            aria-valuemin={Math.round(MIN_RATIO * 100)}
            aria-valuemax={Math.round(MAX_RATIO * 100)}
            aria-valuenow={Math.round(ratio * 100)}
            tabIndex={0}
            title={tr("拖动调整左右比例，双击恢复 1:1")}
            onPointerDown={onPointerDown}
            onDoubleClick={() => setRatio(DEFAULT_RATIO)}
            onKeyDown={onKeyDown}
          >
            <span className="wf-md__resizer-handle" aria-hidden="true" />
          </div>
          <aside className="wf-md__detail" aria-label={tr("详情预览")}>
            {right}
          </aside>
        </>
      )}
    </div>
  )
}
