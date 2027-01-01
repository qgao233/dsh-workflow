import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { tr } from '../i18n/index.js';
const KINDS = [
    { value: 'text', get label() { return tr("文本"); } },
    { value: 'url', get label() { return tr("链接"); } },
    { value: 'secret-ref', get label() { return tr("密钥引用"); } },
    { value: 'choice', get label() { return tr("选项"); } },
];
const GROUPS = [
    { value: 'env', get label() { return tr("环境"); } },
    { value: 'network', get label() { return tr("网络"); } },
    { value: 'database', get label() { return tr("数据库"); } },
    { value: 'deploy', get label() { return tr("部署"); } },
];
function updateAt(list, index, patch) {
    return list.map((item, i) => (i === index ? { ...item, ...patch } : item));
}
export function ResourceListEditor({ value, onChange, addLabel, }) {
    const rows = Array.isArray(value) ? value : [];
    const move = (index, delta) => {
        const target = index + delta;
        if (target < 0 || target >= rows.length)
            return;
        const next = [...rows];
        const [item] = next.splice(index, 1);
        if (item !== undefined)
            next.splice(target, 0, item);
        onChange(next);
    };
    return (_jsxs("div", { className: "wf-reslist", children: [rows.map((def, index) => (_jsxs("div", { className: "wf-reslist__row", children: [_jsxs("div", { className: "wf-reslist__line", children: [_jsx("input", { className: "wf-input wf-reslist__key", value: def.key, placeholder: tr("key（如 domain）"), "aria-label": tr("资源 key"), onChange: (e) => onChange(updateAt(rows, index, { key: e.target.value })) }), _jsx("input", { className: "wf-input wf-reslist__label", value: def.label, placeholder: tr("显示名称"), "aria-label": tr("资源名称"), onChange: (e) => onChange(updateAt(rows, index, { label: e.target.value })) }), _jsx("select", { className: "wf-select", value: def.kind ?? 'text', "aria-label": tr("字段类型"), onChange: (e) => onChange(updateAt(rows, index, { kind: e.target.value })), children: KINDS.map((kind) => (_jsx("option", { value: kind.value, children: kind.label }, kind.value))) }), _jsxs("label", { className: "wf-reslist__check", children: [_jsx("input", { type: "checkbox", checked: def.required === true, onChange: (e) => onChange(updateAt(rows, index, { required: e.target.checked })) }), _jsx("span", { children: tr("必填") })] }), _jsxs("div", { className: "wf-reslist__actions", children: [_jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: index === 0, title: tr("上移"), onClick: () => move(index, -1), children: "\u2191" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", disabled: index === rows.length - 1, title: tr("下移"), onClick: () => move(index, 1), children: "\u2193" }), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs wf-btn--danger", onClick: () => onChange(rows.filter((_, i) => i !== index)), children: tr("删除") })] })] }), _jsxs("div", { className: "wf-reslist__line", children: [_jsx("input", { className: "wf-input wf-reslist__desc", value: def.description ?? '', placeholder: tr("说明（可选）"), "aria-label": tr("资源说明"), onChange: (e) => onChange(updateAt(rows, index, { description: e.target.value })) }), def.kind === 'choice' && (_jsx("input", { className: "wf-input wf-reslist__options", value: (def.options ?? []).join(', '), placeholder: tr("选项（逗号分隔）"), "aria-label": tr("选项列表"), onChange: (e) => onChange(updateAt(rows, index, {
                                    options: e.target.value
                                        .split(',')
                                        .map((item) => item.trim())
                                        .filter(Boolean),
                                })) })), _jsx("input", { className: "wf-input wf-reslist__placeholder", value: def.placeholder ?? '', placeholder: tr("占位提示（可选）"), "aria-label": tr("占位提示"), onChange: (e) => onChange(updateAt(rows, index, { placeholder: e.target.value })) }), _jsxs("select", { className: "wf-select", value: def.group ?? '', "aria-label": tr("分组"), onChange: (e) => onChange(updateAt(rows, index, { group: e.target.value === '' ? undefined : e.target.value })), children: [_jsx("option", { value: "", children: tr("无分组") }), GROUPS.map((group) => (_jsx("option", { value: group.value, children: group.label }, group.value)))] })] })] }, `${def.key}-${index}`))), _jsx("button", { type: "button", className: "wf-btn wf-btn--xs", onClick: () => onChange([...rows, { key: '', label: '', required: false, kind: 'text' }]), children: addLabel ?? tr("添加资源项") })] }));
}
