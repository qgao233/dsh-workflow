import { tr } from '../i18n/index.js'
/**
 * Expanded code editor — a window inside the workflow page.
 *
 * Mounted through `overlayHost()` (see components/overlayHost.ts), so expanding
 * the editor fills the workflow surface while the DSH shell around it stays
 * visible, instead of covering the whole application window.
 *
 * @module components/CodeEditorModal
 */

import { createPortal } from 'react-dom'
import { CodeEditor } from './CodeEditor.js'
import { overlayHost } from './overlayHost.js'

export function CodeEditorModal({
  value,
  onChange,
  language,
  onClose,
}: {
  value: string
  onChange: (v: string) => void
  language: string
  onClose: () => void
}) {
  return createPortal(
    // Colours come from the theme tokens resolved on `.wf-panel`, so the window
    // carries no palette of its own and follows the host theme.
    <div
      className="wf-editor-modal"
      role="dialog"
      aria-labelledby="wf-editor-modal-title"
    >
      <div className="wf-editor-modal__head">
        <div className="wf-editor-modal__heading">
          <span id="wf-editor-modal-title" className="wf-editor-modal__title">{tr("代码编辑器")}</span>
          <span className="wf-editor-modal__language">ESM JS</span>
        </div>
        <button
          type="button"
          className="wf-editor-modal__collapse"
          onClick={onClose}
          title={tr("收起编辑器")}
          aria-label={tr("收起全屏代码编辑器")}
        >
          <svg className="wf-icon-image" viewBox="0 0 512 512" fill="currentColor" aria-hidden="true" focusable="false">
            <path d="M200 288H88c-21.4 0-32.1 25.8-17 41l32.9 31-99.2 99.3c-6.2 6.2-6.2 16.4 0 22.6l25.4 25.4c6.2 6.2 16.4 6.2 22.6 0L152 408l31.1 33c15.1 15.1 40.9 4.4 40.9-17V312c0-13.3-10.7-24-24-24zm112-64h112c21.4 0 32.1-25.9 17-41l-33-31 99.3-99.3c6.2-6.2 6.2-16.4 0-22.6L481.9 4.7c-6.2-6.2-16.4-6.2-22.6 0L360 104l-31.1-33C313.8 55.9 288 66.6 288 88v112c0 13.3 10.7 24 24 24zm96 136l33-31.1c15.1-15.1 4.4-40.9-17-40.9H312c-13.3 0-24 10.7-24 24v112c0 21.4 25.9 32.1 41 17l31-32.9 99.3 99.3c6.2 6.2 16.4 6.2 22.6 0l25.4-25.4c6.2-6.2 6.2-16.4 0-22.6L408 360zM183 71.1L152 104 52.7 4.7c-6.2-6.2-16.4-6.2-22.6 0L4.7 30.1c-6.2 6.2-6.2 16.4 0 22.6L104 152l-33 31.1C55.9 198.2 66.6 224 88 224h112c13.3 0 24-10.7 24-24V88c0-21.3-25.9-32-41-16.9z" />
          </svg>
        </button>
      </div>
      <div className="wf-editor-modal__body">
        <CodeEditor value={value} onChange={onChange} language={language} />
      </div>
    </div>,
    overlayHost(),
  )
}
