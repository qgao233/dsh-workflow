import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { tr } from '../i18n/index.js';
import { fetchPresetCatalog, resetPreset, savePreset } from './presetClient.js';
import { ResourceListEditor } from './ResourceListEditor.js';
import { dialogConfirm } from './Dialog.js';
function clone(value) {
    return JSON.parse(JSON.stringify(value));
}
function linesOf(value) {
    return (value ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
}
function uniqueId(prefix, existing) {
    let index = 1;
    while (existing.includes(`${prefix}-${index}`))
        index += 1;
    return `${prefix}-${index}`;
}
function emptyTemplate(id) {
    return {
        id,
        name: tr("新模板"),
        description: '',
        version: 1,
        ends: [{ id: 'web', role: 'frontend', framework: '', language: '', toolchain: [] }],
        resources: [],
    };
}
function emptyEndOption(id) {
    return { id, role: 'other', framework: '', language: '', toolchain: [], resources: [] };
}
function emptyStage(key) {
    return {
        key,
        label: tr("新阶段"),
        role: '',
        activation: 'always',
        prompt: '',
        artifacts: [],
        checklist: [],
        evidenceRequired: false,
        rework: { maxRounds: 2 },
    };
}
function CheckList({ allowed, value, onChange, }) {
    const selected = new Set(value ?? []);
    return (_jsx("div", { className: "wf-preset-field__checks", children: allowed.map((item) => (_jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: selected.has(item), onChange: (e) => {
                        const next = new Set(selected);
                        if (e.target.checked)
                            next.add(item);
                        else
                            next.delete(item);
                        onChange(allowed.filter((candidate) => next.has(candidate)));
                    } }), _jsx("span", { children: item })] }, item))) }));
}
function TextField({ label, children, hint }) {
    return (_jsxs("label", { className: "wf-preset-field", children: [_jsx("span", { className: "wf-preset-field__label", children: label }), children, hint !== undefined && hint !== '' && _jsx("span", { className: "wf-muted wf-preset-field__desc", children: hint })] }));
}
function DefaultsEditor({ preset, defaults, templates, endOptions, onChange, }) {
    const allowedOf = (key) => preset.overridable.find((field) => field.key === key)?.allowedValues ?? [];
    return (_jsxs("div", { className: "wf-preset-editor-list", children: [_jsx(TextField, { label: tr("系统提示词"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 6, value: defaults.systemPrompt ?? '', onChange: (e) => onChange({ systemPrompt: e.target.value }) }) }), _jsx(TextField, { label: tr("追加提示词"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 3, value: defaults.promptAppend ?? '', onChange: (e) => onChange({ promptAppend: e.target.value }) }) }), _jsx(TextField, { label: tr("蓝图选择规则"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 4, value: defaults.selectionRules ?? '', onChange: (e) => onChange({ selectionRules: e.target.value }) }) }), _jsx(TextField, { label: tr("Skills"), hint: tr("只能从预设内置 skills 中选择/移除。"), children: _jsx(CheckList, { allowed: allowedOf('skills'), value: defaults.skills ?? [], onChange: (next) => onChange({ skills: next }) }) }), _jsx(TextField, { label: tr("Tools"), hint: tr("只能从预设内置工具名单中选择/移除。"), children: _jsx(CheckList, { allowed: allowedOf('tools'), value: defaults.tools ?? [], onChange: (next) => onChange({ tools: next }) }) }), _jsx(TextField, { label: tr("可用模板"), children: _jsx(CheckList, { allowed: templates.map((item) => item.id), value: defaults.defaultTemplateIds ?? [], onChange: (next) => onChange({ defaultTemplateIds: next }) }) }), _jsx(TextField, { label: tr("可用端选项"), children: _jsx(CheckList, { allowed: endOptions.map((item) => item.id), value: defaults.endOptionIds ?? [], onChange: (next) => onChange({ endOptionIds: next }) }) }), _jsx(TextField, { label: tr("默认资源要求"), children: _jsx(ResourceListEditor, { value: (defaults.defaultResources ?? []), onChange: (next) => onChange({ defaultResources: next }) }) })] }));
}
export function PresetsView() {
    const [draft, setDraft] = useState(null);
    const [original, setOriginal] = useState(null);
    const [diagnostics, setDiagnostics] = useState([]);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [tab, setTab] = useState('defaults');
    const load = async (force = true) => {
        try {
            const catalog = await fetchPresetCatalog(force);
            const preset = catalog.presets.find((item) => item.id === 'developer-mode') ?? catalog.presets[0];
            if (preset === undefined) {
                setError(tr("没有可用预设"));
                return;
            }
            setDraft(clone(preset));
            setOriginal(clone(preset));
            setDiagnostics(catalog.diagnostics);
            setError('');
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    useEffect(() => {
        void load();
    }, []);
    const dirty = useMemo(() => draft !== null && original !== null && JSON.stringify(draft) !== JSON.stringify(original), [draft, original]);
    if (draft === null) {
        return (_jsxs("div", { className: "wf-apppage", children: [_jsx("div", { className: "wf-apppage__head", children: _jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: tr("预设与模板") }), _jsx("div", { className: "wf-apppage__sub", children: tr("正在加载预设…") })] }) }), error !== '' && _jsx("div", { className: "wf-apperror", children: error })] }));
    }
    const defaults = draft.defaults;
    const patchDefaults = (patch) => {
        setDraft((current) => (current === null ? current : { ...current, defaults: { ...current.defaults, ...patch } }));
    };
    const patch = (next) => {
        setDraft((current) => (current === null ? current : { ...current, ...next }));
    };
    const templates = draft.templates ?? [];
    const endOptions = draft.endOptions ?? [];
    const stages = defaults.stages ?? [];
    const commonPolicies = defaults.commonPolicies ?? [];
    const modePolicy = defaults.modePolicy ?? {};
    const save = async () => {
        setBusy(true);
        setMessage('');
        setError('');
        try {
            let confirmAllowCustomTemplate = false;
            if (draft.allowCustomTemplate !== (original?.allowCustomTemplate ?? false)) {
                const enabled = draft.allowCustomTemplate;
                const ok = await dialogConfirm(enabled ? tr("开启自定义方案？") : tr("关闭自定义方案？"), {
                    detail: enabled
                        ? tr("开启后允许 source=custom 的蓝图，审批节点需要额外确认；已有实例按快照运行。")
                        : tr("关闭后新提交的自定义蓝图会被拒绝，只能使用预设模板与端选项池。"),
                    confirmText: tr("确认修改"),
                    danger: !enabled,
                });
                if (!ok) {
                    setBusy(false);
                    return;
                }
                confirmAllowCustomTemplate = true;
            }
            const edit = {
                allowCustomTemplate: draft.allowCustomTemplate,
                defaults: {
                    systemPrompt: defaults.systemPrompt,
                    promptAppend: defaults.promptAppend,
                    skills: defaults.skills,
                    tools: defaults.tools,
                    defaultTemplateIds: defaults.defaultTemplateIds,
                    endOptionIds: defaults.endOptionIds,
                    defaultResources: defaults.defaultResources,
                    selectionRules: defaults.selectionRules,
                    stagePromptOverrides: defaults.stagePromptOverrides ?? {},
                },
                templates,
                endOptions,
                stages,
                commonPolicies,
                modePolicy,
            };
            const result = await savePreset(draft.id, edit, { confirmAllowCustomTemplate });
            if (!result.ok) {
                setError(result.error);
                return;
            }
            setMessage(tr("预设已保存"));
            await load(true);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    const reset = async () => {
        const ok = await dialogConfirm(tr("恢复内置预设默认？"), {
            detail: tr("会清除 presets.json 中对 developer-mode 的全部修改（包括自定义方案开关）。"),
            confirmText: tr("恢复默认"),
            danger: true,
        });
        if (!ok)
            return;
        setBusy(true);
        setError('');
        try {
            const result = await resetPreset(draft.id);
            if (!result.ok) {
                setError(result.error);
                return;
            }
            setMessage(tr("已恢复内置默认"));
            await load(true);
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { className: "wf-apppage wf-presets-page", children: [_jsxs("div", { className: "wf-apppage__head", children: [_jsxs("div", { children: [_jsx("h1", { className: "wf-apppage__title", children: tr("预设与模板") }), _jsxs("div", { className: "wf-apppage__sub", children: [draft.name, "\uFF08", draft.id, "\uFF09\u00B7 v", draft.version, " \u00B7 ", tr("预设级修改保存在 presets.json，节点级修改在节点 Inspector 的「预设默认项」中完成，二者互不覆盖。")] })] }), _jsxs("div", { className: "wf-apppage__actions", children: [dirty && _jsx("span", { className: "wf-badge wf-badge--warn", children: tr("有未保存修改") }), _jsx("button", { className: "wf-btn", disabled: busy, onClick: () => void reset(), children: tr("恢复内置默认") }), _jsx("button", { className: "wf-btn wf-btn--primary", disabled: busy || !dirty, onClick: () => void save(), children: busy ? tr("保存中…") : tr("保存预设") })] })] }), error !== '' && _jsx("div", { className: "wf-apperror", children: error }), message !== '' && _jsx("div", { className: "wf-appok", children: message }), diagnostics.length > 0 && (_jsxs("div", { className: "wf-muted", children: [tr("预设诊断"), "\uFF1A", diagnostics.join("；")] })), _jsxs("section", { className: "wf-preset-card", children: [_jsx("h3", { children: tr("安全开关") }), _jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: draft.allowCustomTemplate, onChange: (e) => patch({ allowCustomTemplate: e.target.checked }) }), _jsx("span", { children: tr("允许自定义方案（allowCustomTemplate）") })] }), _jsx("div", { className: "wf-muted", children: tr("默认关闭且节点不可覆盖。关闭时只接受预设模板/端选项池范围内的蓝图；开启后允许 source=custom，审批节点需要额外确认。修改需再次确认。") })] }), _jsx("div", { className: "wf-tabs", children: [
                    ['defaults', tr("默认项")],
                    ['templates', tr("模板库")],
                    ['endOptions', tr("端选项池")],
                    ['stages', tr("阶段目录")],
                    ['policies', tr("公共约束与档位")],
                ].map(([key, label]) => (_jsx("button", { className: tab === key ? 'wf-tab is-active' : 'wf-tab', onClick: () => setTab(key), children: label }, key))) }), tab === 'defaults' && (_jsxs("section", { className: "wf-preset-card", children: [_jsx("h3", { children: tr("默认项") }), _jsx(DefaultsEditor, { preset: original ?? draft, defaults: defaults, templates: templates, endOptions: endOptions, onChange: patchDefaults })] })), tab === 'templates' && (_jsxs("section", { className: "wf-preset-card", children: [_jsx("h3", { children: tr("模板库") }), templates.map((template, index) => (_jsxs("div", { className: "wf-preset-item", children: [_jsxs("div", { className: "wf-preset-item__head", children: [_jsx("strong", { children: template.id || tr("（未命名模板）") }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => {
                                            const nextTemplates = templates.filter((_, i) => i !== index);
                                            patch({
                                                templates: nextTemplates,
                                                defaults: {
                                                    ...defaults,
                                                    defaultTemplateIds: (defaults.defaultTemplateIds ?? []).filter((id) => nextTemplates.some((item) => item.id === id)),
                                                },
                                            });
                                        }, children: tr("删除模板") })] }), _jsxs("div", { className: "wf-form-grid", children: [_jsx(TextField, { label: "ID", children: _jsx("input", { className: "wf-input wf-preset-field__control", value: template.id, onChange: (e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, id: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("名称"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: template.name, onChange: (e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("版本"), children: _jsx("input", { className: "wf-input wf-preset-field__control", type: "number", value: template.version, onChange: (e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, version: Number(e.target.value) || 1 } : item)) }) }) })] }), _jsx(TextField, { label: tr("说明"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: template.description ?? '', onChange: (e) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, description: e.target.value } : item)) }) }) }), _jsxs("div", { className: "wf-preset-item__subhead", children: [tr("端"), _jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => patch({
                                            templates: templates.map((item, i) => i === index
                                                ? { ...item, ends: [...item.ends, { id: '', role: 'other', framework: '', language: '', toolchain: [] }] }
                                                : item),
                                        }), children: tr("添加端") })] }), template.ends.map((end, endIndex) => (_jsxs("div", { className: "wf-preset-row", children: [_jsx("input", { className: "wf-input", placeholder: tr("端 ID"), value: end.id, onChange: (e) => patch({
                                            templates: templates.map((item, i) => i === index
                                                ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, id: e.target.value } : entry)) }
                                                : item),
                                        }) }), _jsx("select", { className: "wf-select", value: end.role, onChange: (e) => patch({
                                            templates: templates.map((item, i) => i === index
                                                ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, role: e.target.value } : entry)) }
                                                : item),
                                        }), children: ['frontend', 'backend', 'database', 'mobile', 'infra', 'other'].map((role) => (_jsx("option", { value: role, children: role }, role))) }), _jsx("input", { className: "wf-input", placeholder: tr("框架 / 技术栈"), value: end.framework, onChange: (e) => patch({
                                            templates: templates.map((item, i) => i === index
                                                ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, framework: e.target.value } : entry)) }
                                                : item),
                                        }) }), _jsx("input", { className: "wf-input", placeholder: tr("语言（可选）"), value: end.language ?? '', onChange: (e) => patch({
                                            templates: templates.map((item, i) => i === index
                                                ? { ...item, ends: item.ends.map((entry, j) => (j === endIndex ? { ...entry, language: e.target.value } : entry)) }
                                                : item),
                                        }) }), _jsx("input", { className: "wf-input", placeholder: tr("工具链（逗号分隔）"), value: (end.toolchain ?? []).join(', '), onChange: (e) => patch({
                                            templates: templates.map((item, i) => i === index
                                                ? {
                                                    ...item,
                                                    ends: item.ends.map((entry, j) => j === endIndex
                                                        ? { ...entry, toolchain: e.target.value.split(',').map((part) => part.trim()).filter(Boolean) }
                                                        : entry),
                                                }
                                                : item),
                                        }) }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => patch({
                                            templates: templates.map((item, i) => i === index ? { ...item, ends: item.ends.filter((_, j) => j !== endIndex) } : item),
                                        }), children: tr("删除") })] }, endIndex))), _jsx("div", { className: "wf-preset-item__subhead", children: tr("完整资源清单") }), _jsx(ResourceListEditor, { value: template.resources, onChange: (next) => patch({ templates: templates.map((item, i) => (i === index ? { ...item, resources: next } : item)) }) })] }, `${template.id}-${index}`))), _jsx("button", { className: "wf-btn", onClick: () => {
                            const id = uniqueId('template', templates.map((item) => item.id));
                            patch({
                                templates: [...templates, emptyTemplate(id)],
                                defaults: { ...defaults, defaultTemplateIds: [...(defaults.defaultTemplateIds ?? []), id] },
                            });
                        }, children: tr("添加模板") })] })), tab === 'endOptions' && (_jsxs("section", { className: "wf-preset-card", children: [_jsx("h3", { children: tr("端选项池") }), endOptions.map((option, index) => (_jsxs("div", { className: "wf-preset-item", children: [_jsxs("div", { className: "wf-preset-item__head", children: [_jsx("strong", { children: option.id || tr("（未命名端选项）") }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => {
                                            const next = endOptions.filter((_, i) => i !== index);
                                            patch({
                                                endOptions: next,
                                                defaults: {
                                                    ...defaults,
                                                    endOptionIds: (defaults.endOptionIds ?? []).filter((id) => next.some((item) => item.id === id)),
                                                },
                                            });
                                        }, children: tr("删除端选项") })] }), _jsxs("div", { className: "wf-form-grid", children: [_jsx(TextField, { label: "ID", children: _jsx("input", { className: "wf-input wf-preset-field__control", value: option.id, onChange: (e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, id: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("角色"), children: _jsx("select", { className: "wf-select", value: option.role, onChange: (e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, role: e.target.value } : item)) }), children: ['frontend', 'backend', 'database', 'mobile', 'infra', 'other'].map((role) => (_jsx("option", { value: role, children: role }, role))) }) }), _jsx(TextField, { label: tr("框架 / 技术栈"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: option.framework, onChange: (e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, framework: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("语言（可选）"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: option.language ?? '', onChange: (e) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, language: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("工具链（逗号分隔）"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: (option.toolchain ?? []).join(', '), onChange: (e) => patch({
                                                endOptions: endOptions.map((item, i) => i === index
                                                    ? { ...item, toolchain: e.target.value.split(',').map((part) => part.trim()).filter(Boolean) }
                                                    : item),
                                            }) }) })] }), _jsx("div", { className: "wf-preset-item__subhead", children: tr("该端资源条目（组合时合并）") }), _jsx(ResourceListEditor, { value: option.resources, onChange: (next) => patch({ endOptions: endOptions.map((item, i) => (i === index ? { ...item, resources: next } : item)) }) })] }, `${option.id}-${index}`))), _jsx("button", { className: "wf-btn", onClick: () => {
                            const id = uniqueId('end', endOptions.map((item) => item.id));
                            patch({
                                endOptions: [...endOptions, emptyEndOption(id)],
                                defaults: { ...defaults, endOptionIds: [...(defaults.endOptionIds ?? []), id] },
                            });
                        }, children: tr("添加端选项") })] })), tab === 'stages' && (_jsxs("section", { className: "wf-preset-card", children: [_jsx("h3", { children: tr("阶段目录") }), _jsx("div", { className: "wf-muted", children: tr("阶段目录由内置流程节点通过 stageKey 引用；这里维护角色、提示词、产物契约、自检清单、证据要求与返工策略。") }), stages.map((stage, index) => (_jsxs("div", { className: "wf-preset-item", children: [_jsxs("div", { className: "wf-preset-item__head", children: [_jsx("strong", { children: stage.label || stage.key || tr("（未命名阶段）") }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => {
                                            const nextStages = stages.filter((_, i) => i !== index);
                                            const overrides = { ...(defaults.stagePromptOverrides ?? {}) };
                                            delete overrides[stage.key];
                                            const nextPolicy = {};
                                            for (const [mode, keys] of Object.entries(modePolicy)) {
                                                nextPolicy[mode] = keys.filter((key) => key !== stage.key);
                                            }
                                            patch({ defaults: { ...defaults, stages: nextStages, stagePromptOverrides: overrides, modePolicy: nextPolicy } });
                                        }, children: tr("删除阶段") })] }), _jsxs("div", { className: "wf-form-grid", children: [_jsx(TextField, { label: tr("阶段 key"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: stage.key, onChange: (e) => {
                                                const nextKey = e.target.value.trim();
                                                const oldKey = stage.key;
                                                const overrides = { ...(defaults.stagePromptOverrides ?? {}) };
                                                if (oldKey in overrides && nextKey !== '') {
                                                    overrides[nextKey] = overrides[oldKey];
                                                    delete overrides[oldKey];
                                                }
                                                const nextPolicy = {};
                                                for (const [mode, keys] of Object.entries(modePolicy)) {
                                                    nextPolicy[mode] = keys.map((key) => (key === oldKey ? nextKey : key));
                                                }
                                                patch({
                                                    defaults: { ...defaults, stages: stages.map((item, i) => (i === index ? { ...item, key: nextKey } : item)), stagePromptOverrides: overrides, modePolicy: nextPolicy },
                                                });
                                            } }) }), _jsx(TextField, { label: tr("阶段名称"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: stage.label, onChange: (e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, label: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("角色"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: stage.role, onChange: (e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, role: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("激活方式"), children: _jsxs("select", { className: "wf-select", value: stage.activation ?? 'always', onChange: (e) => patchDefaults({
                                                stages: stages.map((item, i) => i === index ? { ...item, activation: e.target.value } : item),
                                            }), children: [_jsx("option", { value: "always", children: "always" }), _jsx("option", { value: "needDesign", children: "needDesign" }), _jsx("option", { value: "needScaffold", children: "needScaffold" })] }) }), _jsx(TextField, { label: tr("可选阶段"), children: _jsx("input", { type: "checkbox", checked: stage.optional === true, onChange: (e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, optional: e.target.checked } : item)) }) }) }), _jsx(TextField, { label: tr("返工最大轮数"), children: _jsx("input", { className: "wf-input wf-preset-field__control", type: "number", min: 0, value: stage.rework?.maxRounds ?? 0, onChange: (e) => patchDefaults({
                                                stages: stages.map((item, i) => i === index ? { ...item, rework: { ...(item.rework ?? {}), maxRounds: Math.max(0, Number(e.target.value) || 0) } } : item),
                                            }) }) })] }), _jsx(TextField, { label: tr("阶段提示词"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 5, value: stage.prompt, onChange: (e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, prompt: e.target.value } : item)) }) }) }), _jsx(TextField, { label: tr("完成自检清单（每行一条）"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 4, value: stage.checklist.join('\n'), onChange: (e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, checklist: linesOf(e.target.value) } : item)) }) }) }), _jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: stage.evidenceRequired === true, onChange: (e) => patchDefaults({ stages: stages.map((item, i) => (i === index ? { ...item, evidenceRequired: e.target.checked } : item)) }) }), _jsx("span", { children: tr("要求交付证据块") })] }), _jsx(TextField, { label: tr("可选 skill 引用（逗号分隔）"), children: _jsx("input", { className: "wf-input wf-preset-field__control", value: (stage.skillRefs ?? []).join(', '), onChange: (e) => patchDefaults({
                                        stages: stages.map((item, i) => i === index ? { ...item, skillRefs: e.target.value.split(',').map((part) => part.trim()).filter(Boolean) } : item),
                                    }) }) }), _jsxs("div", { className: "wf-preset-item__subhead", children: [tr("产物契约"), _jsx("button", { className: "wf-btn wf-btn--xs", onClick: () => patchDefaults({
                                            stages: stages.map((item, i) => i === index ? { ...item, artifacts: [...item.artifacts, { key: '', fileName: '', required: true }] } : item),
                                        }), children: tr("添加产物") })] }), stage.artifacts.map((art, artIndex) => (_jsxs("div", { className: "wf-preset-row", children: [_jsx("input", { className: "wf-input", placeholder: tr("产物 key"), value: art.key, onChange: (e) => patchDefaults({
                                            stages: stages.map((item, i) => i === index
                                                ? { ...item, artifacts: item.artifacts.map((entry, j) => (j === artIndex ? { ...entry, key: e.target.value } : entry)) }
                                                : item),
                                        }) }), _jsx("input", { className: "wf-input", placeholder: tr("默认文件名"), value: art.fileName, onChange: (e) => patchDefaults({
                                            stages: stages.map((item, i) => i === index
                                                ? { ...item, artifacts: item.artifacts.map((entry, j) => (j === artIndex ? { ...entry, fileName: e.target.value } : entry)) }
                                                : item),
                                        }) }), _jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: art.required, onChange: (e) => patchDefaults({
                                                    stages: stages.map((item, i) => i === index
                                                        ? { ...item, artifacts: item.artifacts.map((entry, j) => (j === artIndex ? { ...entry, required: e.target.checked } : entry)) }
                                                        : item),
                                                }) }), _jsx("span", { children: tr("必需") })] }), _jsx("button", { className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => patchDefaults({
                                            stages: stages.map((item, i) => i === index ? { ...item, artifacts: item.artifacts.filter((_, j) => j !== artIndex) } : item),
                                        }), children: tr("删除") })] }, artIndex)))] }, `${stage.key}-${index}`))), _jsx("button", { className: "wf-btn", onClick: () => {
                            const key = uniqueId('stage', stages.map((item) => item.key));
                            patchDefaults({ stages: [...stages, emptyStage(key)] });
                        }, children: tr("添加阶段") })] })), tab === 'policies' && (_jsxs("section", { className: "wf-preset-card", children: [_jsx("h3", { children: tr("公共约束与档位") }), _jsx(TextField, { label: tr("公共约束（每行一条）"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 6, value: commonPolicies.join('\n'), onChange: (e) => patchDefaults({ commonPolicies: linesOf(e.target.value) }) }) }), _jsx(TextField, { label: tr("档位策略 modePolicy（每行一个档位，格式：档位=阶段1,阶段2）"), children: _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 5, value: Object.entries(modePolicy).map(([mode, keys]) => `${mode}=${keys.join(',')}`).join('\n'), onChange: (e) => {
                                const next = {};
                                for (const line of e.target.value.split('\n')) {
                                    const trimmed = line.trim();
                                    if (trimmed === '')
                                        continue;
                                    const at = trimmed.indexOf('=');
                                    if (at <= 0)
                                        continue;
                                    next[trimmed.slice(0, at).trim()] = trimmed
                                        .slice(at + 1)
                                        .split(',')
                                        .map((part) => part.trim())
                                        .filter(Boolean);
                                }
                                patchDefaults({ modePolicy: next });
                            } }) }), _jsx("div", { className: "wf-muted", children: tr("v1 内置流程默认走 full 标准研发链，仅按 needDesign / needScaffold 跳过可选阶段；档位裁剪策略作为预设数据保存。") })] }))] }));
}
