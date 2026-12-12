<script lang="ts">
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import type { MigrationSeriesTreeResponse } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { hiddenSeriesCount } from "#lib/domain/migrations/branches.ts";
  import { cn } from "#lib/utils.ts";

  // The branches list (Phase 6 task 58, D23, D24): the tree's order, beside the canvas, and the
  // keyboard and screen-reader path to it — every row is a button, so Tab moves through the
  // branches and Enter opens the panel. Status, pending, applied and failed counts and last
  // activity are on each row; inactive branches are dimmed.

  let {
    tree,
    selectedId,
    onSelect,
  }: {
    tree: MigrationSeriesTreeResponse;
    selectedId: string | null;
    onSelect: (seriesId: string) => void;
  } = $props();

  const locale = $derived(getLocale());
  const hidden = $derived(hiddenSeriesCount(tree));
</script>

<div class="grid gap-2" data-testid="branch-list">
  {#if tree.items.length === 0}
    <p class="text-sm text-text-secondary" data-testid="branch-list-empty">
      {m.branches_list_empty()}
    </p>
  {:else}
    <ul class="grid gap-2">
      {#each tree.items as item (item.id)}
        <li>
          <button
            type="button"
            onclick={() => onSelect(item.id)}
            aria-current={item.id === selectedId ? "true" : undefined}
            class={cn(
              "grid w-full gap-1 rounded-md border bg-surface px-3 py-2 text-left text-sm",
              item.status !== "active" && "opacity-50",
              item.id === selectedId && "border-primary ring-1 ring-primary"
            )}
            data-testid={`branch-list-row-${item.id}`}
          >
            <span class="flex flex-wrap items-center gap-2">
              <span class="font-semibold">{item.name}</span>
              <Badge variant={item.is_active ? "default" : "secondary"}>
                {item.status === "archived"
                  ? m.branches_status_archived()
                  : item.status === "merged"
                    ? m.branches_status_merged()
                    : item.status === "abandoned"
                      ? m.branches_status_abandoned()
                      : m.branches_status_active()}
              </Badge>
            </span>
            <span class="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-text-secondary">
              <span>{m.branches_count_pending({ count: item.pending_count ?? 0 })}</span>
              <span>{m.branches_count_applied({ count: item.applied_count ?? 0 })}</span>
              <span>{m.branches_count_failed({ count: item.failed_count ?? 0 })}</span>
              {#if item.last_activity_at}
                <span>
                  {m.branches_last_activity({
                    date: formatAbsolute(item.last_activity_at, undefined, locale) ?? "",
                  })}
                </span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
    {#if hidden > 0}
      <p class="text-sm text-text-secondary" data-testid="branch-list-hidden">
        {m.branches_hidden({ count: hidden })}
      </p>
    {/if}
  {/if}
</div>
