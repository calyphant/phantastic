import type { ColumnInfo, WireRow } from "#lib/api/index.ts";
import { writable } from "#lib/domain/values/editor-kind.ts";
import { UNTOUCHED, type FieldValue } from "#lib/features/values/field-value.ts";
import { blankFields, startValue, type RowDraft } from "./row-draft.ts";

// Unsaved edits, apart from the rows read (Phase 4 D7, D13). Drafts are keyed by `rowIdentity`,
// so a refetch of the window, which replaces the rows, never overwrites what the person typed.
// One existing row is in edit at a time (D12); a new row's draft lives beside it.

export function createEditLayer() {
  let drafts = $state<Record<string, RowDraft>>({});
  let serial = 0;

  return {
    /** The draft of a row, if it is being edited. */
    draftOf(identity: string): RowDraft | undefined {
      return drafts[identity];
    },
    /** All drafts, for the "Unsaved" markers and the leave-page guard. */
    get all(): readonly RowDraft[] {
      return Object.values(drafts);
    },
    /**
     * Start editing an existing row; any other existing row's draft is dropped (D12). Each field
     * starts from its value as read, so the editors show it; an update sends only what then
     * differs. A masked or computed field starts untouched.
     */
    edit(
      identity: string,
      read: WireRow,
      columns: readonly ColumnInfo[],
      sensitive: readonly string[]
    ): RowDraft {
      const existing = drafts[identity];
      if (existing) return existing;
      const kept = Object.fromEntries(Object.entries(drafts).filter(([, d]) => d.mode === "new"));
      const fields = Object.fromEntries(
        columns.map((c) => [
          c.name,
          writable(c, "existing") ? startValue(c, read, sensitive.includes(c.name)) : UNTOUCHED,
        ])
      );
      const draft: RowDraft = { identity, mode: "existing", read, fields };
      drafts = { ...kept, [identity]: draft };
      return draft;
    },
    /** A new row's draft, with every column untouched. */
    create(columns: readonly ColumnInfo[]): RowDraft {
      serial += 1;
      const identity = `new:${serial}`;
      const draft: RowDraft = { identity, mode: "new", read: null, fields: blankFields(columns) };
      drafts = { ...drafts, [identity]: draft };
      return draft;
    },
    set(identity: string, column: string, value: FieldValue) {
      const draft = drafts[identity];
      if (!draft) return;
      drafts = {
        ...drafts,
        [identity]: { ...draft, fields: { ...draft.fields, [column]: value } },
      };
    },
    /** The row as read changed under the draft (a resolved conflict): keep the fields, swap it. */
    rebase(identity: string, read: WireRow) {
      const draft = drafts[identity];
      if (draft) drafts = { ...drafts, [identity]: { ...draft, read } };
    },
    discard(identity: string) {
      if (!(identity in drafts)) return;
      const { [identity]: _gone, ...rest } = drafts;
      void _gone;
      drafts = rest;
    },
    /**
     * The table's key changed (`PK_MISMATCH`, `NO_PRIMARY_KEY`): an existing row's draft names a
     * row the server no longer knows by that key, so those drafts go; a new row's stays (D18).
     */
    forgetAddresses() {
      drafts = Object.fromEntries(Object.entries(drafts).filter(([, d]) => d.mode === "new"));
    },
  };
}

export type EditLayer = ReturnType<typeof createEditLayer>;
