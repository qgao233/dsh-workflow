/**
 * Browser-side preset catalog client (GET/POST /dsh-workflow/presets).
 *
 * @module components/presetClient
 */
import type { PresetDefinition, PresetEditLike } from './presetTypes.js';
export declare function fetchPresetCatalog(force?: boolean): Promise<{
    presets: PresetDefinition[];
    diagnostics: string[];
}>;
export declare function savePreset(presetId: string, edit: PresetEditLike, options?: {
    confirmAllowCustomTemplate?: boolean;
}): Promise<{
    ok: true;
    preset: PresetDefinition;
} | {
    ok: false;
    error: string;
    code?: string;
}>;
export declare function resetPreset(presetId: string): Promise<{
    ok: true;
} | {
    ok: false;
    error: string;
}>;
