export type BlueprintResourceKind = 'text' | 'url' | 'secret-ref' | 'choice';
export interface BlueprintResourceDef {
    key: string;
    label: string;
    required?: boolean;
    description?: string;
    kind?: BlueprintResourceKind;
    options?: string[];
    placeholder?: string;
    group?: 'env' | 'network' | 'database' | 'deploy';
}
export type EndRole = 'frontend' | 'backend' | 'database' | 'mobile' | 'infra' | 'other';
export interface ProjectEnd {
    id: string;
    role: EndRole;
    framework: string;
    language?: string;
    toolchain?: string[];
    promptHints?: string[];
}
export interface ProjectTemplate {
    id: string;
    name: string;
    description?: string;
    version: number;
    ends: ProjectEnd[];
    resources: BlueprintResourceDef[];
}
export interface EndOption extends ProjectEnd {
    resources: BlueprintResourceDef[];
}
export interface BlueprintResource extends BlueprintResourceDef {
    value?: string;
    secretRef?: string;
    fulfilled?: boolean;
    notes?: string;
}
export interface ProjectBlueprint {
    templateId?: string;
    templateVersion?: number;
    source: 'template' | 'composed' | 'custom';
    ends: ProjectEnd[];
    resources: BlueprintResource[];
    revision: number;
    status: 'draft' | 'pending_confirmation' | 'frozen';
    confirmedBy?: 'user';
    confirmedAt?: string;
    messageRef?: string;
    changeNote?: string;
}
export interface PresetDefaults {
    systemPrompt?: string;
    promptAppend?: string;
    skills?: string[];
    tools?: string[];
    defaultTemplateIds?: string[];
    endOptionIds?: string[];
    defaultResources?: BlueprintResourceDef[];
    selectionRules?: string;
    stagePromptOverrides?: Record<string, string>;
}
export type OverridableControl = 'text' | 'textarea' | 'multiselect' | 'skill-list' | 'tool-list' | 'resource-list';
export interface OverridableField {
    key: keyof PresetDefaults & string;
    label: string;
    control: OverridableControl;
    description?: string;
    allowedValues?: string[];
}
export interface PresetDefinition {
    id: string;
    name: string;
    description?: string;
    /** Safety switch: custom blueprints stay refused while false. */
    allowCustomTemplate: boolean;
    defaults: PresetDefaults;
    overridable: OverridableField[];
}
export interface EffectivePresetConfig extends PresetDefaults {
    presetId: string;
    allowCustomTemplate: boolean;
}
export interface PresetResolution {
    ok: boolean;
    errors: string[];
    effective: EffectivePresetConfig;
    overriddenKeys: string[];
    /** Keys applied through a derived host preset (systemPrompt/promptAppend/skills/tools/stage). */
    hostOverrideKeys: string[];
    derivedPresetId?: string;
}
/** Shipped complete templates (`developer-mode` preset). */
export declare const DEVELOPER_MODE_TEMPLATES: ProjectTemplate[];
/** Shipped end-option pool (`developer-mode` preset). */
export declare const DEVELOPER_MODE_END_OPTIONS: EndOption[];
export declare const DEVELOPER_MODE_SKILLS: string[];
export declare const DEVELOPER_MODE_TOOLS: string[];
export declare const DEVELOPER_MODE_SYSTEM_PROMPT: string;
export declare const DEVELOPER_MODE_SELECTION_RULES: string;
export declare const DEVELOPER_MODE_PRESET: PresetDefinition;
export declare function presetById(id: string | undefined): PresetDefinition | undefined;
/**
 * Merge node `presetOverrides` over the preset defaults and validate every
 * override against the preset's `overridable` declaration. Also derives the
 * hosted-preset id when host-composition keys are overridden.
 */
