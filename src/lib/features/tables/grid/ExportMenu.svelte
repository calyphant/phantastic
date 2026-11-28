<script lang="ts">
  import DownloadIcon from "@lucide/svelte/icons/download";
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, queryRows, workspace } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { exportWindows } from "#lib/domain/tables/export.ts";
  import { limitsQuery } from "#lib/features/workspace/board/queries.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { tablesKeys } from "../keys.ts";
  import type { GridState } from "./grid-state.svelte.ts";

  // Export (Phase 4 task 59, D22): CSV or JSON of the whole table, in primary key order, through
  // the console's own server route, which streams the file. One export is at most the plan's
  // `export_max_rows`, so a larger table is offered as windows, each saved as its own file. The
  // row count is read on every opening, the cap when the menu first opens; when either is unknown,
  // only the first window is offered. Filters and sort do not apply, which the menu says.

  let { grid, workspaceId }: { grid: GridState; workspaceId: string } = $props();

  let open = $state(false);
  const numbers = $derived(new Intl.NumberFormat(getLocale()));

  const total = createQuery(() => ({
    queryKey: tablesKeys.total(grid.scope, grid.ref.connectionId, grid.ref.schema, grid.ref.table),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      queryRows(
        browserClient(workspace(workspaceId)),
        grid.ref,
        { limit: 1, offset: 0 },
        {
          lockKeys: false,
          signal,
        }
      ),
    enabled: open,
    // Each opening reads the count again: one cached from a minute ago can be under the cap while
    // the table now holds more, and the "whole table" file would stop at the cap.
    staleTime: 0,
  }));
  const limits = createQuery(() => limitsQuery(workspaceId, open));

  // A count being read again is not offered from the old answer: the links wait for the new one.
  const loading = $derived(total.isFetching || limits.isPending);
  const plan = $derived(
    exportWindows(total.data?.total ?? null, limits.data?.limits.export_max_rows ?? null)
  );

  const FORMATS = [
    { format: "csv", label: m.export_csv },
    { format: "json", label: m.export_json },
  ] as const;

  function hrefOf(format: "csv" | "json", offset: number, limit: number, to: number) {
    const path = pathOf(
      "/w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]/export/[format=format]",
      {
        workspaceId,
        connectionId: grid.ref.connectionId,
        schema: grid.ref.schema,
        table: grid.ref.table,
        format,
      }
    );
    // The server names the file; `to` tells it where the last window really ends.
    const end = plan.whole ? "&whole=1" : plan.partial ? "" : `&to=${to}`;
    return `${path}?offset=${offset}&limit=${limit}${end}`;
  }
  const fileOf = (format: string, from: number, to: number) =>
    plan.whole ? `${grid.ref.table}.${format}` : `${grid.ref.table}_${from}-${to}.${format}`;
</script>

<DropdownMenu.Root bind:open>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button {...props} variant="outline" size="sm" data-testid="export-menu">
        <DownloadIcon aria-hidden="true" />{m.export_action()}
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>
  <DropdownMenu.Content class="w-72" align="end">
    <p class="px-2 py-1.5 text-xs text-text-secondary">{m.export_whole_table()}</p>
    {#if loading}
      <p role="status" class="px-2 py-1.5 text-xs text-text-secondary">{m.export_reading()}</p>
    {:else}
      {#each FORMATS as { format, label } (format)}
        <DropdownMenu.Separator />
        {#if plan.windows.length === 1}
          {@const w = plan.windows[0]}
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
              <a
                {...props}
                href={hrefOf(format, w.offset, w.limit, w.to)}
                download={fileOf(format, w.from, w.to)}
                data-testid="export-{format}"
                ><DownloadIcon aria-hidden="true" />{label()}
                {#if !plan.whole}
                  <span class="ml-auto text-xs text-text-secondary"
                    >{m.export_rows({
                      from: numbers.format(w.from),
                      to: numbers.format(w.to),
                    })}</span
                  >
                {/if}</a
              >
            {/snippet}
          </DropdownMenu.Item>
        {:else}
          <DropdownMenu.Group>
            <DropdownMenu.Label class="text-xs">{label()}</DropdownMenu.Label>
            {#each plan.windows as w (w.offset)}
              <DropdownMenu.Item>
                {#snippet child({ props })}
                  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
                  <a
                    {...props}
                    href={hrefOf(format, w.offset, w.limit, w.to)}
                    download={fileOf(format, w.from, w.to)}
                    data-testid="export-{format}-window"
                    >{m.export_rows({ from: numbers.format(w.from), to: numbers.format(w.to) })}</a
                  >
                {/snippet}
              </DropdownMenu.Item>
            {/each}
          </DropdownMenu.Group>
        {/if}
      {/each}
      <DropdownMenu.Separator />
      <div class="flex flex-col gap-1 px-2 py-1.5 text-xs text-text-secondary">
        {#if plan.partial}
          <p data-testid="export-partial">{m.export_may_hold_more()}</p>
        {/if}
        {#if plan.windows.length > 1}
          <p data-testid="export-windows-note">{m.export_windows_note()}</p>
        {/if}
        <p>{m.export_rate_note()}</p>
      </div>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
