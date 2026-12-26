<script lang="ts">
  import CopyIcon from "@lucide/svelte/icons/copy";
  import CheckIcon from "@lucide/svelte/icons/check";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { createRowVirtualizer } from "#lib/components/data-table/virtual.svelte.ts";
  import { formatCount, formatDuration } from "#lib/domain/format/quantity.ts";
  import { adhocCellCopyText, formatAdhocCell } from "#lib/domain/query/format-cell.ts";
  import { m } from "#paraglide/messages.js";

  // Virtualised ad-hoc query results grid (Phase 7 D4, D10, C28). Uses `rowCount` strictly from
  // the server (never `rows.length`), preserves bigint/numeric strings and MASK_PLACEHOLDER verbatim,
  // and bounds DOM nodes for 50k+ rows via `createRowVirtualizer`.
  let {
    columns,
    rows,
    rowCount,
    durationMs = null,
    truncated = false,
    clientTruncated = false,
    streaming = false,
    columnKinds = {},
    locale = "en-US",
    zone = undefined,
    onRunAll,
  }: {
    columns: readonly string[];
    rows: readonly Record<string, unknown>[];
    rowCount: number;
    durationMs?: number | null;
    truncated?: boolean;
    clientTruncated?: boolean;
    streaming?: boolean;
    columnKinds?: Record<string, "numeric" | "temporal" | "categorical">;
    locale?: string;
    zone?: string | undefined;
    onRunAll?: () => void;
  } = $props();

  const ROW_HEIGHT = 32;
  let scrollEl = $state<HTMLDivElement>();
  let copiedKey = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const virtualizer = createRowVirtualizer(() => ({
    count: rows.length,
    scrollElement: scrollEl,
    rowHeight: ROW_HEIGHT,
    overscan: 8,
  }));

  $effect(() => {
    return () => {
      if (copyTimer) clearTimeout(copyTimer);
    };
  });

  const cellCtx = $derived({ locale, zone });
  const rowCountLabel = $derived(
    rowCount === 1
      ? m.query_row_count_one()
      : m.query_row_count_fmt({ count: formatCount(rowCount, locale) ?? String(rowCount) })
  );
  const durationLabel = $derived(
    durationMs !== null ? (formatDuration(durationMs, locale) ?? `${durationMs} ms`) : null
  );

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      copiedKey = key;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copiedKey = null;
      }, 1500);
    } catch {
      // Clipboard may be unavailable; leave UI usable.
    }
  }

  function copyRow(rowIndex: number) {
    const row = rows[rowIndex];
    if (!row) return;
    const obj: Record<string, string> = {};
    for (const col of columns) {
      obj[col] = adhocCellCopyText(formatAdhocCell(row[col], columnKinds[col], cellCtx));
    }
    void copyText(`row-${rowIndex}`, JSON.stringify(obj));
  }
</script>

<div class="flex min-h-0 flex-1 flex-col gap-2" data-slot="results-grid">
  <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
    <div class="flex flex-wrap items-center gap-2">
      <span class="font-medium text-foreground">{rowCountLabel}</span>
      {#if durationLabel !== null}
        <span>{durationLabel}</span>
      {/if}
      {#if streaming}
        <Badge variant="outline">{m.query_streaming()}</Badge>
      {/if}
      {#if clientTruncated}
        <Badge variant="secondary"
          >{m.query_stream_capped({
            count: formatCount(rows.length, locale) ?? String(rows.length),
          })}</Badge
        >
      {/if}
      {#if truncated}
        <Badge variant="secondary">{m.query_truncated_notice({ count: rowCount })}</Badge>
        {#if onRunAll}
          <Button variant="link" size="sm" class="h-auto p-0 text-xs" onclick={onRunAll}>
            {m.query_truncated_hint()}
          </Button>
        {:else}
          <span>{m.query_truncated_hint()}</span>
        {/if}
      {/if}
    </div>
  </div>

  {#if columns.length === 0 && rows.length === 0}
    <p class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
      {m.query_no_rows()}
    </p>
  {:else}
    <div
      bind:this={scrollEl}
      class="relative max-h-96 min-h-0 flex-1 overflow-auto rounded-md border"
      style:overflow="auto"
      style:max-height="24rem"
      role="region"
      aria-label={m.query_results_tab()}
    >
      <table class="block w-full min-w-max border-collapse text-left text-xs">
        <thead class="sticky top-0 z-(--z-sticky) block w-full border-b bg-muted">
          <tr class="flex w-full items-center">
            <th class="w-10 shrink-0 px-2 py-1.5 text-muted-foreground">#</th>
            {#each columns as col, colIdx (`${col}:${colIdx}`)}
              <th
                class="w-40 flex-1 shrink-0 truncate px-3 py-1.5 font-mono font-medium whitespace-nowrap"
                >{col}</th
              >
            {/each}
            <th class="w-10 shrink-0 px-2 py-1.5"
              ><span class="sr-only">{m.query_copy_row()}</span></th
            >
          </tr>
        </thead>
        <tbody style:height="{virtualizer.totalSize}px" class="relative block w-full">
          {#each virtualizer.items as vRow (vRow.key)}
            {@const row = rows[vRow.index]}
            {#if row}
              <tr
                class="flex w-full items-center border-b hover:bg-muted/50"
                style:position="absolute"
                style:top="0"
                style:left="0"
                style:height="{ROW_HEIGHT}px"
                style:transform="translateY({vRow.start}px)"
                data-row-index={vRow.index}
              >
                <td class="w-10 shrink-0 px-2 py-1 font-mono text-muted-foreground"
                  >{vRow.index + 1}</td
                >
                {#each columns as col, colIdx (`${col}:${colIdx}`)}
                  {@const display = formatAdhocCell(row[col], columnKinds[col], cellCtx)}
                  <td
                    class="w-40 flex-1 shrink-0 truncate px-3 py-1 {display.kind === 'text' &&
                    display.align === 'end'
                      ? 'text-right'
                      : 'text-left'} {display.kind === 'text' && display.mono ? 'font-mono' : ''}"
                    title={display.kind === "text" && display.full ? display.full : undefined}
                  >
                    {#if display.kind === "null"}
                      <span class="font-mono text-muted-foreground italic">{m.query_null()}</span>
                    {:else if display.kind === "masked"}
                      <span class="font-mono text-muted-foreground">{m.query_masked()}</span>
                    {:else if display.kind === "unknown"}
                      <span class="text-muted-foreground">{m.query_unknown()}</span>
                    {:else if display.kind === "text"}
                      <button
                        type="button"
                        class="w-full truncate text-inherit focus-visible:outline-2 focus-visible:outline-ring"
                        title={m.query_copy_cell()}
                        onclick={() =>
                          copyText(`${vRow.index}:${colIdx}:${col}`, adhocCellCopyText(display))}
                      >
                        {#if display.datetime}
                          <time datetime={display.datetime}>{display.text}</time>
                        {:else}
                          {display.text}
                        {/if}<span class="sr-only">, {m.query_copy_cell()}</span>
                      </button>
                    {/if}
                  </td>
                {/each}
                <td class="w-10 shrink-0 px-2 py-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    class="size-6"
                    aria-label={m.query_copy_row()}
                    onclick={() => copyRow(vRow.index)}
                  >
                    {#if copiedKey === `row-${vRow.index}`}
                      <CheckIcon class="size-3" aria-hidden="true" />
                    {:else}
                      <CopyIcon class="size-3" aria-hidden="true" />
                    {/if}
                  </Button>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
