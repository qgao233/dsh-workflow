/**
 * Fixed-position action bar that animates from one measured rectangle to
 * another (item actions → preview workbench, and back on close).
 *
 * @module components/ActionMoveLayer
 */
import { useEffect, useRef, type ReactNode } from 'react'

export function ActionMoveLayer({
  from,
  to,
  onDone,
  children,
}: {
  from: DOMRect
  to: DOMRect
  onDone: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    const el = ref.current
    if (el === null) {
      doneRef.current()
      return
    }
    const dx = to.left - from.left
    const dy = to.top - from.top
    let finished = false
    const finish = (): void => {
      if (finished) return
      finished = true
      doneRef.current()
    }
    el.style.transform = 'translate(0px, 0px)'
    // Force layout so the initial frame commits before transitioning.
    void el.getBoundingClientRect()
    const raf = requestAnimationFrame(() => {
      // Classic Material standard movement curve.
      el.style.transition = 'transform 300ms cubic-bezier(0.4, 0, 0.2, 1)'
      el.style.transform = `translate(${dx}px, ${dy}px)`
    })
    el.addEventListener('transitionend', finish)
    const timer = window.setTimeout(finish, 420)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      el.removeEventListener('transitionend', finish)
    }
  }, [from.left, from.top, to.left, to.top])

  return (
    <div ref={ref} className="wf-action-move" style={{ left: from.left, top: from.top }}>
      {children}
    </div>
  )
}
