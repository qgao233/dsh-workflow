/** One Workspace row plus the state of its workflow runner session. */
export interface WorkspaceOption {
    id: string;
    title: string;
    path: string | null;
    isDefault?: boolean;
    runner: {
        sessionId: string;
        title: string;
        live: boolean;
        visible: boolean | null;
    } | null;
}
export declare function WorkspacePicker({ options, value, error, onChange, }: {
    options: WorkspaceOption[];
    value: string | null;
    error: string;
    onChange: (id: string | null, title: string | null) => void;
}): import("react").JSX.Element;
