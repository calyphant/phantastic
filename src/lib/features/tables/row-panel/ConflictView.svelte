<script lang="ts">
  import GitCompareIcon from "@lucide/svelte/icons/git-compare";
  import type { ColumnInfo, StaleRowConflict } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { formatCell } from "../cell-format.ts";
  import Cell from "../grid/Cell.svelte";

  // A stale row (Phase 4 task 42): for each conflicting column, the person's value beside the one
  // saved now, both decoded and formatted as the grid shows them. The person keeps theirs or takes
  // the saved one, per column; the panel then saves with a `row_version` made from the saved
  // values, so the check passes against what is there now.

  let {
    conflicts,
    columns,
    mine,
    onresolve,
  }: {
    conflicts: readonly StaleRowConflict[];
    columns: readonly ColumnInfo[];
    /** The person's value per column, on the wire; absent when they did not change it. */
    mine: Readonly<Record<string, unknown>>;
    /** Per column, whether to keep the person's value, with the saved values to rebase on. */
    onresolve: (choice: Record<string, "mine" | "live">) => void;
  } = $props();

  const locale = $derived(getLocale());
  const infoOf = (name: string) => columns.find((c) => c.name === name);
  let choice = $state<Record<string, "mine" | "live">>({});
  const decided = (name: string) => choice[name] ?? (name in mine ? "mine" : "live");

  // The save that met the conflict was pressed at the panel's foot, often far below where this
  // view appears: bring it into sight. Only the panel's body scrolls, never the page (the docked
  // panel fits the window), and a view already in sight does not move.
  let root = $state<HTMLElement | null>(null);
  $effect(() => {
    root?.scrollIntoView({ block: "nearest" });
  });
</script>

<Alert.Root bind:ref={root} data-testid="conflict-view">
  <GitCompareIcon aria-hidden="true" />
  <Alert.Title>{m.conflict_title()}</Alert.Title>
  <Alert.Description>
    <p>{m.conflict_lead()}</p>
    <table class="mt-2 w-full text-left text-xs">
      <thead>
        <tr>
          <th scope="col" class="py-1 pr-2 font-medium"
            ><span class="sr-only">{m.conflict_column()}</span></th
          >
          <th scope="col" class="py-1 pr-2 font-medium">{m.conflict_mine()}</th>
          <th scope="col" class="py-1 pr-2 font-medium">{m.conflict_live()}</th>
          <th scope="col" class="py-1"><span class="sr-only">{m.conflict_keep()}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each conflicts as conflict (conflict.column)}
          {@const info = infoOf(conflict.column)}
          <tr class="border-t" data-testid="conflict-{conflict.column}">
            <th scope="row" class="py-1 pr-2 font-mono font-medium">{conflict.column}</th>
            <td class="py-1 pr-2">
              {#if !(conflict.column in mine)}
                <span class="text-text-secondary">{m.conflict_untouched()}</span>
              {:else if info}
                <Cell
                  display={formatCell(info, mine[conflict.column], {
                    sensitive: false,
                    locale,
                    zone: undefined,
                  })}
                />
              {/if}
            </td>
            <td class="py-1 pr-2">
              {#if info}
                <Cell
                  display={formatCell(info, conflict.actual, {
                    sensitive: false,
                    locale,
                    zone: undefined,
                  })}
                />
              {/if}
            </td>
            <td class="py-1">
              {#if conflict.column in mine}
                <div class="flex gap-1" role="group" aria-label={conflict.column}>
                  <Button
                    type="button"
                    size="sm"
                    variant={decided(conflict.column) === "mine" ? "secondary" : "ghost"}
                    aria-pressed={decided(conflict.column) === "mine"}
                    onclick={() => (choice = { ...choice, [conflict.column]: "mine" })}
                    >{m.conflict_keep()}</Button
                  >
                  <Button
                    type="button"
                    size="sm"
                    variant={decided(conflict.column) === "live" ? "secondary" : "ghost"}
                    aria-pressed={decided(conflict.column) === "live"}
                    onclick={() => (choice = { ...choice, [conflict.column]: "live" })}
                    >{m.conflict_take()}</Button
                  >
                </div>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <Button
      class="mt-2"
      size="sm"
      onclick={() =>
        onresolve(Object.fromEntries(conflicts.map((c) => [c.column, decided(c.column)])))}
      >{m.conflict_apply()}</Button
    >
  </Alert.Description>
</Alert.Root>
