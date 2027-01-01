/**
 * Node-level editor for the preset's overridable defaults (03 design 5.1 /
 * 14.10). Values equal to the preset default are deleted from the override map
 * so unchanged fields stay inherited.
 *
 * @module components/PresetOverridesEditor
 */
import type { PresetDefinition } from './presetTypes.js';
export declare function PresetOverridesEditor({ preset, value, onChange, }: {
    preset: PresetDefinition;
    value: Record<string, unknown> | undefined;
    onChange: (next: Record<string, unknown>) => void;
}): import("react").JSX.Element;