export declare function resolvePreset(preset: PresetDefinition | undefined, overrides: unknown, stageKey?: string): PresetResolution;
/** Preset id a session for this node should be created under. */
export declare function presetIdForNode(preset: PresetDefinition | undefined, overrides: unknown, stageKey?: string): string;
/** Effective templates / end options allowed by a merged preset config. */
export declare function allowedTemplates(effective: EffectivePresetConfig): ProjectTemplate[];
export declare function allowedEndOptions(effective: EffectivePresetConfig): EndOption[];
export interface BlueprintDraftInput {
    templateId?: unknown;
    source?: unknown;
    ends?: unknown;
    resources?: unknown;
}
export type BlueprintDraft = Pick<ProjectBlueprint, 'templateId' | 'templateVersion' | 'source' | 'ends' | 'resources' | 'changeNote'>;
/**
 * Validate a blueprint write against the merged preset config. `custom` is
 * refused while `allowCustomTemplate` is off; template/composed ends and
 * resources must stay inside the preset catalog.
 */
export declare function validateBlueprintInput(input: BlueprintDraftInput, effective: EffectivePresetConfig, changeNote?: string): {
    ok: boolean;
    errors: string[];
    draft?: BlueprintDraft;
};
export type ReviewIssueSeverity = 'blocker' | 'major' | 'minor';
export interface ReviewIssue {
    severity: ReviewIssueSeverity;
    category: string;
    detail: string;
    suggestion?: string;
}
export interface ReviewResult {
    verdict: 'pass' | 'revise';
    summary: string;
    issues: ReviewIssue[];
    missingResources?: string[];
    blueprintRevision?: number;
}
export interface ReviewConfirmation {
    confirmedBy: 'user';
    confirmedAt: string;
    verdict: 'pass' | 'revise';
    comment?: string;
    issues?: string[];
}
/** Parse and validate the fixed JSON review protocol from model output. */
export declare function parseReviewResult(text: string): {
    ok: true;
    result: ReviewResult;
} | {
    ok: false;
    error: string;
};
/** Prompt wrapper used for the review node's pre-review call. */
export declare function buildPreReviewPrompt(options: {
    nodePrompt: string;
    structuredCriteria?: Record<string, boolean>;
    resources?: BlueprintResourceDef[];
    resourceValues?: Record<string, string>;
    missingResources?: string[];
    upstreamSummary: string;
    upstreamArtifact?: string;
    blueprint?: ProjectBlueprint | null;
}): string;
/** Feedback text injected back into the revert target node when a review rejects. */
export declare function buildFeedbackText(options: {
    reviewLabel: string;
    verdict: 'revise';
    summary: string;
    issues: ReviewIssue[];
    missingResources?: string[];
    comment?: string;
    blueprintRevision?: number;
}): string;
export interface GraphDocLike {
    nodes: Array<{
        id: string;
        data?: {
            kind?: string;
            label?: string;
        };
    }>;
    edges: Array<{
        source: string;
        target: string;
        sourceHandle?: string;
    }>;
}
/** Upstream chat nodes reachable from a review node, nearest first. */
export declare function upstreamChatCandidates(doc: GraphDocLike, reviewNodeId: string): Array<{
    id: string;
    label: string;
    kind: string;
    distance: number;
}>;
/** Resolve the effective revert target (configured id or nearest upstream chat). */
export declare function resolveRevertTargetNodeId(doc: GraphDocLike, reviewNodeId: string, configured?: string | null): {
    ok: true;
    targetId: string | null;
} | {
    ok: false;
    error: string;
};
export interface ResourceLikeNode {
    data?: {
        useStructuredConfig?: boolean;
        resources?: BlueprintResourceDef[];
    };
}
/**
 * The requirement list an approval node checks: its own structured `resources`
 * when `useStructuredConfig` is on, else (or when empty) the upstream
 * blueprint's complete resource list.
 */
export declare function reviewRequiredResources(node: ResourceLikeNode, upstreamBlueprint?: ProjectBlueprint | null): BlueprintResourceDef[];
/** Normalize provided values ({secretRef} objects included) and list missing required keys. */
export declare function normalizeProvidedResources(defs: BlueprintResourceDef[], values: Record<string, unknown>, existing?: Record<string, string>): {
    errors: string[];
    updated: Record<string, string>;
    missing: string[];
};
/** Display-safe rendering of a stored resource value (secret refs never show plaintext). */
export declare function maskResourceValue(def: BlueprintResourceDef, value: string | undefined): string;
