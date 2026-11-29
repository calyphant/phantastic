import { useQueryClient } from "@tanstack/svelte-query";
import {
  browserClient,
  insertRow,
  tableRefusal,
  updateRow,
  workspace,
  type BaseEpochs,
  type RowsPageResponse,
  type TableRef,
  type TableRefusal,
  type WireRow,
} from "#lib/api/index.ts";
import type { CheckFailure } from "#lib/domain/values/check.ts";
import type { EditorSpec } from "#lib/domain/values/editor-kind.ts";
import { rowAddress } from "#lib/domain/tables/address.ts";
import { connectionsKeys } from "#lib/features/connections/keys.ts";
import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
import { tablesKeys } from "./keys.ts";
import { placeErrors, type PlacedErrors, type TableShape } from "./place-errors.ts";
import { toInsert, toUpdate, type RowDraft } from "./row-draft.ts";
import type { RowLock } from "./row-lock.svelte.ts";

// The one save path for a row, inline or from the panel (Phase 4 task 46, D14). The address comes
// from `rowAddress`, the epochs from `baseEpochs`; a saved update releases the lock and its answer
// replaces the row as read, and a saved insert is pinned at the top of the window until a refetch
// places it, since its sorted position is unknown. A refusal is placed by `placeErrors`, its
// actions are taken here, and the draft is kept (C14: nothing is retried by itself).

export interface SaveContext {
  workspaceId: string;
  ref: TableRef;
  pkColumns: readonly string[];
  sensitive: readonly string[];
  epochs: BaseEpochs | null;
  specs: Readonly<Record<string, EditorSpec>>;
  table: TableShape;
}

/** What an own update replaced and wrote, for its undo (D15). */
export interface UpdateRecord {
  identity: string;
  /** The row as written, for `row_version` of the undo. */
  written: WireRow;
  /** The changed columns as they were read, for `data` of the undo. */
  replaced: WireRow;
  /** Changed columns that cannot be undone: masked, so their old value was never read. */
  notUndoable: string[];
}

export type SaveOutcome =
  | { kind: "inserted"; row: WireRow }
  | { kind: "updated"; row: WireRow; record: UpdateRecord }
  | { kind: "nothing" }
  | { kind: "invalid"; errors: Record<string, CheckFailure> }
  | { kind: "refused"; refusal: TableRefusal; placed: PlacedErrors };

export interface SaveHooks {
  /** The key changed: drop the selection and the drafts' addresses (D18). */
  onForgetRows?: () => void;
  /** `STALE_SCHEMA`: writes wait for a reload of the structure. */
  onStale?: () => void;
  /** A new row landed: pin it at the top until the next refetch places it (D14). */
  onPinned?: (row: WireRow) => void;
  /** Rows changed by one's own write: read the window again (D13). */
  onWritten?: () => void;
}

export function createSaveRow(context: () => SaveContext, hooks: SaveHooks = {}) {
  const queryClient = useQueryClient();

  /** Put a saved row in place of the row as read, in whichever held page has it. */
  function replaceRead(before: WireRow, after: WireRow) {
    const { workspaceId, ref, pkColumns } = context();
    const sameKey = (row: WireRow) =>
      pkColumns.length > 0 &&
      pkColumns.every((c) => JSON.stringify(row[c]) === JSON.stringify(before[c]));
    queryClient.setQueriesData<RowsPageResponse>(
      {
        queryKey: tablesKeys.rowsOf(
          workspace(workspaceId),
          ref.connectionId,
          ref.schema,
          ref.table
        ),
      },
      (page) =>
        page && page.rows.some(sameKey)
          ? { ...page, rows: page.rows.map((row) => (sameKey(row) ? after : row)) }
          : page
    );
  }

  function act(placed: PlacedErrors) {
    const { workspaceId, ref } = context();
    const scope = workspace(workspaceId);
    for (const action of placed.actions) {
      if (action === "refetch_pk") {
        void queryClient.invalidateQueries({
          queryKey: tablesKeys.pk(scope, ref.connectionId, ref.schema, ref.table),
        });
      } else if (action === "refetch_structure") {
        void queryClient.invalidateQueries({
          queryKey: tablesKeys.detail(scope, ref.connectionId, ref.schema, ref.table),
        });
      } else if (action === "forget_rows") hooks.onForgetRows?.();
      else if (action === "mark_stale") hooks.onStale?.();
      else if (action === "refetch_connection") {
        void queryClient.invalidateQueries({
          queryKey: connectionsKeys.detail(workspaceId, ref.connectionId),
        });
      }
    }
  }

  const insert = createIntentMutation(
    ({ data, epochs }: { data: WireRow; epochs: BaseEpochs }) => {
      const { workspaceId, ref } = context();
      return insertRow(browserClient(workspace(workspaceId)), ref, data, epochs);
    },
    { idempotent: false }
  );
  const update = createIntentMutation(
    ({
      address,
      body,
      epochs,
    }: {
      address: Parameters<typeof updateRow>[2];
      body: Parameters<typeof updateRow>[3];
      epochs: BaseEpochs;
    }) => {
      const { workspaceId, ref } = context();
      return updateRow(browserClient(workspace(workspaceId)), ref, address, body, epochs);
    },
    { idempotent: false }
  );

  function refused(error: unknown): SaveOutcome {
    const refusal = tableRefusal(error);
    const placed = placeErrors(refusal, context().table);
    act(placed);
    return { kind: "refused", refusal, placed };
  }

  async function save(draft: RowDraft, lock?: RowLock): Promise<SaveOutcome> {
    const { pkColumns, sensitive, epochs, specs } = context();
    // Every way out that sends nothing hands the lock back: a hold with no edit behind it would
    // be renewed every 15 seconds for as long as the page stays open (D12).
    const nothing = async (): Promise<SaveOutcome> => {
      await lock?.release();
      return { kind: "nothing" };
    };
    if (!epochs) return nothing();

    if (draft.mode === "new") {
      const built = toInsert(draft.fields, specs, sensitive);
      if (!built.ok) return { kind: "invalid", errors: built.errors };
      try {
        const row = await insert.submit({ data: built.body, epochs });
        hooks.onPinned?.(row);
        hooks.onWritten?.();
        return { kind: "inserted", row };
      } catch (error) {
        return refused(error);
      }
    }

    const read = draft.read;
    if (!read) return nothing();
    const address = rowAddress(pkColumns, read, sensitive);
    if (address.kind === "none") return nothing();
    const built = toUpdate(draft.fields, read, sensitive, specs);
    if (!built.ok) return { kind: "invalid", errors: built.errors };
    if (Object.keys(built.body.data).length === 0) return nothing();
    try {
      const row = await update.submit({ address, body: built.body, epochs });
      await lock?.release();
      replaceRead(read, row);
      hooks.onWritten?.();
      const changed = Object.keys(built.body.data);
      return {
        kind: "updated",
        row,
        record: {
          identity: draft.identity,
          written: Object.fromEntries(Object.entries(row).filter(([c]) => !sensitive.includes(c))),
          replaced: Object.fromEntries(
            changed.filter((c) => !sensitive.includes(c)).map((c) => [c, read[c]])
          ),
          notUndoable: changed.filter((c) => sensitive.includes(c)),
        },
      };
    } catch (error) {
      return refused(error);
    }
  }

  return {
    save,
    /** A save is in flight: Save is disabled and a second submit sends nothing. */
    get pending() {
      return insert.pending || update.pending;
    },
    replaceRead,
    act,
  };
}

export type SaveRow = ReturnType<typeof createSaveRow>;
