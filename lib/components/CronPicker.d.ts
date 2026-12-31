export type CronFrequency = 'seconds' | 'minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly';
export interface CronPickerState {
    frequency: CronFrequency;
    second: number;
    minute: number;
    hour: number;
    weekday: number;
    day: number;
    /** Step size for the "每隔 N 秒 / N 分钟" modes. */
    step: number;
}
export declare function buildCron(state: CronPickerState): string;
/** Parse the simple forms produced by this picker (5 or 6 fields); complex expressions return null. */
export declare function parseCron(value: string): CronPickerState | null;
export declare function CronPicker({ value, onChange, }: {
    value: string;
    onChange: (next: string) => void;
}): import("react").JSX.Element;
