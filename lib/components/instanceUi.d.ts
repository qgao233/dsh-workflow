/**
 * Shared presentation helpers for instance pages (labels + time formatting).
 * Type-only imports keep node-only modules out of the browser bundle.
 */
import type { InstanceStatus, InstanceTrigger } from '../instance.js';
export declare const INSTANCE_STATUS_LABEL: Record<InstanceStatus, string>;
export declare const INSTANCE_TRIGGER_LABEL: Record<InstanceTrigger, string>;
export declare function formatTime(iso: string | undefined): string;
export declare function isActiveInstanceStatus(status: InstanceStatus): boolean;
/** Turn an unmatched/stale-host response into an actionable message. */
export declare function instanceHttpError(status: number, serverError?: string): string;
