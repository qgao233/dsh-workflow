import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
import { ResourceListEditor } from './ResourceListEditor.js';
function sameJson(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}
function defaultText(value) {
    if (value === undefined || value === null)
        return '—';
    if (typeof value === 'string')
        return value === '' ? '—' : value;
    return JSON.stringify(value, null, 2);
}
export function PresetOverridesEditor({ preset, value, onChange, }) {
    const defaults = (preset.defaults ?? {});
    const overrides = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const has = (key) => Object.prototype.hasOwnProperty.call(overrides, key) && overrides[key] !== undefined;
    const currentOf = (key) => (has(key) ? overrides[key] : defaults[key]);
    const setValue = (key, next) => {
        const copy = { ...overrides };
        if (sameJson(next, defaults[key]))
            delete copy[key];
        else
            copy[key] = next;
        onChange(copy);
    };
    const fields = Array.isArray(preset.overridable) ? preset.overridable : [];
    if (fields.length === 0)
        return _jsx("div", { className: "wf-muted", children: tr("该预设没有可覆盖的默认项") });
    return (_jsx("div", { className: "wf-preset-editor-list", children: fields.map((field) => {
            const key = field.key;
            const overridden = has(key);
            const current = currentOf(key);
            const defaultValue = defaults[key];
            const label = (_jsxs("div", { className: "wf-preset-field__head", children: [_jsx("strong", { children: field.label }), overridden && _jsx("span", { className: "wf-badge wf-badge--warn", children: tr("已覆盖") }), overridden && (_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", onClick: () => setValue(key, defaultValue), children: tr("恢复默认") }))] }));
            let control = null;
            if (field.control === 'text') {
                control = (_jsx("input", { className: "wf-input wf-preset-field__control", value: typeof current === 'string' ? current : '', onChange: (e) => setValue(key, e.target.value) }));
            }
            else if (field.control === 'textarea') {
                control = (_jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 4, value: typeof current === 'string' ? current : '', onChange: (e) => setValue(key, e.target.value) }));
            }
            else if (field.control === 'multiselect' || field.control === 'skill-list' || field.control === 'tool-list') {
                const allowed = field.allowedValues ?? [];
                const selected = new Set(Array.isArray(current) ? current : []);
                control = (_jsx("div", { className: "wf-preset-field__checks", children: allowed.map((item) => (_jsxs("label", { className: "wf-preset-field__check", children: [_jsx("input", { type: "checkbox", checked: selected.has(item), onChange: (e) => {
                                    const next = new Set(selected);
                                    if (e.target.checked)
                                        next.add(item);
                                    else
                                        next.delete(item);
                                    setValue(key, allowed.filter((candidate) => next.has(candidate)));
                                } }), _jsx("span", { children: item })] }, item))) }));
            }
            else if (field.control === 'resource-list') {
                control = (_jsx(ResourceListEditor, { value: Array.isArray(current) ? current : [], onChange: (next) => setValue(key, next) }));
            }
            else if (field.control === 'stage-prompts') {
                const stages = (defaults.stages ?? []);
                const allowed = field.allowedValues ?? stages.map((stage) => stage.key);
                const record = has(key) && current !== null && typeof current === 'object' && !Array.isArray(current)
                    ? { ...current }
                    : {};
                control = (_jsx("div", { className: "wf-preset-stage-prompts", children: allowed.map((stageKey) => {
                        const stage = stages.find((item) => item.key === stageKey);
                        const defaultPrompt = stage?.prompt ?? '';
                        const valueText = record[stageKey] ?? defaultPrompt;
                        return (_jsxs("label", { className: "wf-preset-field", children: [_jsxs("span", { className: "wf-preset-field__subhead", children: [stage?.label ?? stageKey, record[stageKey] !== undefined && _jsx("span", { className: "wf-badge wf-badge--warn", children: tr("已覆盖") })] }), _jsx("textarea", { className: "wf-input wf-preset-field__control wf-preset-field__textarea", rows: 4, value: valueText, onChange: (e) => {
                                        const next = { ...record };
                                        if (e.target.value === defaultPrompt)
                                            delete next[stageKey];
                                        else
                                            next[stageKey] = e.target.value;
                                        const base = { ...overrides };
                                        if (Object.keys(next).length === 0)
                                            delete base[key];
                                        else
                                            base[key] = next;
                                        onChange(base);
                                    } })] }, stageKey));
                    }) }));
            }
            return (_jsxs("div", { className: "wf-preset-field", children: [label, field.description !== undefined && field.description !== '' && (_jsx("div", { className: "wf-muted wf-preset-field__desc", children: field.description })), control, field.control !== 'stage-prompts' && (_jsxs("details", { className: "wf-preset-field__details", children: [_jsx("summary", { children: tr("查看预设默认值") }), _jsx("pre", { className: "wf-json", children: defaultText(defaultValue) })] }))] }, key));
        }) }));
}
