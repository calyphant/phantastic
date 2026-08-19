import type { MigrationSeriesResponse, MigrationSeriesStatus } from "$lib/api/types";

/**
 * Shared logic for `MigrationSeriesSelector` (surface map § 4.4.5).
 *
 * The rules live here — as pure functions — so both the Svelte component
 * and unit tests exercise the same code path. The two rules that matter:
 *
 * 1. When the create route does not accept `series_id`, the selector is
 *    read-only against the active series (§ 4.4.5, § 5 "Series handling").
 * 2. Archived / merged / abandoned series are never selectable, even when
 *    the caller passes them in the list (§ 5 "Series handling").
 */

export type SeriesSelectorMode = "read-only" | "selectable";

/**
 * A series is selectable only when its status is `active`. Non-active
 * statuses stay visible in the list so users can see what changed, but they
 * cannot be chosen as the target of a new migration.
 */
export function isSeriesSelectable(status: MigrationSeriesStatus): boolean {
  return status === "active";
}

/**
 * Effective mode after applying the caller's intent and the archived-etc.
 * override. `allowSeriesSelection=false` locks to read-only; even when
 * `true`, an empty list of selectable series collapses back to read-only.
 */
export function resolveSelectorMode(
  allowSeriesSelection: boolean,
  series: readonly MigrationSeriesResponse[],
): SeriesSelectorMode {
  if (!allowSeriesSelection) return "read-only";
  const selectableCount = series.filter((s) => isSeriesSelectable(s.status)).length;
  return selectableCount > 0 ? "selectable" : "read-only";
}

/**
 * Ordered list for rendering. Active series first, then any other selectable
 * series alphabetically, then non-selectable (archived/merged/abandoned) so
 * users can still see them but they sink to the bottom.
 */
export function orderSeriesForSelector(
  series: readonly MigrationSeriesResponse[],
  activeSeriesId: string | null,
): MigrationSeriesResponse[] {
  const copy = [...series];
  copy.sort((a, b) => {
    const aActive = a.id === activeSeriesId ? 0 : 1;
    const bActive = b.id === activeSeriesId ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    const aSel = isSeriesSelectable(a.status) ? 0 : 1;
    const bSel = isSeriesSelectable(b.status) ? 0 : 1;
    if (aSel !== bSel) return aSel - bSel;
    return a.name.localeCompare(b.name);
  });
  return copy;
}

export interface SeriesSelectorDisplayRow {
  id: string;
  name: string;
  status: MigrationSeriesStatus;
  isActive: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  pendingCount: number;
}

/**
 * Project each series into what the UI actually renders. Keeps the template
 * free of derived-boolean churn.
 */
export function toDisplayRows(
  series: readonly MigrationSeriesResponse[],
  activeSeriesId: string | null,
  selectedSeriesId: string | null,
): SeriesSelectorDisplayRow[] {
  return orderSeriesForSelector(series, activeSeriesId).map((s) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    isActive: s.id === activeSeriesId,
    isSelectable: isSeriesSelectable(s.status),
    isSelected: s.id === selectedSeriesId,
    pendingCount: s.pending_count,
  }));
}

/**
 * The series id that will actually be sent (or displayed as chosen). In
 * read-only mode the active series always wins; in selectable mode the
 * caller's requested series wins as long as it is still selectable, else
 * the active series is the fallback.
 */
export function resolveEffectiveSeriesId(input: {
  mode: SeriesSelectorMode;
  activeSeriesId: string | null;
  requestedSeriesId: string | null;
  series: readonly MigrationSeriesResponse[];
}): string | null {
  if (input.mode === "read-only") return input.activeSeriesId;
  if (!input.requestedSeriesId) return input.activeSeriesId;
  const match = input.series.find((s) => s.id === input.requestedSeriesId);
  if (!match || !isSeriesSelectable(match.status)) return input.activeSeriesId;
  return match.id;
}
