import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { tr } from '../i18n/index.js';
import { fetchPresetCatalog } from './presetClient.js';
import { PresetOverridesEditor } from './PresetOverridesEditor.js';
import { ResourceListEditor } from './ResourceListEditor.js';
import { useCanvasStore } from '../store/canvas.js';
import { upstreamChatCandidates } from '../reviewCatalog.js';
import { loadAgentModels } from '../nodes/nodeFields.js';
const DEFAULT_CRITERIA = {
    correctness: true,
    tests: true,
    deployability: true,
    blueprintConformance: true,
};
const CRITERIA = [
    { key: 'correctness', get label() { return tr("正确性"); } },
    { key: 'tests', get label() { return tr("测试"); } },
    { key: 'deployability', get label() { return tr("可部署性"); } },
    { key: 'blueprintConformance', get label() { return tr("蓝图一致性"); } },
];
function Field({ label, children, hint }) {
    return (_jsxs("label", { className: "wf-preset-field", children: [_jsx("span", { className: "wf-preset-field__label", children: label }), children, hint !== undefined && hint !== '' && _jsx("span", { className: "wf-muted wf-preset-field__desc", children: hint })] }));
}
function StageInfo({ stage }) {
    return (_jsxs("div", { className: "wf-stage-info", children: [_jsxs("div", { children: [_jsx("strong", { children: stage.label }), " \u00B7 ", stage.role, stage.optional === true ? ` · ${tr("可选阶段")}` : ''] }), stage.artifacts.length > 0 && (_jsxs("div", { className: "wf-muted", children: [tr("产物"), "\uFF1A", stage.artifacts.map((art) => `${art.fileName}${art.required ? `（${tr("必需")}）` : ''}`).join('、')] })), stage.checklist.length > 0 && (_jsxs("details", { children: [_jsxs("summary", { children: [tr("完成自检清单"), "\uFF08", stage.checklist.length, "\uFF09"] }), _jsx("ol", { className: "wf-stage-info__list", children: stage.checklist.map((item, index) => _jsx("li", { children: item }, index)) })] })), stage.evidenceRequired === true && _jsx("div", { className: "wf-muted", children: tr("需要交付证据块") }), stage.rework?.maxRounds !== undefined && (_jsxs("div", { className: "wf-muted", children: [tr("阶段默认最大返工轮数"), "\uFF1A", stage.rework.maxRounds] }))] }));
}
export function ReviewGateConfigPanel({ node, onChange, }) {
    const data = node.data;
    const [presets, setPresets] = useState([]);
    const [error, setError] = useState('');
    const [models, setModels] = useState([]);
    const nodes = useCanvasStore((state) => state.nodes);
    const edges = useCanvasStore((state) => state.edges);
    useEffect(() => {
        let cancelled = false;
        void fetchPresetCatalog()
            .then((result) => {
            if (!cancelled) {
                setPresets(result.presets);
                setError('');
            }
        })
            .catch((err) => {
            if (!cancelled)
                setError(err instanceof Error ? err.message : String(err));
        });
        return () => {
            cancelled = true;
        };
    }, []);
    useEffect(() => {
        if (data.kind !== 'review')
            return;
        let cancelled = false;
        void loadAgentModels().then((list) => {
            if (!cancelled)
                setModels(list);
        });
        return () => {
            cancelled = true;
        };
    }, [data.kind]);
    if (error !== '')
        return _jsxs("div", { className: "wf-muted", children: [tr("预设加载失败"), "\uFF1A", error] });
    if (presets.length === 0)
        return _jsx("div", { className: "wf-muted", children: tr("正在加载预设…") });
    const preset = presets.find((item) => item.id === (data.presetId ?? 'developer-mode')) ?? presets[0];
    const stages = preset.defaults.stages ?? [];
    const stage = stages.find((item) => item.key === data.stageKey);
    const criteria = { ...DEFAULT_CRITERIA, ...(data.criteria ?? {}) };
    const resources = data.resources ?? [];
    const candidates = upstreamChatCandidates({
        nodes: nodes.map((item) => ({ id: item.id, data: { kind: item.data?.kind, label: item.data?.label } })),
        edges: edges.map((edge) => ({ source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle ?? undefined })),
    }, node.id);
    const currentRevert = data.revertTargetNodeId ?? '';
    const importPresetResources = () => {
        const next = [...resources];
        for (const def of (preset.defaults.defaultResources ?? [])) {
            if (!next.some((item) => item.key === def.key))
                next.push({ ...def });
        }
        onChange({ resources: next });
    };
    return (_jsxs("div", { className: "wf-config-panel", children: [_jsxs("section", { className: "wf-config-panel__section", children: [_jsx("h4", { children: tr("预设与阶段") }), _jsx(Field, { label: tr("预设"), children: _jsx("select", { className: "wf-select", value: preset.id, onChange: (e) => {
                                const next = e.target.value;
                                const nextPreset = presets.find((item) => item.id === next);
                                const stillExists = (nextPreset?.defaults.stages ?? []).some((item) => item.key === data.stageKey);
                                onChange({ presetId: next, ...(stillExists ? {} : { stageKey: undefined }) });
                            }, children: presets.map((item) => (_jsxs("option", { value: item.id, children: [item.name, "\uFF08", item.id, "\uFF09"] }, item.id))) }) }), _jsx(Field, { label: tr("阶段（stageKey）"), hint: tr("阶段目录来自所选预设；内置流程节点通过 stageKey 引用，不内嵌阶段提示词。"), children: _jsxs("select", { className: "wf-select", value: data.stageKey ?? '', onChange: (e) => onChange({ stageKey: e.target.value === '' ? undefined : e.target.value }), children: [_jsx("option", { value: "", children: tr("不使用阶段") }), stages.map((item) => (_jsxs("option", { value: item.key, children: [item.label, "\uFF08", item.key, "\uFF09"] }, item.key)))] }) }), stage !== undefined && _jsx(StageInfo, { stage: stage }), data.kind === 'chat' && (_jsx(Field, { label: tr("场景"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: data.scene ?? '', placeholder: "software-engineering", onChange: (e) => onChange({ scene: e.target.value }) }) }))] }), _jsxs("section", { className: "wf-config-panel__section", children: [_jsx("h4", { children: tr("预设默认项") }), _jsx("div", { className: "wf-muted wf-config-panel__hint", children: tr("按预设声明动态渲染；未修改的项保持继承。提示词、skills、tools 与阶段提示词通过派生预设应用到新建会话。") }), _jsx(PresetOverridesEditor, { preset: preset, value: data.presetOverrides, onChange: (next) => onChange({ presetOverrides: Object.keys(next).length === 0 ? undefined : next }) })] }), data.kind === 'review' && (_jsxs("section", { className: "wf-config-panel__section", children: [_jsx("h4", { children: tr("审批配置") }), _jsx(Field, { label: tr("模型"), children: _jsxs("select", { className: "wf-select", value: data.model ?? '', onChange: (e) => onChange({ model: e.target.value }), children: [_jsx("option", { value: "", children: tr("官方默认（继承）") }), data.model !== undefined && data.model !== '' && !models.some((item) => `${item.provider}|${item.id}` === data.model) && (_jsx("option", { value: data.model, children: data.model })), models.map((item) => (_jsxs("option", { value: `${item.provider}|${item.id}`, children: [item.name, "\uFF08", item.provider, "\uFF09"] }, `${item.provider}|${item.id}`)))] }) }), _jsx(Field, { label: tr("评审提示词"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 5, value: data.prompt ?? '', onChange: (e) => onChange({ prompt: e.target.value }) }) }), _jsxs("div", { className: "wf-form-grid", children: [_jsx(Field, { label: tr("运行超时（秒）"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: data.timeout ?? '', placeholder: "120", onChange: (e) => onChange({ timeout: e.target.value }) }) }), _jsx(Field, { label: tr("失败时行为"), children: _jsxs("select", { className: "wf-select", value: data.onError ?? 'stop', onChange: (e) => onChange({ onError: e.target.value }), children: [_jsx("option", { value: "stop", children: tr("停止分支") }), _jsx("option", { value: "continue", children: tr("继续用空值") })] }) }), _jsx(Field, { label: tr("失败重试次数（0~5）"), children: _jsx("input", { className: "wf-input wf-preset-field__control", type: "number", value: data.retries ?? '', placeholder: "0", onChange: (e) => onChange({ retries: e.target.value }) }) }), _jsx(Field, { label: tr("重试间隔（毫秒，0~10000）"), children: _jsx("input", { className: "wf-input wf-preset-field__control", type: "number", value: data.retryDelayMs ?? '', placeholder: "0", onChange: (e) => onChange({ retryDelayMs: e.target.value }) }) }), _jsx(Field, { label: tr("最大返工轮数"), hint: tr("留空则采用阶段目录的 rework.maxRounds；0 表示不限制。"), children: _jsx("input", { className: "wf-input wf-preset-field__control", type: "number", min: 0, value: data.maxRounds ?? '', placeholder: stage?.rework?.maxRounds !== undefined ? String(stage.rework.maxRounds) : '0', onChange: (e) => onChange({ maxRounds: e.target.value === '' ? undefined : e.target.value }) }) })] }), _jsx(Field, { label: tr("打回目标节点"), hint: tr("仅可回退到当前审批节点可达的上游对话节点；留空自动选择最近的直接上游对话节点。"), children: _jsxs("select", { className: "wf-select", value: currentRevert, onChange: (e) => onChange({ revertTargetNodeId: e.target.value === '' ? null : e.target.value }), children: [_jsx("option", { value: "", children: tr("自动（直接上游对话节点）") }), candidates.map((item) => (_jsxs("option", { value: item.id, children: [item.label, "\uFF08", tr("距 {distance} 跳", { distance: item.distance }), "\uFF09"] }, item.id))), currentRevert !== '' && !candidates.some((item) => item.id === currentRevert) && (_jsxs("option", { value: currentRevert, children: [tr("当前值"), "\uFF1A", currentRevert, "\uFF08", tr("不可达"), "\uFF09"] }))] }) }), _jsx(Field, { label: tr("结构化配置"), children: _jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: data.useStructuredConfig === true, onChange: (e) => {
                                        const enabled = e.target.checked;
                                        onChange(enabled
                                            ? {
                                                useStructuredConfig: true,
                                                criteria: { ...DEFAULT_CRITERIA, ...(data.criteria ?? {}) },
                                                resources: data.resources ?? [],
                                            }
                                            : { useStructuredConfig: false });
                                    } }), _jsx("span", { children: tr("使用结构化标准与资源要求") })] }) }), data.useStructuredConfig === true && (_jsxs("div", { className: "wf-structured-config", children: [_jsx("div", { className: "wf-preset-field__checks", children: CRITERIA.map((item) => (_jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: criteria[item.key] === true, onChange: (e) => onChange({ criteria: { ...criteria, [item.key]: e.target.checked } }) }), _jsx("span", { children: item.label })] }, item.key))) }), _jsxs("div", { className: "wf-preset-field__subhead", children: [tr("资源要求清单"), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", onClick: importPresetResources, children: tr("从预设默认资源导入") })] }), _jsx(ResourceListEditor, { value: resources, onChange: (next) => onChange({ resources: next }) }), _jsx("div", { className: "wf-muted wf-config-panel__hint", children: tr("上游蓝图在运行时才存在：审批节点工作台会默认以其 resources 为要求清单，也可在这里导入预设默认资源。") })] }))] }))] }));
}
