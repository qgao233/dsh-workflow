import { tr } from '../i18n/index.js'
/**
 * Workspace picker for the canvas toolbar.
 *
 * A native `<select>` cannot look like a host control: the closed state is a
 * system widget and the popup is drawn by the OS, so the pill ended up
 * oversized and off-style. This is a plain button plus a small menu instead —
 * the button names the Workspace in use, the menu lists every registered one
 * with its directory and its runner-session state, and everything is coloured
 * from the host's alias tokens via the canvas variables.
 *
 * @module components/WorkspacePicker
 */

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { overlayHost } from './overlayHost.js'

/** One Workspace row plus the state of its workflow runner session. */
export interface WorkspaceOption {
  id: string
  title: string
  path: string | null
  isDefault?: boolean
  runner: { sessionId: string; title: string; live: boolean; visible: boolean | null } | null
}

const FOLDER_PATH = 'M3 5.5a2 2 0 0 1 2-2h3.2c.5 0 1 .2 1.4.6l1 1h6.4a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'
const CHECK_PATH = 'M4.5 9.5 7 12l4.5-5'

function FolderIcon() {
  return (
    <svg
      className="wf-ws__icon"
      viewBox="0 0 20 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={FOLDER_PATH} />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg
      className="wf-ws__chevron"
      viewBox="0 0 12 12"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m3 4.5 3 3 3-3" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg
      className="wf-ws__check"
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={CHECK_PATH} />
    </svg>
  )
}

export function WorkspacePicker({
  options,
  value,
  error,
  onChange,
}: {
  options: WorkspaceOption[]
  value: string | null
  error: string
  onChange: (id: string | null, title: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const selected = options.find((option) => option.id === value)

  const closeMenu = (): void => {
    setOpen(false)
    setMenuPos(null)
  }

  const toggleMenu = (): void => {
    if (open) {
      closeMenu()
      return
    }
    const button = buttonRef.current
    if (button === null) return
    const rect = button.getBoundingClientRect()
    const width = Math.min(320, window.innerWidth - 16)
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 280))
    setMenuPos({ top, left, width })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (rootRef.current?.contains(target) === true) return
      if (menuRef.current?.contains(target) === true) return
      closeMenu()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeMenu()
    }
    const onViewportChange = (): void => closeMenu()
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
    }
  }, [open])

  const runnerLive = selected?.runner?.live === true
  const label = selected?.title ?? (error !== '' ? tr("工作区不可用") : tr("选择工作区"))

  return (
    <div className="wf-ws" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`wf-ws__button${error !== '' ? ' wf-ws__button--error' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={
          error !== ''
            ? tr('工作区不可用：{error}', { error })
            : `${selected?.path ?? ''}\n${tr('子智能体节点在该工作区的运行会话下执行')}`
        }
        onClick={toggleMenu}
      >
        <FolderIcon />
        <span className="wf-ws__label">{label}</span>
        {runnerLive && <span className="wf-ws__dot" aria-label={tr("运行会话已就绪")} />}
        <ChevronIcon />
      </button>

      {open && menuPos !== null &&
        createPortal(
          <div
            ref={menuRef}
            className="wf-ws__menu wf-ws__menu--portal"
            role="listbox"
            aria-label={tr("执行工作区")}
            style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
          >
            {error !== '' && <div className="wf-ws__error">{error}</div>}
            {options.length === 0 && <div className="wf-ws__empty">{tr("还没有工作区，先在侧边栏添加一个。")}</div>}
            {options.map((option) => {
              const active = option.id === value
              const live = option.runner?.live === true
              const archived = option.runner?.visible === false
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`wf-ws__row${active ? ' wf-ws__row--active' : ''}`}
                  onClick={() => {
                    onChange(option.id, option.title)
                    closeMenu()
                  }}
                >
                  <span className="wf-ws__rowCheck">{active ? <CheckIcon /> : null}</span>
                  <span className="wf-ws__rowText">
                    <span className="wf-ws__rowTitle">
                      {option.title}
                      {option.isDefault === true && <span className="wf-ws__badge">{tr("默认")}</span>}
                    </span>
                    <span className="wf-ws__rowPath">{option.path ?? tr("（未知路径）")}</span>
                  </span>
                  <span className={`wf-ws__rowState${live ? ' wf-ws__rowState--live' : ''}`}>
                    {live ? tr("运行会话已就绪") : archived ? tr("会话已归档") : tr("首次运行将创建会话")}
                  </span>
                </button>
              )
            })}
          </div>,
          overlayHost(),
        )}
    </div>
  )
}
