<script lang="ts">
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import type { QueryHistoryItem } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { m } from "#paraglide/messages.js";

  let {
    items,
    loading = false,
    hasMore = false,
    error = null,
    locale = "en-US",
    zone = undefined,
    onLoadMore,
    onSelect,
    onClear,
  }: {
    items: readonly QueryHistoryItem[];
    loading?: boolean;
    hasMore?: boolean;
    error?: string | null;
    locale?: string;
    zone?: string | undefined;
    onLoadMore: () => void;
    onSelect: (sql: string) => void;
    onClear: (signal: AbortSignal) => Promise<void>;
  } = $props();

  let confirmOpen = $state(false);
</script>

<div class="flex min-h-0 flex-1 flex-col gap-3" data-slot="history-panel">
  <div class="flex items-center justify-between gap-2">
    <h2 class="text-sm font-medium">{m.query_history_tab()}</h2>
    {#if items.length > 0}
      <Button variant="ghost" size="sm" onclick={() => (confirmOpen = true)}>
        <Trash2Icon class="size-3.5" aria-hidden="true" />
        {m.history_clear()}
      </Button>
    {/if}
  </div>

  {#if error}
    <p class="text-xs text-destructive" role="alert">{error}</p>
  {/if}

  {#if items.length === 0 && !loading}
    <p class="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
      {m.history_empty()}
    </p>
  {:else}
    <ul class="grid min-h-0 flex-1 gap-2 overflow-y-auto">
      {#each items as item (item.id)}
        <li>
          <button
            type="button"
            class="grid w-full gap-1 rounded-md border p-2.5 text-left text-xs hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
            onclick={() => onSelect(item.sql)}
          >
            <code class="line-clamp-2 font-mono">{item.sql}</code>
            <div class="flex flex-wrap items-center gap-2 text-muted-foreground">
              <time datetime={item.executed_at}>
                {formatAbsolute(item.executed_at, zone, locale) ?? item.executed_at}
              </time>
              {#if item.duration_ms !== null && item.duration_ms !== undefined}
                <span>{m.query_duration_ms({ ms: item.duration_ms })}</span>
              {/if}
              {#if item.row_count !== null && item.row_count !== undefined}
                <span>{m.query_row_count({ count: item.row_count })}</span>
              {/if}
              {#if item.error}
                <Badge variant="destructive" class="text-[10px]">{m.history_failed_badge()}</Badge>
              {/if}
            </div>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if hasMore}
    <Button variant="outline" size="sm" disabled={loading} onclick={onLoadMore}>
      {m.history_load_more()}
    </Button>
  {/if}
</div>

<ConfirmDialog
  bind:open={confirmOpen}
  title={m.history_clear_title()}
  target={m.query_history_tab()}
  consequence={m.history_clear_body()}
  confirmLabel={m.history_clear()}
  onConfirm={onClear}
/>
