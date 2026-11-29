// Shared look of the segmented date and time inputs: a box drawn like `Input`, and segments that
// show which one has focus and which are still empty.

export const SEGMENTS_BOX =
  "flex h-8 items-center rounded-lg border border-input bg-transparent px-2 font-mono text-sm tabular-nums transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-disabled:cursor-not-allowed data-disabled:opacity-50 dark:bg-input/30";

export const SEGMENT =
  "rounded-sm px-0.5 outline-none focus:bg-primary focus:text-primary-foreground data-placeholder:text-text-muted data-[segment=literal]:px-0 data-[segment=literal]:text-text-muted";
