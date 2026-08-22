/**
 * Shared descriptor shape for the node popover's action row.
 *
 * The page constructs descriptors (visibility, disable + reason, primary hint)
 * and the popover just renders them; the same descriptor pattern is used by
 * the timeline row menu in `timeline-state.svelte.ts:actionsForRow` so gate
 * behavior stays consistent across surfaces.
 */

export type SeriesActionId =
  | "activate"
  | "archive"
  | "restore"
  | "rebase"
  | "merge"
  | "edit"
  | "compare"
  | "copy_id"
  | "open_timeline";

export interface SeriesActionDescriptor {
  id: SeriesActionId;
  label: string;
  visible: boolean;
  disabled: boolean;
  disabledReason: string | null;
  /** Primary (accent) button styling — reserved for the marquee action per open. */
  primary?: boolean;
}
