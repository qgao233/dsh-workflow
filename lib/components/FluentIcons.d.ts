/**
 * Inline Fluent-style system icons (rounded linear glyphs, 20px grid).
 * Icons inherit `currentColor` so theme tokens drive every colour.
 *
 * @module components/FluentIcons
 */
import type { SVGProps } from 'react';
import type { WorkflowNodeType } from '../model.js';
type IconProps = SVGProps<SVGSVGElement> & {
    size?: number;
};
export declare function IconWorkflows(props: IconProps): import("react").JSX.Element;
export declare function IconInstances(props: IconProps): import("react").JSX.Element;
export declare function IconAutomation(props: IconProps): import("react").JSX.Element;
export declare function IconRuns(props: IconProps): import("react").JSX.Element;
export declare function IconSettings(props: IconProps): import("react").JSX.Element;
export declare function IconHelp(props: IconProps): import("react").JSX.Element;
export declare function IconChevronLeft(props: IconProps): import("react").JSX.Element;
export declare function IconChevronRight(props: IconProps): import("react").JSX.Element;
export declare function IconChevronDown(props: IconProps): import("react").JSX.Element;
export declare function IconAdd(props: IconProps): import("react").JSX.Element;
export declare function IconFolderOpen(props: IconProps): import("react").JSX.Element;
export declare function IconDismiss(props: IconProps): import("react").JSX.Element;
/** Rounded glyph per workflow node kind (used by canvas cards + palette). */
export declare function NodeGlyph({ kind, ...rest }: IconProps & {
    kind: WorkflowNodeType;
}): import("react").JSX.Element | undefined;
export {};
