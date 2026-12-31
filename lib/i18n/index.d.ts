export declare const LOCALE_NAMESPACE = "dsh-workflow";
type Params = Record<string, string | number>;
type Translate = (key: string, params?: Params) => string;
export interface LocaleServiceLike {
    register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void;
    bind(namespace: string): Translate;
    subscribe?(listener: () => void): () => void;
    getSnapshot?(): {
        active: string;
    };
}
/** Attach the host locale service; returns a disposer. */
export declare function installLocale(locale: LocaleServiceLike): () => void;
export declare function activeLocale(): string;
/** Translate a Chinese source key through the host locale service. */
export declare function tr(key: string, params?: Params): string;
/** Re-render the calling component whenever the host language changes. */
export declare function useLocaleRevision(): number;
/** Canonical hook used by components: subscribes to locale switches and returns `tr`. */
export declare function useT(): typeof tr;
export {};
