/**
 * Editable list of BlueprintResourceDef rows (key/label/required/kind/
 * options/description/placeholder/group), used by the review-node structured
 * form and the preset editor.
 *
 * @module components/ResourceListEditor
 */
import type { BlueprintResourceDef } from '../reviewCatalog.js';
export declare function ResourceListEditor({ value, onChange, addLabel, }: {
    value: BlueprintResourceDef[];
    onChange: (next: BlueprintResourceDef[]) => void;
    addLabel?: string;
}): import("react").JSX.Element;
