/**
 * Review-gate domain: blueprint validation, review-result parsing, feedback and
 * target helpers. Built on `reviewCatalog`; host-only (uses node:crypto for
 * derived preset ids).
 *
 * @module review
 */
import { createHash } from 'node:crypto';
import { DEVELOPER_MODE_PRESET, allowedEndOptions, allowedTemplates, canonicalJson, isStringArray, validateOverrideValue, } from './reviewCatalog.js';
export * from './reviewCatalog.js';
const HOST_COMPOSITION_KEYS = new Set(['systemPrompt', 'promptAppend', 'skills', 'tools', 'stagePromptOverrides']);
/**
 * Merge node `presetOverrides` over the preset defaults and validate every
 * override against the preset's `overridable` declaration. Also derives the
 * hosted-preset id when host-composition keys are overridden.
 */
export function resolvePreset(preset, overrides, stageKey) {
    const base = preset ?? DEVELOPER_MODE_PRESET;
    const errors = [];
    const effective = {
        presetId: base.id,
        version: base.version ?? 1,
        allowCustomTemplate: base.allowCustomTemplate,
        templates: JSON.parse(JSON.stringify(base.templates ?? [])),
        endOptions: JSON.parse(JSON.stringify(base.endOptions ?? [])),
        ...JSON.parse(JSON.stringify(base.defaults)),
        stages: JSON.parse(JSON.stringify(base.defaults.stages ?? [])),
        commonPolicies: [...(base.defaults.commonPolicies ?? [])],
        modePolicy: JSON.parse(JSON.stringify(base.defaults.modePolicy ?? {})),
    };
    const overriddenKeys = [];
    const overrideRecord = overrides !== null && typeof overrides === 'object' && !Array.isArray(overrides)
        ? overrides
        : {};
    const fields = new Map(base.overridable.map((field) => [field.key, field]));
    for (const [key, value] of Object.entries(overrideRecord)) {
        if (value === undefined)
            continue;
        const field = fields.get(key);
        if (field === undefined) {
            errors.push(`不可覆盖的预设项：${key}`);
            continue;
        }
        const problem = validateOverrideValue(field, value);
        if (problem !== undefined) {
            errors.push(problem);
            continue;
        }
        ;
        effective[key] = value;
        overriddenKeys.push(key);
    }
    const hostOverrideKeys = overriddenKeys.filter((key) => HOST_COMPOSITION_KEYS.has(key));
    const stage = typeof stageKey === 'string' ? stageKey.trim() : '';
    if (stage !== '') {
        const stageDef = effective.stages.find((item) => item.key === stage);
        if (stageDef === undefined) {
            errors.push(`未知阶段：${stage}（不在预设阶段目录中）`);
        }
        else {
            const override = effective.stagePromptOverrides?.[stage];
            const prompt = typeof override === 'string' && override.trim() !== '' ? override.trim() : stageDef.prompt;
            effective.stageKey = stage;
            if (prompt.trim() !== '')
                effective.stagePrompt = prompt;
        }
    }
    const needsDerived = hostOverrideKeys.length > 0 || (effective.stagePrompt ?? '').trim() !== '';
    let derivedPresetId;
    if (needsDerived) {
        const hashInput = {
            base: base.id,
            version: base.version ?? 1,
            systemPrompt: effective.systemPrompt ?? '',
            promptAppend: effective.promptAppend ?? '',
            skills: effective.skills ?? [],
            tools: effective.tools ?? [],
            commonPolicies: effective.commonPolicies ?? [],
            stageKey: stage,
            stagePrompt: effective.stagePrompt ?? '',
            stagePromptOverrides: effective.stagePromptOverrides ?? {},
        };
        derivedPresetId = `${base.id}~${createHash('sha256').update(canonicalJson(hashInput)).digest('hex').slice(0, 8)}`;
    }
    return {
        ok: errors.length === 0,
        errors,
        effective,
        overriddenKeys,
        hostOverrideKeys,
        ...(derivedPresetId === undefined ? {} : { derivedPresetId }),
    };
}
/** Preset id a session for this node should be created under. */
export function presetIdForNode(preset, overrides, stageKey) {
    const resolution = resolvePreset(preset, overrides, stageKey);
    return resolution.derivedPresetId ?? resolution.effective.presetId;
}
function normalizeEnds(raw) {
    if (!Array.isArray(raw))
        return undefined;
    const ends = [];
    for (const item of raw) {
        if (item === null || typeof item !== 'object' || Array.isArray(item))
            return undefined;
        const end = item;
        if (typeof end.id !== 'string' || end.id.trim() === '')
            return undefined;
        if (typeof end.role !== 'string' || end.role.trim() === '')
            return undefined;
        if (typeof end.framework !== 'string' || end.framework.trim() === '')
            return undefined;
        ends.push({
            id: end.id.trim(),
            role: end.role.trim(),
            framework: end.framework.trim(),
            ...(typeof end.language === 'string' ? { language: end.language } : {}),
            ...(isStringArray(end.toolchain) ? { toolchain: end.toolchain } : {}),
        });
    }
    return ends;
}
function mergeResourceDefs(base, requested, errors) {
    const byKey = new Map(base.map((def) => [def.key, def]));
    const merged = base.map((def) => ({ ...def }));
    if (requested === undefined)
        return merged;
    if (!Array.isArray(requested)) {
        errors.push('resources 必须是数组');
        return merged;
    }
    for (const item of requested) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) {
            errors.push('resources 条目格式无效');
            continue;
        }
        const def = item;
        const key = typeof def.key === 'string' ? def.key : '';
        const known = byKey.get(key);
        if (known === undefined) {
            errors.push(`资源项不在预设清单内：${key || '(空)'}`);
            continue;
        }
        const target = merged.find((entry) => entry.key === key);
        if (target === undefined)
            continue;
        if (typeof def.label === 'string' && def.label.trim() !== '')
            target.label = def.label.trim();
        if (typeof def.description === 'string')
            target.description = def.description;
        if (typeof def.required === 'boolean')
            target.required = def.required;
    }
    return merged;
}
/**
 * Validate a blueprint write against the merged preset config. `custom` is
 * refused while `allowCustomTemplate` is off; template/composed ends and
 * resources must stay inside the preset catalog.
 */
