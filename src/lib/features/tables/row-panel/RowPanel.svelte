<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import type { StaleRowConflict, WireRow } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { checkField } from "#lib/domain/values/check.ts";
  import { isComputed, writable } from "#lib/domain/values/editor-kind.ts";
  import { valueRefusalMessage } from "#lib/features/values/messages.ts";
  import FieldEditor from "#lib/features/values/FieldEditor.svelte";
  import { isUntouched } from "#lib/features/values/field-value.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { formatCell } from "../cell-format.ts";
  import type { EditLayer } from "../edit-layer.svelte.ts";
  import Cell from "../grid/Cell.svelte";
  import type { GridState } from "../grid/grid-state.svelte.ts";
  import { rowLockedMessage } from "../messages.ts";
  import type { PlacedErrors } from "../place-errors.ts";
  import { startValue } from "../row-draft.ts";
  import type { RowLock } from "../row-lock.svelte.ts";
  import type { SaveOutcome, SaveRow } from "../save-row.svelte.ts";
  import ConflictView from "./ConflictView.svelte";

  // A row in the slide-in panel (Phase 4 task 40): a new row, or a whole existing row. Each
  // writable column gets its field editor; computed columns are hidden on a new row and read-only
  // on an existing one, and the key is locked on an existing row. The table's check constraints
  // are listed as "Rules". One save at a time; a refusal lands on its field, its rule or the top.

  let {
    grid,
    layer,
    identity,
    saver,
    lock,
    onclose,
    onsaved,
    onanother,
    ondelete,
  }: {
    grid: GridState;
    layer: EditLayer;
    identity: string;
    saver: SaveRow;
    /** The row's lock, for an existing row. */
    lock?: RowLock;
    onclose: () => void;
    onsaved: (outcome: SaveOutcome) => void;
    /** "Save and add another": a new draft in the same panel. */
    onanother: () => void;
    /** Delete this existing row, through its preview (D16). */
    ondelete?: () => void;
  } = $props();

  const draft = $derived(layer.draftOf(identity));
  const mode = $derived(draft?.mode ?? "new");
  const locale = $derived(getLocale());
  const wait = createWait();
  $effect(() => () => wait.dispose());

  let placed = $state<PlacedErrors | null>(null);
  let localErrors = $state<Record<string, string>>({});
  let conflicts = $state<StaleRowConflict[] | null>(null);

  const shownColumns = $derived(
    grid.columns.filter((c) => (mode === "new" ? !isComputed(c) : true))
  );
  const locked = $derived(lock?.state.kind === "held_by_other");
  const blocked = $derived(
    grid.blocker !== null || grid.structureChanged || locked || saver.pending || wait.waiting
  );

  /** Errors the person can fix before sending: each touched field checked as its column. */
  function checkAll(): boolean {
    if (!draft) return false;
    const errors: Record<string, string> = {};
    for (const column of grid.columns) {
      const value = draft.fields[column.name];
      if (value === undefined || isUntouched(value)) continue;
      const spec = grid.specs[column.name];
      if (!spec) continue;
      const checked = checkField(spec, value);
      if (!checked.ok) errors[column.name] = valueRefusalMessage(checked.reason);
    }
    localErrors = errors;
    return Object.keys(errors).length === 0;
  }

  async function submit(another: boolean) {
    if (!draft || blocked) return;
    placed = null;
    if (!checkAll()) return;
    const outcome = await saver.save(draft, lock);
    if (outcome.kind === "invalid") {
      localErrors = Object.fromEntries(
        Object.entries(outcome.errors).map(([c, reason]) => [c, valueRefusalMessage(reason)])
      );
      return;
    }
    if (outcome.kind === "refused") {
      if (outcome.refusal.kind === "stale_row") {
        conflicts = outcome.refusal.conflicts;
        return;
      }
      placed = outcome.placed;
      if (outcome.placed.retryAfter) wait.start(outcome.placed.retryAfter);
      return;
    }
    layer.discard(identity);
    onsaved(outcome);
    if (another && outcome.kind === "inserted") onanother();
    else onclose();
  }

  /** The person chose per column; the row as read becomes the saved one for those columns. */
  function resolve(choice: Record<string, "mine" | "live">) {
    if (!draft?.read || !conflicts) return;
    const live: WireRow = { ...draft.read };
    for (const conflict of conflicts) live[conflict.column] = conflict.actual;
    layer.rebase(identity, live);
    for (const conflict of conflicts) {
      const column = grid.columns.find((c) => c.name === conflict.column);
      if (column && choice[conflict.column] === "live") {
        layer.set(
          identity,
          column.name,
          startValue(column, live, grid.sensitive.includes(column.name))
        );
      }
    }
    conflicts = null;
  }

  /** The person's values, encoded, for the conflict view. */
  const mine = $derived.by((): Record<string, unknown> => {
    if (!draft || !conflicts) return {};
    const out: Record<string, unknown> = {};
    for (const conflict of conflicts) {
      const value = draft.fields[conflict.column];
      const spec = grid.specs[conflict.column];
      if (value === undefined || isUntouched(value) || !spec) continue;
      const checked = checkField(spec, value);
      if (
        checked.ok &&
        JSON.stringify(checked.wire) !== JSON.stringify(draft.read?.[conflict.column])
      ) {
        out[conflict.column] = checked.wire;
      }
    }
    return out;
  });

  const errorFor = (name: string) => placed?.fields[name] ?? localErrors[name] ?? null;
