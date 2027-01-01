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
export declare function canonicalJson(value: unknown): string;
export declare function isStringArray(value: unknown): value is string[];
export declare function validateOverrideValue(field: OverridableField, value: unknown): string | undefined;
export declare function allowedTemplates(effective: EffectivePresetConfig): ProjectTemplate[];
export declare function allowedEndOptions(effective: EffectivePresetConfig): EndOption[];
