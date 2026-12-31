export declare function dialogAlert(title: string, options?: {
    detail?: string;
    confirmText?: string;
}): Promise<void>;
export declare function dialogConfirm(title: string, options?: {
    detail?: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
}): Promise<boolean>;
export declare function dialogPrompt(title: string, defaultValue?: string, options?: {
    detail?: string;
    placeholder?: string;
    confirmText?: string;
    cancelText?: string;
}): Promise<string | null>;
export declare function DialogHost(): import("react").ReactPortal | null;