</script>

{#if draft}
  <form
    class="flex flex-col gap-4"
    onsubmit={(event) => {
      event.preventDefault();
      void submit(false);
    }}
    data-testid="row-panel"
    aria-busy={saver.pending}
  >
    {#if lock?.state.kind === "held_by_other"}
      <Alert.Root data-testid="row-held">
        <CircleAlertIcon aria-hidden="true" />
        <Alert.Title
          >{rowLockedMessage(lock.state.holder?.user_email ?? null, lock.state.ttl)}</Alert.Title
        >
      </Alert.Root>
    {:else if lock?.state.kind === "lapsed"}
      <p role="status" class="text-sm text-text-secondary" data-testid="lock-lapsed">
        {m.tables_row_lapsed()}
      </p>
    {:else if lock?.state.kind === "held" && lock.state.presenceOff}
      <p role="status" class="text-xs text-text-secondary" data-testid="presence-off">
        {m.tables_row_presence_off()}
      </p>
    {/if}

    {#if placed && placed.panel.length > 0}
      <Alert.Root variant="destructive" data-testid="panel-errors">
        <CircleAlertIcon aria-hidden="true" />
        <Alert.Description>
          <ul class="flex flex-col gap-1">
            {#each placed.panel as line, index (index)}<li>{line}</li>{/each}
          </ul>
        </Alert.Description>
      </Alert.Root>
    {/if}

    {#if conflicts}
      <ConflictView {conflicts} columns={grid.columns} {mine} onresolve={resolve} />
    {/if}

    {#each shownColumns as column (column.name)}
      {@const spec = grid.specs[column.name]}
      {@const masked = grid.sensitive.includes(column.name)}
      {#if mode === "existing" && grid.pkColumns.includes(column.name) && draft.read}
        <div class="flex flex-col gap-1" data-testid="field-{column.name}">
          <span class="font-mono text-sm font-medium">{column.name}</span>
          <span class="text-xs text-text-secondary">{m.row_panel_key()}</span>
          <Cell
            display={formatCell(column, draft.read[column.name], {
              sensitive: masked,
              locale,
              zone: undefined,
            })}
          />
        </div>
      {:else if spec}
        <FieldEditor
          {column}
          {spec}
          bind:value={
            () => draft.fields[column.name], (next) => layer.set(identity, column.name, next)
          }
          {mode}
          {masked}
          id="row-field-{column.name}"
          error={errorFor(column.name)}
          context={grid.fieldContext}
          disabled={locked || !writable(column, mode)}
          onforeignkey={(values) => {
            for (const [name, value] of Object.entries(values)) {
              if (name === column.name) continue;
              const other = grid.columns.find((c) => c.name === name);
              if (other) layer.set(identity, name, startValue(other, { [name]: value }, false));
            }
          }}
        />
      {/if}
    {/each}

    {#if (grid.detail?.check_constraints ?? []).length > 0}
      <section aria-labelledby="rules-title" class="flex flex-col gap-2">
        <h3 id="rules-title" class="text-sm font-medium">{m.row_panel_rules()}</h3>
        <p class="text-xs text-text-secondary">{m.row_panel_rules_lead()}</p>
        <ul class="flex flex-col gap-2">
          {#each grid.detail?.check_constraints ?? [] as check (check.name)}
            <li class="flex flex-col gap-1" data-testid="rule-{check.name}">
              <span class="font-mono text-xs">{check.name}</span>
              <CodeView code={check.sqltext} label={check.name} />
              {#if placed?.rules[check.name]}
                <p role="alert" class="text-xs text-destructive">{placed.rules[check.name]}</p>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <!-- Stuck past the panel body's bottom padding (-bottom-4, filled by pb-4), so no field shows
         beneath the actions as the body scrolls. -->
    <div class="sticky -bottom-4 flex flex-wrap items-center gap-2 border-t bg-surface pt-3 pb-4">
      <Button type="submit" disabled={blocked} aria-busy={saver.pending} data-testid="row-save">
        {#if saver.pending}
          <LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {m.row_panel_saving()}
        {:else}
          {m.row_panel_save()}
        {/if}
      </Button>
      {#if mode === "new"}
        <Button
          type="button"
          variant="outline"
          disabled={blocked}
          onclick={() => void submit(true)}
        >
          {m.row_panel_save_another()}
        </Button>
      {/if}
      <Button type="button" variant="ghost" onclick={onclose}>{m.row_panel_cancel()}</Button>
      {#if mode === "existing" && ondelete}
        <Button
          type="button"
          variant="ghost"
          class="ml-auto text-destructive hover:text-destructive"
          disabled={blocked}
          onclick={ondelete}
          data-testid="row-delete">{m.delete_row_action()}</Button
        >
      {/if}
      {#if wait.waiting}
        <span role="status" class="text-xs text-text-secondary"
          >{m.row_panel_wait({ seconds: wait.seconds })}</span
        >
      {/if}
    </div>
  </form>
{/if}
