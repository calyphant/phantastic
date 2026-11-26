// The grid's paging (D4): pages of 200 rows by offset, at most 10 held at once.

export const PAGE_SIZE = 200;
export const MAX_PAGES = 10;

/** The page an index falls in. */
export const pageOf = (index: number): number => Math.floor(index / PAGE_SIZE);
