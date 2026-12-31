/** Shared pagination bar used by every menu list page. */
export declare const DEFAULT_PAGE_SIZE = 10;
export declare const PAGE_SIZE_OPTIONS: number[];
export declare function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, }: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange: (pageSize: number) => void;
}): import("react").JSX.Element;
