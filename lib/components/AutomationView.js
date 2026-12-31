import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Automation page: scheduled tasks / listeners (embedded ScheduleBoard) and the
 * read-only legacy run history tab.
 *
 * @module components/AutomationView
 */
import { useState } from 'react';
import { ScheduleBoard } from './ScheduleBoard.js';
import { OldRunsView } from './OldRunsView.js';
export function AutomationView() {
    const [tab, setTab] = useState('monitor');
    return (_jsxs("div", { className: "wf-apppage wf-automation", children: [_jsxs("div", { className: "wf-automation__tabs", children: [_jsx("button", { className: `wf-task__tab${tab === 'monitor' ? ' wf-task__tab--active' : ''}`, onClick: () => setTab('monitor'), children: "\u5B9A\u65F6\u4E0E\u76D1\u542C" }), _jsx("button", { className: `wf-task__tab${tab === 'old-runs' ? ' wf-task__tab--active' : ''}`, onClick: () => setTab('old-runs'), children: "\u65E7\u8FD0\u884C\u8BB0\u5F55" })] }), _jsx("div", { className: "wf-automation__body", children: tab === 'monitor' ? _jsx(ScheduleBoard, { embedded: true }) : _jsx(OldRunsView, {}) })] }));
}
