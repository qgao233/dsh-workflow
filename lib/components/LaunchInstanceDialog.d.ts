import type { WorkflowDocument } from '../model.js';
export interface LaunchInstanceDialogProps {
    onClose: () => void;
    /** Live designer document (undefined when launched from the instance list). */
    doc?: WorkflowDocument;
    workflowId?: string | null;
    workflowName?: string;
}
export declare function LaunchInstanceDialog({ onClose, doc, workflowId, workflowName }: LaunchInstanceDialogProps): import("react").JSX.Element;
