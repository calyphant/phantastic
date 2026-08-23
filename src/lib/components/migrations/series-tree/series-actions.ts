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

/**
 * Viewer role for series-canvas action gating. Mirrors `TimelineUserRole`
 * in timeline-state.svelte.ts so the two surfaces speak the same role
 * language and can share downstream helpers.
 */
export type SeriesViewerRole = "viewer" | "editor" | "admin" | "owner";

const ROLE_RANK: Readonly<Record<SeriesViewerRole, number>> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  owner: 3,
};

/**
 * Minimum role required to invoke each action, per plan § 6.4:
 * activate / archive / restore / rebase / merge are admin+; edit is admin+
 * (plan groups it there); compare / copy_id / open_timeline are viewer-safe.
 * Non-mutating actions default to viewer so the popover renders them even
 * for read-only sessions.
 */
export const SERIES_ACTION_MIN_ROLE: Readonly<Record<SeriesActionId, SeriesViewerRole>> = {
  activate: "admin",
  archive: "admin",
  restore: "admin",
  rebase: "admin",
  merge: "admin",
  edit: "admin",
  compare: "viewer",
  copy_id: "viewer",
  open_timeline: "viewer",
};

export function hasSeriesActionRole(action: SeriesActionId, role: SeriesViewerRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[SERIES_ACTION_MIN_ROLE[action]];
}
