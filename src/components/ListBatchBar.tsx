import { tr } from '../i18n/index.js'
/** Batch action bar shown above a list while multi-select mode is active. */
import type { ReactNode } from 'react'

export function ListBatchBar({
  totalOnPage,
  selectedCount,
  allOnPageSelected,
  onToggleAll,
  onExit,
  children,
}: {
  totalOnPage: number
  selectedCount: number
  allOnPageSelected: boolean
  onToggleAll: () => void
  onExit: () => void
  children?: ReactNode
}) {
  return (
    <div className="wf-batch-bar">
      <label className="wf-batch-bar__check">
        <input
          type="checkbox"
          checked={totalOnPage > 0 && allOnPageSelected}
          disabled={totalOnPage === 0}
          onChange={onToggleAll}
        />
        <span>{tr("全选本页")}</span>
      </label>
      <span className="wf-batch-bar__count">{tr("已选")} {selectedCount} {tr("项")}</span>
      <div className="wf-batch-bar__actions">
        {children}
        <button type="button" className="wf-btn wf-btn--xs" onClick={onExit}>
          {tr("退出选择")}</button>
      </div>
    </div>
  )
}
