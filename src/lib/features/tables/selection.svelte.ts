import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { WireRow } from "#lib/api/index.ts";
import { BULK_DELETE_CAP, BULK_UPDATE_CAP } from "./bulk/bulk-body.ts";

// The rows chosen in the grid's selection column (Phase 4 task 49). A selection keeps each row as
// it was read, since bulk update sends it as `__version__` (D17), so a row stays selected while
// its page is evicted from the window. Only rows the window holds can be chosen. The caps of the
// bulk routes are reasons on the actions, never a silent cut (D16, D17).

export interface SelectedRow {
  identity: string;
  row: WireRow;
}

export type SelectionLimit = { kind: "too_many"; cap: number; count: number };

export function createSelection() {
  const entries = new SvelteMap<string, SelectedRow>();

  const keys = $derived(new SvelteSet(entries.keys()));
  const rows = $derived([...entries.values()]);
  const limitFor = (cap: number): SelectionLimit | null =>
    entries.size > cap ? { kind: "too_many", cap, count: entries.size } : null;

  return {
    get keys(): ReadonlySet<string> {
      return keys;
    },
    get rows(): readonly SelectedRow[] {
      return rows;
    },
    get size() {
      return entries.size;
    },
    /** Why bulk delete cannot take this selection, or `null`. */
    get deleteLimit() {
      return limitFor(BULK_DELETE_CAP);
    },
    /** Why bulk update cannot take this selection, or `null`. */
    get updateLimit() {
      return limitFor(BULK_UPDATE_CAP);
    },
    /**
     * The grid's new set of keys. A key already chosen keeps its row as read; a new one takes
     * the row the window holds for it, and one the window no longer holds is not chosen.
     */
    choose(next: ReadonlySet<string>, find: (identity: string) => WireRow | undefined) {
      const chosen: SelectedRow[] = [];
      for (const identity of next) {
        const row = entries.get(identity)?.row ?? find(identity);
        if (row) chosen.push({ identity, row });
      }
      entries.clear();
      for (const entry of chosen) entries.set(entry.identity, entry);
    },
    /** Drop rows that are gone (deleted, or left out of a bulk update). */
    remove(identities: Iterable<string>) {
      for (const identity of identities) entries.delete(identity);
    },
    clear() {
      entries.clear();
    },
  };
}
