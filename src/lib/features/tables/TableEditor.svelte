<script lang="ts">
  import CircleDotIcon from "@lucide/svelte/icons/circle-dot";
  import LockIcon from "@lucide/svelte/icons/lock";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import PencilLineIcon from "@lucide/svelte/icons/pencil-line";
  import PanelRightOpenIcon from "@lucide/svelte/icons/panel-right-open";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import XIcon from "@lucide/svelte/icons/x";
  import type { Snippet } from "svelte";
  import { toast } from "svelte-sonner";
  import { beforeNavigate, goto } from "$app/navigation";
  import {
    browserClient,
    tableRefusal,
    updateRow,
    workspace,
    type ColumnInfo,
    type WireRow,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.ts";
  import { DEFAULT, type CellInput } from "#lib/domain/values/encode.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { rowAddress, rowIdentity } from "#lib/domain/tables/address.ts";
  import { writable } from "#lib/domain/values/editor-kind.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { formatCell } from "./cell-format.ts";
  import { createEditLayer } from "./edit-layer.svelte.ts";
  import Cell from "./grid/Cell.svelte";
  import Grid from "./grid/Grid.svelte";
  import InlineCell from "./grid/InlineCell.svelte";
  import type { GridState } from "./grid/grid-state.svelte.ts";
  import { blockerMessage, refusalMessage, rowLockedMessage } from "./messages.ts";
  import { placeErrors } from "./place-errors.ts";
  import { isDirty } from "./row-draft.ts";
  import { createRowLock } from "./row-lock.svelte.ts";
  import RowPanel from "./row-panel/RowPanel.svelte";
  import type { WindowRow } from "./rows-window.svelte.ts";
  import { createSaveRow, type SaveOutcome, type UpdateRecord } from "./save-row.svelte.ts";
  import { undoPlan } from "./undo.ts";
  import BulkDeleteDialog from "./bulk/BulkDeleteDialog.svelte";
  import BulkEditPanel from "./bulk/BulkEditPanel.svelte";
  import { bulkLimitMessage } from "./bulk/messages.ts";
  import DeleteRowDialog from "./delete/DeleteRowDialog.svelte";
  import ExportMenu from "./grid/ExportMenu.svelte";
  import type { ColumnStructure } from "./grid/structure.ts";
  import { createSelection } from "./selection.svelte.ts";

  // The table editor (Phase 4 tasks 40 to 48): the grid with its edit layer, the row lock, the
  // one save path, the row panel and the undo toast. One row is in edit at a time, inline or in
  // the panel, and its lock is held while it is (D12).

  let {
    grid,
    workspaceId,
    canPing,
    actions,
    structure,
  }: {
    grid: GridState;
    workspaceId: string;
    canPing: boolean;
    /** More controls for the grid's toolbar (export, bulk actions). */
    actions?: Snippet;
    /** The column menu's schema items, which open the page's Structure panel (task 45). */
    structure?: ColumnStructure;
  } = $props();

  const host = usePanelHost();
  const layer = createEditLayer();
  const selection = createSelection();
  const lock = createRowLock(() => ({ workspaceId, ref: grid.ref }));
  const locale = $derived(getLocale());

  /** New rows saved here, shown at the top until a refetch places them (D14). */
  let pinnedRows = $state<{ row: WireRow; at: number }[]>([]);
  const pinned = $derived(
    pinnedRows.filter((entry) => entry.at > grid.rows.updatedAt).map((entry) => entry.row)
  );

  const saver = createSaveRow(
    () => ({
      workspaceId,
      ref: grid.ref,
      pkColumns: grid.pkColumns,
      sensitive: grid.sensitive,
      epochs: grid.epochs,
      specs: grid.specs,
      table: grid.shape,
    }),
    {
      onForgetRows: () => {
        layer.forgetAddresses();
        selection.clear();
      },
      onStale: () => grid.markStale(),
      onPinned: (row) => (pinnedRows = [{ row, at: Date.now() }, ...pinnedRows]),
      onWritten: () => grid.rows.refresh(),
    }
  );

  const canWrite = $derived(grid.blocker === null && !grid.structureChanged);

  /** Why a write cannot be sent now, in the person's terms, or `null` when it can. */
  const writeRefusal = (): string | null => {
    if (grid.structureChanged) return m.grid_structure_changed_description();
    return grid.blocker ? blockerMessage(grid.blocker) : null;
  };

  // A `429` on an inline save holds Enter for `Retry-After`, as the row panel's Save does.
  const wait = createWait();
  $effect(() => () => wait.dispose());
  const identityOf = (entry: WindowRow) => rowIdentity(entry.lockKey, grid.pkColumns, entry.row);

  /** The cell being edited in place, if any, with the row it belongs to. */
  let inline = $state<{
    entry: WindowRow;
    identity: string;
    column: string;
    error: string | null;
  } | null>(null);

  /** The kinds whose editor fits a cell; the rest open the row panel (spreadsheet.md). */
  const INLINE = new Set([
    "boolean",
    "integer",
    "numeric",
    "float",
    "text",
    "enum",
    "uuid",
    "address",
    "sparsevec",
    "unchecked",
  ]);
  const fitsInline = (column: ColumnInfo) => {
    const kind = grid.specs[column.name]?.editor.kind;
    return kind !== undefined && INLINE.has(kind);
  };

  let table = $state<{
    focusActive: (move?: "stay" | "down" | "right") => Promise<void>;
    copy: () => Promise<boolean>;
  }>();

  /** Claim the row's lock; on another member's hold, say who and stop (D11). */
  async function claimFor(entry: WindowRow): Promise<boolean> {
    const address = rowAddress(grid.pkColumns, entry.row, grid.sensitive);
    if (address.kind === "none") return false;
    const state = await lock.claim(address);
    // A later claim, or a cancel, came first: that one decides what is edited.
    if (state.kind === "superseded") return false;
    if (state.kind === "held_by_other") {
      toast.warning(rowLockedMessage(state.holder?.user_email ?? null, state.ttl));
      return false;
    }
    if (state.kind === "failed") {
      toast.error(refusalMessage(state.refusal));
      return false;
    }
    return true;
  }

  /**
   * Edit a cell in place, from Enter, F2 or a double click, always starting from the value as
   * read: a stray key never starts an edit. A cell whose editor does not fit opens the row panel.
   */
  async function startInline(entry: WindowRow, columnName: string) {
    const column = grid.columns.find((c) => c.name === columnName);
    if (!column || !canWrite) return;
    if (!writable(column, "existing") || !fitsInline(column)) {
      await openRow(entry);
      return;
    }
    const identity = identityOf(entry);
    if (inline?.identity !== identity && !(await claimFor(entry))) return;
    layer.edit(identity, entry.row, grid.columns, grid.sensitive);
    inline = { entry, identity, column: columnName, error: null };
  }

  async function finishInline(key: "save" | "cancel" | "next") {
    const current = inline;
    if (!current) return;
    const draft = layer.draftOf(current.identity);
    if (key === "cancel" || !draft) {
      layer.discard(current.identity);
      inline = null;
      void table?.focusActive("stay");
      await lock.release();
      return;
    }
    // The draft and the lock stay: the person reloads the structure, or presses Escape.
    const blocked = writeRefusal();
    if (blocked !== null || wait.waiting) {
      inline = {
        ...current,
        error: blocked ?? refusalMessage({ kind: "rate_limited", retryAfter: wait.seconds }),
      };
      return;
    }
    const outcome = await saver.save(draft, lock);
    if (outcome.kind === "refused" && outcome.placed.retryAfter) {
      wait.start(outcome.placed.retryAfter);
    }
    if (outcome.kind === "refused" || outcome.kind === "invalid") {
      inline = {
        ...current,
        error:
          outcome.kind === "refused"
            ? (outcome.placed.fields[current.column] ?? outcome.placed.panel[0] ?? null)
            : null,
      };
      if (outcome.kind === "refused" && outcome.refusal.kind === "stale_row") {
        // A conflict needs the side-by-side view: the row moves to the panel, draft and all.
        inline = null;
        openPanel(current.identity, draft.read);
      }
      return;
    }
    layer.discard(current.identity);
    announce(outcome);
    inline = null;
    // As in a sheet: Enter moves down a row, Tab moves to the next column.
    void table?.focusActive(key === "next" ? "right" : "down");
  }

  async function openRow(entry: WindowRow) {
    if (!canWrite) return;
    const identity = identityOf(entry);
    inline = null;
    if (!(await claimFor(entry))) return;
    layer.edit(identity, entry.row, grid.columns, grid.sensitive);
    openPanel(identity, entry.row);
  }

  function newRow() {
    const draft = layer.create(grid.columns);
    openPanel(draft.identity, null);
  }

  function openPanel(identity: string, read: WireRow | null) {
    if (!host) return;
    const table = grid.ref.table;
    host.open({
      id: `row:${identity}`,
      title: read ? m.row_panel_edit_title({ table }) : m.row_panel_new_title({ table }),
      content: panel,
      dirty: () => {
        const draft = layer.draftOf(identity);
        return draft ? isDirty(draft, grid.specs, grid.sensitive) : false;
      },
      onClose: () => {
        layer.discard(identity);
        if (read) void lock.release();
      },
    });
    panelIdentity = identity;
  }

  let panelIdentity = $state<string | null>(null);

  // --- Deleting and the bulk actions (tasks 49 to 52) ---------------------------------------

  /** Only a keyed table can be chosen from: every bulk route names rows by their key. */
  const canSelect = $derived(canWrite && grid.pkColumns.length > 0);

  function chooseRows(keys: Set<string>) {
    const loaded = new Map(grid.rows.loaded().map((entry) => [identityOf(entry), entry.row]));
    selection.choose(keys, (identity) => loaded.get(identity));
  }

  /** How a row is named in a dialog: its display value, or its key when that is masked. */
  function labelOf(row: WireRow): string {
    const display = grid.pk?.display_column;
    if (display && !grid.sensitive.includes(display) && row[display] != null) {
      return String(row[display]);
    }
    return grid.pkColumns.map((c) => String(row[c] ?? "")).join(", ");
  }

  let deleting = $state<{ row: WireRow; identity: string } | null>(null);
  let deleteOpen = $state(false);

  function deleteRowOf(row: WireRow, identity: string) {
    if (!canWrite) return;
    deleting = { row, identity };
    deleteOpen = true;
  }

  function onDeleted() {
    const gone = deleting;
    toast.success(m.delete_row_done());
    if (gone) {
      selection.remove([gone.identity]);
      layer.discard(gone.identity);
      if (panelIdentity === gone.identity) host?.close();
    }
    grid.rows.refresh();
  }

  let bulkDeleteOpen = $state(false);

  /**
   * One cell set from the right-click menu (NULL or DEFAULT): the same lock, save path, refusal
   * handling and undo as an edit in the cell.
   */
  async function setCell(entry: WindowRow, column: ColumnInfo, value: CellInput) {
    if (!canWrite || !writable(column, "existing")) return;
    const identity = identityOf(entry);
    if (layer.draftOf(identity)) return;
    if (!(await claimFor(entry))) return;
    layer.edit(identity, entry.row, grid.columns, grid.sensitive);
    layer.set(identity, column.name, value);
    const draft = layer.draftOf(identity);
    const outcome = draft ? await saver.save(draft, lock) : { kind: "nothing" as const };
    layer.discard(identity);
    if (outcome.kind === "refused") {
      toast.error(
        outcome.placed.fields[column.name] ??
          outcome.placed.panel[0] ??
          refusalMessage(outcome.refusal)
      );
    } else if (outcome.kind === "invalid") {
      toast.error(refusalMessage({ kind: "unknown" }));
    } else {
      announce(outcome);
    }
    if (outcome.kind !== "updated") await lock.release();
  }

  function openBulkEdit() {
    if (!host || selection.size === 0) return;
    host.open({
      id: "bulk-edit",
      title: m.bulk_edit_title({
        count: new Intl.NumberFormat(locale).format(selection.size),
        table: grid.ref.table,
      }),
      content: bulkPanel,
    });
  }

  /** The toast after a save, with Undo for one's own update (D15). */
  function announce(outcome: SaveOutcome) {
    if (outcome.kind === "inserted") toast.success(m.row_panel_inserted());
    else if (outcome.kind === "updated") {
      const plan = undoPlan(outcome.record, grid.columns);
      toast.success(m.tables_row_saved(), {
        action: plan ? { label: m.undo(), onClick: () => void undo(outcome.record) } : undefined,
      });
    }
  }

  async function undo(record: UpdateRecord) {
    const plan = undoPlan(record, grid.columns);
    // Undo is a write like any other: it waits on the same blockers and the drawn structure.
    const blocked = writeRefusal();
    if (blocked !== null) {
      toast.warning(m.undo_failed(), { description: blocked });
      return;
    }
    const epochs = grid.epochs;
    if (!plan || !epochs) return;
    const address = rowAddress(grid.pkColumns, record.written, grid.sensitive);
    if (address.kind === "none") return;
    try {
      const row = await updateRow(
        browserClient(workspace(workspaceId)),
        grid.ref,
        address,
        plan.update,
        epochs
      );
      saver.replaceRead(record.written, row);
      grid.rows.refresh();
      toast.success(m.undo_done(), {
        description:
          plan.leftAsIs.length > 0
            ? m.undo_left_as_is({ columns: plan.leftAsIs.join(", ") })
            : undefined,
      });
    } catch (error) {
      const refusal = tableRefusal(error);
      if (refusal.kind === "stale_row") {
        toast.warning(
          m.undo_stale({ columns: refusal.conflicts.map((c) => c.column).join(", ") }),
          {
            action: { label: m.undo_reload(), onClick: () => grid.rows.refresh() },
          }
        );
      } else if (refusal.kind === "row_locked") {
        toast.warning(rowLockedMessage(refusal.holder?.user_email ?? null, refusal.ttl));
      } else {
        // `STALE_SCHEMA`, a key change or an access refusal does what it does on any save.
        saver.act(placeErrors(refusal, grid.shape));
        toast.error(m.undo_failed(), { description: refusalMessage(refusal) });
      }
    }
  }

  // Leaving the page with an unsaved row asks first; a reload or a closed tab gets the browser's
  // own question.
  const anyDirty = () => layer.all.some((draft) => isDirty(draft, grid.specs, grid.sensitive));
  let leaving = $state<string | null>(null);
  beforeNavigate((navigation) => {
    if (leaving === "confirmed" || !anyDirty()) return;
    if (navigation.type === "leave") {
      navigation.cancel();
      return;
    }
    navigation.cancel();
    leaving = navigation.to?.url.href ?? null;
  });
  $effect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (anyDirty()) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  });

  function markOf(entry: WindowRow) {
    const identity = identityOf(entry);
    if (lock.editing && (inline?.identity === identity || panelIdentity === identity)) {
      return { kind: "mine" as const };
    }
    const mark = grid.presence.markOf(entry.lockKey);
    if (mark && !mark.mine) return { kind: "other" as const, mark };
    if (layer.draftOf(identity)) return { kind: "unsaved" as const };
    return null;
  }
