import type { BlueprintResourceDef, DeveloperStage, EffectivePresetConfig, PresetDefinition, PresetResolution, ProjectBlueprint } from './reviewCatalog.js';
export * from './reviewCatalog.js';
/**
 * Merge node `presetOverrides` over the preset defaults and validate every
 * override against the preset's `overridable` declaration. Also derives the
 * hosted-preset id when host-composition keys are overridden.
 */
export declare function resolvePreset(preset: PresetDefinition | undefined, overrides: unknown, stageKey?: string): PresetResolution;
/** Preset id a session for this node should be created under. */
export declare function presetIdForNode(preset: PresetDefinition | undefined, overrides: unknown, stageKey?: string): string;
/** Effective templates / end options allowed by a merged preset config. */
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
    stage?: DeveloperStage;
    stagePrompt?: string;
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
