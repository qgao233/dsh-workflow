/**
 * Plugin-tool entry mounted inside the `developer-mode` preset
 * (`@qgao233/dsh-workflow/tools`). It registers the review-gate tools that
 * sessions created by chat / review nodes can call:
 *
 *   - confirm_project_blueprint
 *   - provide_approval_resources
 *
 * The actual work is delegated to the main plugin through `reviewRuntime`,
 * which resolves the calling session to its instance/node binding — callers
 * never pass an instance id themselves.
 *
 * @module tools
 */
import { callReviewTool } from './reviewRuntime.js';
const INJECT = ['tools'];
const NAME = 'dsh-workflow-review-tools';
export const inject = INJECT;
export const name = NAME;
function sessionIdOf(exec) {
    if (exec === null || typeof exec !== 'object')
        return undefined;
    const context = exec;
    const candidates = [context.agent?.session?.id, context.agent?.sessionId, context.sessionId];
    for (const value of candidates) {
        if (typeof value === 'string' && value.trim() !== '')
            return value;
    }
    return undefined;
}
function renderText(_args, value) {
    return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }];
}
function makeTool(tool, description, parameters) {
    return {
        name: tool,
        description,
        parameters,
        output: {
            schema: { type: 'string' },
            render: renderText,
        },
        async execute(args, exec) {
            const record = args !== null && typeof args === 'object' && !Array.isArray(args) ? args : {};
            const result = await callReviewTool({
                tool,
                args: record,
                ...(sessionIdOf(exec) === undefined ? {} : { sessionId: sessionIdOf(exec) }),
            });
            return JSON.stringify(result);
        },
    };
}
const CONFIRM_BLUEPRINT_DESCRIPTION = [
    'Write the structured project blueprint for the current chat node and the session that calls this tool.',
    'Pass blueprint { templateId?, source, ends, resources? } limited to templates / end options allowed by the preset.',
    'Without `confirmation` the blueprint is stored as pending_confirmation and waits for the user to confirm in the workbench;',
    'only with confirmation { kind: "user-reply", evidence } quoting the user\'s explicit confirmation can it be frozen.',
    'Custom blueprints (source=custom) are refused while the preset disables custom templates.',
    'Returns JSON { ok, status: "pending_confirmation" | "frozen", revision, errors? }.',
].join(' ');
const PROVIDE_RESOURCES_DESCRIPTION = [
    'Record configuration/resource values required by the current approval (review) node.',
    'Pass resources: [{ key, value? , secretRef? }]; secret fields accept only a reference, never plaintext.',
    'Only keys present in the review node requirement list may be written.',
    'Returns JSON { ok, provided, missing, errors? }.',
].join(' ');
const CONFIRM_BLUEPRINT_PARAMETERS = {
    type: 'object',
    additionalProperties: false,
    properties: {
        blueprint: {
            type: 'object',
            properties: {
                templateId: { type: 'string' },
                source: { type: 'string', enum: ['template', 'composed', 'custom'] },
                ends: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            id: { type: 'string' },
                            role: { type: 'string' },
                            framework: { type: 'string' },
                            language: { type: 'string' },
                            toolchain: { type: 'array', items: { type: 'string' } },
                        },
                        required: ['id', 'role', 'framework'],
                    },
                },
                resources: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            key: { type: 'string' },
                            label: { type: 'string' },
                            required: { type: 'boolean' },
                            description: { type: 'string' },
                        },
                        required: ['key'],
                    },
                },
            },
            required: ['source'],
        },
        changeNote: { type: 'string' },
        confirmation: {
            type: 'object',
            properties: {
                kind: { type: 'string', enum: ['user-reply'] },
                evidence: { type: 'string' },
            },
            required: ['kind', 'evidence'],
        },
    },
    required: ['blueprint'],
};
const PROVIDE_RESOURCES_PARAMETERS = {
    type: 'object',
    additionalProperties: false,
    properties: {
        resources: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    key: { type: 'string' },
                    value: { type: 'string' },
                    secretRef: { type: 'string' },
                },
                required: ['key'],
            },
        },
        note: { type: 'string' },
    },
    required: ['resources'],
};
export function apply(ctx) {
    const context = ctx;
    const registry = (context.tools ?? context.get?.('tools'));
    if (registry === undefined || typeof registry.register !== 'function')
        return;
    const tools = [
        makeTool('confirm_project_blueprint', CONFIRM_BLUEPRINT_DESCRIPTION, CONFIRM_BLUEPRINT_PARAMETERS),
        makeTool('provide_approval_resources', PROVIDE_RESOURCES_DESCRIPTION, PROVIDE_RESOURCES_PARAMETERS),
    ];
    for (const tool of tools) {
        try {
            registry.register(tool);
        }
        catch (error) {
            console.warn(`[dsh-workflow] failed to register tool ${String(tool.name)}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
