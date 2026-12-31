/**
 * Automation page: scheduled tasks / listeners (embedded ScheduleBoard) and the
 * read-only legacy run history tab.
 *
 * @module components/AutomationView
 */
import { useState } from 'react'
import { ScheduleBoard } from './ScheduleBoard.js'
import { OldRunsView } from './OldRunsView.js'

export function AutomationView() {
  const [tab, setTab] = useState<'monitor' | 'old-runs'>('monitor')
  return (
    <div className="wf-apppage wf-automation">
      <div className="wf-automation__tabs">
        <button
          className={`wf-task__tab${tab === 'monitor' ? ' wf-task__tab--active' : ''}`}
          onClick={() => setTab('monitor')}
        >
          定时与监听
        </button>
        <button
          className={`wf-task__tab${tab === 'old-runs' ? ' wf-task__tab--active' : ''}`}
          onClick={() => setTab('old-runs')}
        >
          旧运行记录
        </button>
      </div>
      <div className="wf-automation__body">
        {tab === 'monitor' ? <ScheduleBoard embedded /> : <OldRunsView />}
      </div>
    </div>
  )
}
