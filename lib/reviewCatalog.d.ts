/**
 * Review-gate catalog + shared types (browser-safe: no node builtins).
 *
 * @module reviewCatalog
 */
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
/** One deliverable file a developer-mode stage is expected to produce. */
export interface DeveloperStageArtifact {
    key: string;
    fileName: string;
    required: boolean;
}
export type StageActivation = 'always' | 'needDesign' | 'needScaffold';
/** A mature-R&D stage from the developer-mode stage catalog (04 design §3–4). */
export interface DeveloperStage {
    key: string;
    label: string;
    role: string;
    optional?: boolean;
    activation?: StageActivation;
    prompt: string;
    artifacts: DeveloperStageArtifact[];
    checklist: string[];
    evidenceRequired?: boolean;
    rework?: {
        maxRounds?: number;
    };
    skillRefs?: string[];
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
    /** Stage catalog shipped with the preset (04 design). */
    stages?: DeveloperStage[];
    /** Shared constraints prepended to every stage prompt. */
    commonPolicies?: string[];
    /** Mode → stage keys policy data (v1 keeps the full chain). */
    modePolicy?: Record<string, string[]>;
}
export type OverridableControl = 'text' | 'textarea' | 'multiselect' | 'skill-list' | 'tool-list' | 'resource-list' | 'stage-prompts';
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
    version: number;
    /** Safety switch: custom blueprints stay refused while false. */
    allowCustomTemplate: boolean;
    defaults: PresetDefaults;
    overridable: OverridableField[];
    /** Full templates and end-option pool published by the preset. */
    templates: ProjectTemplate[];
    endOptions: EndOption[];
}
export interface EffectivePresetConfig extends PresetDefaults {
    presetId: string;
    allowCustomTemplate: boolean;
    version: number;
    templates: ProjectTemplate[];
    endOptions: EndOption[];
    stages: DeveloperStage[];
    commonPolicies: string[];
    modePolicy: Record<string, string[]>;
    /** Stage referenced by the node (if any) and its resolved prompt. */
    stageKey?: string;
    stagePrompt?: string;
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
/**
 * Stage catalog of the developer-mode preset. The prompts are deliberately
 * stored here (not in workflow JSON): workflows reference a stage by `stageKey`
 * and the effective preset config is snapshotted per instance.
 */
export declare const DEVELOPER_MODE_STAGES: DeveloperStage[];
/** Shared constraints prepended to every stage prompt (04 design §3.2). */
export declare const DEVELOPER_MODE_COMMON_POLICIES: string[];
export declare const DEVELOPER_MODE_MODE_POLICY: Record<string, string[]>;
export declare const DEVELOPER_MODE_SYSTEM_PROMPT: string;
export declare const DEVELOPER_MODE_SELECTION_RULES: string;
export declare const DEVELOPER_MODE_PRESET: PresetDefinition;
export declare function presetById(id: string | undefined): PresetDefinition | undefined;
/** Find a stage in an effective preset config by key. */
export declare function stageOfPreset(effective: EffectivePresetConfig, stageKey: string | undefined): DeveloperStage | undefined;
export declare function canonicalJson(value: unknown): string;
export declare function isStringArray(value: unknown): value is string[];
export declare function validateOverrideValue(field: OverridableField, value: unknown): string | undefined;
export declare function allowedTemplates(effective: EffectivePresetConfig): ProjectTemplate[];
export declare function allowedEndOptions(effective: EffectivePresetConfig): EndOption[];
/** Text prepended to a stage's prompt: shared policies + node prompt additions. */
export declare function stagePromptText(effective: EffectivePresetConfig, stageKey: string | undefined): string | undefined;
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