</script>

{#snippet panel()}
  {#if panelIdentity}
    <RowPanel
      {grid}
      {layer}
      identity={panelIdentity}
      {saver}
      lock={layer.draftOf(panelIdentity)?.mode === "existing" ? lock : undefined}
      onclose={() => host?.close()}
      onsaved={announce}
      onanother={() => {
        const next = layer.create(grid.columns);
        panelIdentity = next.identity;
      }}
      ondelete={() => {
        const read = panelIdentity ? layer.draftOf(panelIdentity)?.read : null;
        if (read && panelIdentity) deleteRowOf(read, panelIdentity);
      }}
    />
  {/if}
{/snippet}

{#snippet cellMenu(entry: WindowRow, column: ColumnInfo | null)}
  {@const editable = canWrite && column !== null && writable(column, "existing")}
  {#if editable && column}
    <ContextMenu.Item onSelect={() => void startInline(entry, column.name)}>
      <PencilIcon aria-hidden="true" />{m.cell_menu_edit()}
      <ContextMenu.Shortcut>Enter</ContextMenu.Shortcut>
    </ContextMenu.Item>
  {/if}
  {#if canWrite}
    <ContextMenu.Item onSelect={() => void openRow(entry)}>
      <PanelRightOpenIcon aria-hidden="true" />{m.cell_menu_open_row()}
    </ContextMenu.Item>
  {/if}
  {#if editable && column && column.nullable && entry.row[column.name] !== null}
    <ContextMenu.Item onSelect={() => void setCell(entry, column, null)}>
      <span aria-hidden="true" class="w-4 text-center font-mono text-[10px]">∅</span>
      {m.cell_menu_set_null()}
    </ContextMenu.Item>
  {/if}
  {#if editable && column && (column.default != null || column.identity != null)}
    <ContextMenu.Item onSelect={() => void setCell(entry, column, DEFAULT)}>
      <RotateCcwIcon aria-hidden="true" />{m.cell_menu_reset_default()}
    </ContextMenu.Item>
  {/if}
  {#if canWrite && grid.pkColumns.length > 0}
    <ContextMenu.Separator />
    <ContextMenu.Item
      variant="destructive"
      onSelect={() => deleteRowOf(entry.row, identityOf(entry))}
      data-testid="cell-menu-delete"
    >
      <Trash2Icon aria-hidden="true" />{m.cell_menu_delete_row()}
    </ContextMenu.Item>
  {/if}
{/snippet}

{#snippet bulkPanel()}
  <BulkEditPanel
    {grid}
    {workspaceId}
    rows={selection.rows}
    {saver}
    onclose={() => host?.close()}
    ondone={(updated) => {
      selection.remove(updated);
      grid.rows.refresh();
    }}
  />
{/snippet}

{#snippet overlay(entry: WindowRow, column: ColumnInfo)}
  {@const identity = identityOf(entry)}
  {#if inline && inline.identity === identity && inline.column === column.name}
    <InlineCell
      {grid}
      {layer}
      {identity}
      {column}
      error={inline.error}
      onkey={(key) => void finishInline(key)}
    />
  {:else}
    <Cell
      display={formatCell(column, entry.row[column.name], {
        sensitive: grid.sensitive.includes(column.name),
        locale,
        zone: undefined,
      })}
    />
  {/if}
{/snippet}

{#snippet marker(entry: WindowRow)}
  {@const mark = markOf(entry)}
  {#if canWrite && mark?.kind !== "other"}
    <button
      type="button"
      tabindex="-1"
      class="mr-1 rounded p-0.5 text-text-muted opacity-0 group-hover/row:opacity-100 hover:text-brand focus-visible:opacity-100"
      aria-label={m.grid_open_row({ row: entry.index + 1 })}
      onclick={() => void openRow(entry)}
      data-testid="open-row"><PencilIcon class="size-3" aria-hidden="true" /></button
    >
  {/if}
  {#if mark?.kind === "mine"}
    <Tooltip.Hint text={m.grid_editing_by_me()} focusable={false}>
      <span class="mr-1 text-brand" data-testid="mark-mine">
        <CircleDotIcon class="size-3" aria-hidden="true" /><span class="sr-only"
          >{m.grid_editing_by_me()}</span
        >
      </span>
    </Tooltip.Hint>
  {:else if mark?.kind === "other"}
    {@const text = mark.mark.email
      ? mark.mark.claimedAt
        ? m.tables_row_editing_other_since({
            email: mark.mark.email,
            since: formatRelative(mark.mark.claimedAt, Date.now(), locale) ?? "",
          })
        : m.tables_row_editing_other({ email: mark.mark.email })
      : m.tables_row_editing_anonymous()}
    <Tooltip.Hint {text} focusable={false}>
      <span class="mr-1 text-warning" data-testid="mark-other">
        <LockIcon class="size-3" aria-hidden="true" /><span class="sr-only">{text}</span>
      </span>
    </Tooltip.Hint>
  {:else if mark?.kind === "unsaved"}
    <Tooltip.Hint text={m.grid_unsaved_row()} focusable={false}>
      <span class="mr-1 text-text-secondary" data-testid="mark-unsaved">
        <PencilIcon class="size-3" aria-hidden="true" /><span class="sr-only"
          >{m.grid_unsaved_row()}</span
        >
      </span>
    </Tooltip.Hint>
  {/if}
{/snippet}

{#if pinned.length > 0}
  <section
    aria-label={m.grid_new_rows()}
    class="mb-2 rounded-md border bg-surface-subtle p-2 text-xs"
    data-testid="pinned-rows"
  >
    <h3 class="mb-1 font-medium">{m.grid_new_rows()}</h3>
    <ul class="flex flex-col gap-1">
      {#each pinned as row, index (index)}
        <li class="flex flex-wrap items-center gap-2 font-mono">
          <span class="rounded bg-brand/10 px-1 text-brand">{m.tables_row_new()}</span>
          {#each grid.columns.slice(0, 4) as column (column.name)}
            <span
              ><span class="text-text-secondary">{column.name}:</span>
              <Cell
                display={formatCell(column, row[column.name], {
                  sensitive: grid.sensitive.includes(column.name),
                  locale,
                  zone: undefined,
                })}
              /></span
            >
          {/each}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<Grid
  {grid}
  {workspaceId}
  {canPing}
  {structure}
  cellOverlay={overlay}
  rowMarker={marker}
  onCellActivate={(entry, column) => void startInline(entry, column)}
  editingText={(entry, column) => {
    if (inline?.column !== column || inline.identity !== identityOf(entry)) return null;
    const value = layer.draftOf(inline.identity)?.fields[column];
    return typeof value === "string" ? value : null;
  }}
  bind:table
  {cellMenu}
  selected={canSelect ? selection.keys : undefined}
  onSelectionChange={canSelect ? chooseRows : undefined}
>
  {#snippet toolbar()}
    {#if selection.size > 0}
      <div
        class="flex flex-wrap items-center gap-2 rounded-md border bg-surface-subtle px-2 py-1"
        role="group"
        aria-label={m.bulk_count({ count: new Intl.NumberFormat(locale).format(selection.size) })}
        data-testid="selection-bar"
      >
        <span class="text-xs font-medium" data-testid="selection-count"
          >{m.bulk_count({ count: new Intl.NumberFormat(locale).format(selection.size) })}</span
        >
        <Button
          size="sm"
          variant="outline"
          disabled={selection.updateLimit !== null}
          onclick={openBulkEdit}
          data-testid="bulk-edit-open"
        >
          <PencilLineIcon aria-hidden="true" />{m.bulk_edit_action()}
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="text-destructive hover:text-destructive"
          disabled={selection.deleteLimit !== null}
          onclick={() => (bulkDeleteOpen = true)}
          data-testid="bulk-delete-open"
        >
          <Trash2Icon aria-hidden="true" />{m.bulk_delete_open()}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onclick={() => selection.clear()}
          aria-label={m.bulk_clear()}><XIcon aria-hidden="true" /></Button
        >
        {#if selection.deleteLimit || selection.updateLimit}
          <span class="text-xs text-text-secondary" data-testid="selection-limit">
            {bulkLimitMessage(
              "too_many",
              selection.deleteLimit ? "delete" : "update",
              selection.size
            )}
          </span>
        {/if}
      </div>
    {/if}
    {@render actions?.()}
    {#if grid.canExport}
      <ExportMenu {grid} {workspaceId} />
    {/if}
    {#if canWrite}
      <Button size="sm" onclick={newRow} data-testid="new-row">
        <PlusIcon aria-hidden="true" />{m.grid_new_row()}
      </Button>
    {/if}
  {/snippet}
</Grid>

<DeleteRowDialog
  bind:open={deleteOpen}
  {grid}
  {workspaceId}
  row={deleting?.row ?? null}
  label={deleting ? labelOf(deleting.row) : ""}
  ondeleted={onDeleted}
/>

<BulkDeleteDialog
  bind:open={bulkDeleteOpen}
  {grid}
  {workspaceId}
  rows={selection.rows.map((entry) => entry.row)}
  ondeleted={(count) => {
    toast.success(m.bulk_delete_done({ count: new Intl.NumberFormat(locale).format(count) }));
    selection.clear();
    grid.rows.refresh();
  }}
  onkeychanged={() => {
    selection.clear();
    layer.forgetAddresses();
  }}
/>

<ConfirmDialog
  bind:open={
    () => leaving !== null && leaving !== "confirmed",
    (open) => !open && leaving !== "confirmed" && (leaving = null)
  }
  title={m.grid_leave_title()}
  target={grid.ref.table}
  consequence={m.row_panel_leave()}
  confirmLabel={m.grid_leave_confirm()}
  onConfirm={() => {
    const to = leaving;
    leaving = "confirmed";
    for (const draft of layer.all) layer.discard(draft.identity);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the URL SvelteKit gave us
    if (to) void goto(to);
  }}
/>