export function validateBlueprintInput(input, effective, changeNote) {
    const errors = [];
    const source = typeof input.source === 'string' ? input.source : '';
    if (source !== 'template' && source !== 'composed' && source !== 'custom') {
        return { ok: false, errors: ['source 必须是 template / composed / custom 之一'] };
    }
    if (source === 'custom' && !effective.allowCustomTemplate) {
        return { ok: false, errors: ['自定义模板/端未启用（allowCustomTemplate=false），只能使用预设模板或端选项池'] };
    }
    if (source === 'template') {
        const templateId = typeof input.templateId === 'string' ? input.templateId.trim() : '';
        const template = allowedTemplates(effective).find((tpl) => tpl.id === templateId);
        if (template === undefined) {
            return { ok: false, errors: [`模板不在预设允许范围内：${templateId || '(空)'}`] };
        }
        const resources = mergeResourceDefs(template.resources, input.resources, errors);
        return {
            ok: errors.length === 0,
            errors,
            draft: {
                templateId: template.id,
                templateVersion: template.version,
                source: 'template',
                ends: template.ends.map((end) => ({ ...end })),
                resources,
                ...(changeNote === undefined ? {} : { changeNote }),
            },
        };
    }
    if (source === 'composed') {
        const ends = normalizeEnds(input.ends);
        if (ends === undefined || ends.length === 0) {
            return { ok: false, errors: ['composed 方案必须提供非空的 ends 数组（含 id/role/framework）'] };
        }
        const pool = allowedEndOptions(effective);
        const picked = [];
        for (const end of ends) {
            const option = pool.find((opt) => opt.id === end.id)
                ?? pool.find((opt) => opt.role === end.role && opt.framework === end.framework);
            if (option === undefined) {
                errors.push(`端不在预设选项池允许范围内：${end.id}（${end.role} / ${end.framework}）`);
                continue;
            }
            if (!picked.includes(option))
                picked.push(option);
        }
        if (errors.length > 0)
            return { ok: false, errors };
        const resourceBase = [];
        const seen = new Set();
        for (const option of picked) {
            for (const def of option.resources) {
                if (seen.has(def.key))
                    continue;
                seen.add(def.key);
                resourceBase.push(def);
            }
        }
        const resources = mergeResourceDefs(resourceBase, input.resources, errors);
        return {
            ok: errors.length === 0,
            errors,
            draft: {
                source: 'composed',
                ends: picked.map((option) => {
                    const { resources: _resources, ...end } = option;
                    return { ...end };
                }),
                resources,
                ...(changeNote === undefined ? {} : { changeNote }),
            },
        };
    }
    // custom (allowed only when the preset enables it)
    const ends = normalizeEnds(input.ends);
    if (ends === undefined || ends.length === 0)
        return { ok: false, errors: ['custom 方案必须提供非空的 ends 数组'] };
    const resources = [];
    if (Array.isArray(input.resources)) {
        for (const item of input.resources) {
            if (item === null || typeof item !== 'object' || Array.isArray(item))
                continue;
            const def = item;
            if (typeof def.key !== 'string' || def.key.trim() === '')
                continue;
            resources.push({
                ...def,
                key: def.key.trim(),
                label: typeof def.label === 'string' && def.label.trim() !== '' ? def.label.trim() : def.key.trim(),
            });
        }
    }
    return {
        ok: true,
        errors,
        draft: {
            source: 'custom',
            ends,
            resources,
            ...(changeNote === undefined ? {} : { changeNote }),
        },
    };
}
const SEVERITIES = new Set(['blocker', 'major', 'minor']);
/** Parse and validate the fixed JSON review protocol from model output. */
export function parseReviewResult(text) {
    const raw = text.trim();
    if (raw === '')
        return { ok: false, error: '模型输出为空' };
    let candidate = raw;
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
    if (fence !== null && fence[1] !== undefined)
        candidate = fence[1].trim();
    let parsed;
    try {
        parsed = JSON.parse(candidate);
    }
    catch {
        const start = raw.indexOf('{');
        const end = raw.lastIndexOf('}');
        if (start < 0 || end <= start)
            return { ok: false, error: '未找到 JSON 评审结果' };
        try {
            parsed = JSON.parse(raw.slice(start, end + 1));
        }
        catch {
            return { ok: false, error: '评审结果 JSON 解析失败' };
        }
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: '评审结果必须是 JSON 对象' };
    }
    const obj = parsed;
    const verdict = obj.verdict;
    if (verdict !== 'pass' && verdict !== 'revise')
        return { ok: false, error: 'verdict 必须是 pass 或 revise' };
    const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
    if (summary === '')
        return { ok: false, error: 'summary 不能为空' };
    const issues = [];
    if (obj.issues !== undefined) {
        if (!Array.isArray(obj.issues))
            return { ok: false, error: 'issues 必须是数组' };
        for (const item of obj.issues) {
            if (item === null || typeof item !== 'object' || Array.isArray(item))
                return { ok: false, error: 'issues 条目格式无效' };
            const issue = item;
            const severity = typeof issue.severity === 'string' && SEVERITIES.has(issue.severity) ? issue.severity : 'major';
            const category = typeof issue.category === 'string' ? issue.category : 'general';
            const detail = typeof issue.detail === 'string' ? issue.detail : '';
            if (detail.trim() === '')
                return { ok: false, error: 'issues 条目缺少 detail' };
            issues.push({
                severity: severity,
                category,
                detail,
                ...(typeof issue.suggestion === 'string' && issue.suggestion.trim() !== '' ? { suggestion: issue.suggestion } : {}),
            });
        }
    }
    let missingResources;
    if (obj.missingResources !== undefined) {
        if (!isStringArray(obj.missingResources))
            return { ok: false, error: 'missingResources 必须是字符串数组' };
        missingResources = obj.missingResources;
    }
    const blueprintRevision = typeof obj.blueprintRevision === 'number' && Number.isFinite(obj.blueprintRevision)
        ? obj.blueprintRevision
        : undefined;
    return {
        ok: true,
        result: {
            verdict,
            summary,
            issues,
            ...(missingResources === undefined ? {} : { missingResources }),
            ...(blueprintRevision === undefined ? {} : { blueprintRevision }),
        },
    };
}
/** Prompt wrapper used for the review node's pre-review call. */
export function buildPreReviewPrompt(options) {
    const lines = [];
    if (options.nodePrompt.trim() !== '')
        lines.push(options.nodePrompt.trim());
    if (options.stage !== undefined) {
        lines.push(`阶段门禁：${options.stage.label}（角色：${options.stage.role}）`);
        if ((options.stagePrompt ?? options.stage.prompt).trim() !== '') {
            lines.push('阶段提示词：');
            lines.push((options.stagePrompt ?? options.stage.prompt).trim());
        }
        if (options.stage.artifacts.length > 0) {
            lines.push('阶段产物要求（缺失必需产物应判 revise）：' + options.stage.artifacts.map((art) => `${art.fileName}（${art.required ? '必需' : '可选'}）`).join('、'));
        }
        if (options.stage.checklist.length > 0) {
            lines.push('阶段完成自检清单：');
            options.stage.checklist.forEach((item, index) => lines.push(`${index + 1}. ${item}`));
        }
        if (options.stage.evidenceRequired === true) {
            lines.push('本阶段要求交付证据块（实际运行命令/输出/产物路径/判据）；缺少证据或仅口头声称完成应判 revise。');
        }
    }
    const criteria = options.structuredCriteria ?? {};
    const enabled = Object.entries(criteria).filter(([, enabledFlag]) => enabledFlag).map(([key]) => key);
    if (enabled.length > 0)
        lines.push(`必须逐项检查的结构化标准：${enabled.join('、')}`);
    if (options.resources !== undefined && options.resources.length > 0) {
        lines.push('本次审批要求的资源清单：');
        for (const def of options.resources) {
            const provided = (options.resourceValues ?? {})[def.key];
            lines.push(`- ${def.key}（${def.label}${def.required ? '，必填' : ''}）：${provided !== undefined && provided.trim() !== '' ? '已提供' : '未提供'}`);
        }
    }
    if (options.missingResources !== undefined && options.missingResources.length > 0) {
        lines.push(`当前缺失的资源项：${options.missingResources.join(', ')}`);
    }
    if (options.blueprint !== undefined && options.blueprint !== null) {
        lines.push('当前已确认蓝图（frozen）：');
        lines.push(JSON.stringify({
            revision: options.blueprint.revision,
            source: options.blueprint.source,
            templateId: options.blueprint.templateId,
            ends: options.blueprint.ends.map((end) => ({ id: end.id, role: end.role, framework: end.framework })),
            resources: options.blueprint.resources.map((res) => ({ key: res.key, required: res.required === true })),
        }));
    }
    else {
        lines.push('当前节点没有已确认蓝图（无需比对蓝图一致性）。');
    }
    lines.push('上游节点产出摘要：');
    lines.push(options.upstreamSummary.trim() === '' ? '(无)' : options.upstreamSummary.trim());
    if (options.upstreamArtifact !== undefined && options.upstreamArtifact.trim() !== '') {
        lines.push('上游节点产出详情：');
        lines.push(options.upstreamArtifact);
    }
    lines.push('');
    lines.push('请只输出一个 JSON 对象，格式：');
    lines.push('{"verdict":"pass|revise","summary":"...","issues":[{"severity":"blocker|major|minor","category":"...","detail":"...","suggestion":"..."}],"missingResources":["..."],"blueprintRevision":0}');
    lines.push('判定为 revise 时必须在 issues 中说明具体问题；资源清单存在未提供的必填项时 verdict 必须为 revise 并列入 missingResources。');
    return lines.join('\n');
}
/** Feedback text injected back into the revert target node when a review rejects. */
export function buildFeedbackText(options) {
    const lines = [`【评审打回】评审节点「${options.reviewLabel}」要求返工。`];
    if (options.summary.trim() !== '')
        lines.push(`评审摘要：${options.summary.trim()}`);
    if (options.blueprintRevision !== undefined)
        lines.push(`评审依据的蓝图版本：revision ${options.blueprintRevision}`);
    if (options.issues.length > 0) {
        lines.push('问题清单：');
        options.issues.forEach((issue, index) => {
            const suggestion = issue.suggestion !== undefined ? `（建议：${issue.suggestion}）` : '';
            lines.push(`${index + 1}. [${issue.severity}] ${issue.category}：${issue.detail}${suggestion}`);
        });
    }
    if (options.missingResources !== undefined && options.missingResources.length > 0) {
        lines.push(`缺失资源项：${options.missingResources.join(', ')}`);
    }
    if (options.comment !== undefined && options.comment.trim() !== '')
        lines.push(`确认意见：${options.comment.trim()}`);
    lines.push('请按以上意见修改，并在完成后重新提交评审。');
    return lines.join('\n');
}
