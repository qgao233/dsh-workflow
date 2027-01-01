/**
 * Browser-safe preset types shared by the preset client and editors.
 * (Re-exports the catalog types without pulling in node builtins.)
 *
 * @module components/presetTypes
 */
import type {
  BlueprintResourceDef,
  DeveloperStage,
  EffectivePresetConfig,
  EndOption,
  OverridableField,
  PresetDefaults,
  PresetDefinition,
  ProjectTemplate,
} from '../reviewCatalog.js'

export type {
  BlueprintResourceDef,
  DeveloperStage,
  EffectivePresetConfig,
  EndOption,
  OverridableField,
  PresetDefaults,
  PresetDefinition,
  ProjectTemplate,
}

/** Body `edit` shape accepted by POST /dsh-workflow/presets (host re-validates). */
export interface PresetEditLike {
  allowCustomTemplate?: boolean
  defaults?: Partial<PresetDefaults>
  templates?: ProjectTemplate[]
  endOptions?: EndOption[]
  stages?: DeveloperStage[]
  commonPolicies?: string[]
  modePolicy?: Record<string, string[]>
}
