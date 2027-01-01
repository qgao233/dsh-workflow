import { allowedEndOptions, allowedTemplates, type DeveloperStage, type EffectivePresetConfig, type EndOption, type PresetDefaults, type PresetDefinition, type PresetResolution, type ProjectTemplate } from './reviewCatalog.js';
export interface PresetEdit {
    allowCustomTemplate?: boolean;
    defaults?: Partial<PresetDefaults>;
    templates?: ProjectTemplate[];
    endOptions?: EndOption[];
    stages?: DeveloperStage[];
    commonPolicies?: string[];
    modePolicy?: Record<string, string[]>;
    updatedAt?: string;
}
export declare function presetSettingsFile(): string;
/** Validate a stored/editor edit and build the merged preset. */
export declare function applyPresetEdit(base: PresetDefinition, edit: PresetEdit): {
    preset?: PresetDefinition;
    errors: string[];
};
export declare function loadPresetCatalog(): {
    presets: PresetDefinition[];
    diagnostics: string[];
};
export declare function loadPresetById(id?: string): {
    preset?: PresetDefinition;
    diagnostics: string[];
    error?: string;
};
export declare function savePresetEdit(id: string, edit: PresetEdit): {
    ok: true;
    preset?: PresetDefinition;
} | {
    ok: false;
    errors: string[];
};
export declare function clearPresetEdit(id: string): void;
type PluginRow = {
    id: string;
    name: string;
    config?: Record<string, unknown>;
    disabled?: boolean;
};
/**
 * Compose the plugin rows for a derived developer-mode preset from the
 * effective config. Rows come from the same composition as `cordis.patch.yml`;
 * tools are filtered per plugin row and, where the host plugin exposes toggles
 * (tool-fs, tool-web, tool-skill, tool-subagent, tool-ask-user), per tool.
 */
export declare function buildDeveloperModePlugins(effective: EffectivePresetConfig): PluginRow[];
/** Register (or reuse) the host preset for a resolved node config. */
export declare function ensureDerivedPreset(ctx: {
    get(name: string): unknown;
}, resolution: PresetResolution, base: PresetDefinition): Promise<{
    ok: true;
    id: string;
} | {
    ok: false;
    error: string;
}>;
export declare function ensureDerivedPresetFromEffective(ctx: {
    get(name: string): unknown;
}, id: string, effective: EffectivePresetConfig, base?: PresetDefinition): Promise<{
    ok: true;
    id: string;
} | {
    ok: false;
    error: string;
}>;
/** Unregister every derived preset registered by this plugin generation. */
export declare function disposeDerivedPresets(): Promise<void>;
/** Cache key for tests/diagnostics. */
export declare function derivedPresetIds(): string[];
/** Canonical hash input helper shared with review.resolvePreset (not used at runtime). */
export declare function derivedHashMaterial(effective: EffectivePresetConfig): string;
export { allowedEndOptions, allowedTemplates };
