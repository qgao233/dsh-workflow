import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
/**
 * Application shell: top bar (product name, global workspace selector, help),
 * left navigation (工作流 / 实例 / 自动化 / 预设) and the active page.
 *
 * Still mounted from the single DSH sidebar entry. Navigation state lives in
 * `store/app.ts` and persists across panel reloads.
 *
 * @module components/AppShell
 */
import { useEffect, useState } from 'react';
import { useCanvasStore } from '../store/canvas.js';
import { useWorkspaceStore } from '../store/workspaces.js';
import { useAppStore } from '../store/app.js';
import { Canvas } from './Canvas.js';
import { WorkflowListView } from './WorkflowListView.js';
import { InstanceListView } from './InstanceListView.js';
import { InstanceDetailView } from './InstanceDetailView.js';
import { AutomationView } from './AutomationView.js';
import { RunsView } from './RunsView.js';
import { HelpDoc } from './HelpDoc.js';
import { DialogHost } from './Dialog.js';
import { WorkspacePicker } from './WorkspacePicker.js';
import { loadWorkflowFile } from './WorkflowLibrary.js';
import { IconAutomation, IconChevronLeft, IconChevronRight, IconHelp, IconInstances, IconRuns, IconSettings, IconWorkflows, } from './FluentIcons.js';
const NAV_ITEMS = [
    { key: 'workflows', get label() { return tr("工作流"); }, Icon: IconWorkflows },
    { key: 'instances', get label() { return tr("实例"); }, Icon: IconInstances },
    { key: 'automation', get label() { return tr("自动化"); }, Icon: IconAutomation },
    { key: 'runs', get label() { return tr("运行记录"); }, Icon: IconRuns },
    { key: 'presets', get label() { return tr("预设"); }, Icon: IconSettings },
];
export function AppShell({ onExit }) {
    const view = useAppStore((s) => s.view);
    const workflowPane = useAppStore((s) => s.workflowPane);
    const instanceId = useAppStore((s) => s.instanceId);
    const navCollapsed = useAppStore((s) => s.navCollapsed);
    const setNavCollapsed = useAppStore((s) => s.setNavCollapsed);
    const openWorkflowList = useAppStore((s) => s.openWorkflowList);
    const setView = useAppStore((s) => s.setView);
    const openInstance = useAppStore((s) => s.openInstance);
    const executionWorkspaceId = useCanvasStore((s) => s.executionWorkspaceId);
    const setExecutionWorkspace = useCanvasStore((s) => s.setExecutionWorkspace);
    const workspaces = useWorkspaceStore((s) => s.options);
    const workspaceError = useWorkspaceStore((s) => s.error);
    const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);
    const [showHelp, setShowHelp] = useState(false);
    // Workspaces are where Agent nodes / sessions execute. The plugin-owned
    // default workspace (created/registered on the host) is selected by default.
    useEffect(() => {
        void fetchWorkspaces();
    }, [fetchWorkspaces]);
    // Restore the last opened designer workflow after a reload.
    useEffect(() => {
        const app = useAppStore.getState();
        if (app.view !== 'workflows' || app.workflowPane !== 'designer' || app.workflowId === null)
            return;
        if (useCanvasStore.getState().workflowId === app.workflowId)
            return;
        void loadWorkflowFile(app.workflowId).catch(() => {
            useAppStore.getState().openWorkflowList();
        });
    }, []);
    const clickNav = (key) => {
        if (key === 'workflows')
            openWorkflowList();
        else if (key === 'instances')
            openInstance(null);
        else
            setView(key);
    };
    return (_jsxs("div", { className: "wf-shell wf-app", children: [_jsxs("header", { className: "wf-appbar", children: [_jsx("div", { className: "wf-appbar__brand", children: _jsx("span", { className: "wf-appbar__label", children: tr("默认全局工作区") }) }), _jsx("div", { className: "wf-appbar__center", children: _jsx(WorkspacePicker, { options: workspaces, value: executionWorkspaceId, error: workspaceError, onChange: setExecutionWorkspace }) }), _jsx("div", { className: "wf-appbar__actions", children: _jsx("button", { className: "wf-help-btn", onClick: () => setShowHelp(true), title: tr("使用文档"), "aria-label": tr("使用文档"), children: _jsx(IconHelp, { size: 18 }) }) })] }), _jsxs("div", { className: "wf-appbody", children: [_jsxs("nav", { className: navCollapsed ? 'wf-appnav wf-appnav--collapsed' : 'wf-appnav', "aria-label": tr("主导航"), children: [_jsxs("button", { className: "wf-appnav__toggle", onClick: () => setNavCollapsed(!navCollapsed), title: navCollapsed ? tr("展开导航") : tr("折叠导航"), "aria-label": tr("折叠导航"), children: [navCollapsed ? _jsx(IconChevronRight, { size: 18 }) : _jsx(IconChevronLeft, { size: 18 }), !navCollapsed && _jsx("span", { className: "wf-appnav__label", children: tr("收起导航") })] }), NAV_ITEMS.map((item) => (_jsxs("button", { className: view === item.key ? 'wf-appnav__item wf-appnav__item--active' : 'wf-appnav__item', onClick: () => clickNav(item.key), title: item.label, children: [_jsx("span", { className: "wf-appnav__icon", "aria-hidden": "true", children: _jsx(item.Icon, { size: 18 }) }), !navCollapsed && _jsx("span", { className: "wf-appnav__label", children: item.label })] }, item.key)))] }), _jsxs("main", { className: "wf-appmain", children: [view === 'workflows' &&
                                (workflowPane === 'designer' ? (_jsx(Canvas, { onExitNodeMode: onExit })) : (_jsx(WorkflowListView, {}))), view === 'instances' && (instanceId !== null ? _jsx(InstanceDetailView, {}) : _jsx(InstanceListView, {})), view === 'automation' && _jsx(AutomationView, {}), view === 'runs' && _jsx(RunsView, {}), view === 'presets' && (_jsxs("div", { className: "wf-apppage", children: [_jsx("div", { className: "wf-apppage__head", children: _jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: tr("预设与模板") }), _jsx("div", { className: "wf-apppage__sub", children: tr("预设、模板库与默认项管理将在后续阶段提供") })] }) }), _jsx("div", { className: "wf-appempty", children: tr("当前阶段暂未开放预设编辑") })] }))] })] }), showHelp && _jsx(HelpDoc, { onClose: () => setShowHelp(false) }), _jsx(DialogHost, {})] }));
}
