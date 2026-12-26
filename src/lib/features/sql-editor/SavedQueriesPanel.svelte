<script lang="ts">
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import type { SavedQueryItem } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { m } from "#paraglide/messages.js";

  // Lists public and caller-owned saved queries. Delete is strictly gated on `item.is_owner`
  // (Phase 7 D15, Q95).
  let {
    items,
    loading = false,
    error = null,
    canDelete = true,
    onSelect,
    onDelete,
  }: {
    items: readonly SavedQueryItem[];
    loading?: boolean;
    error?: string | null;
    canDelete?: boolean;
    onSelect: (sql: string, title?: string) => void;
    onDelete: (id: string, signal: AbortSignal) => Promise<void>;
  } = $props();

  let tagFilter = $state("");
  let pendingDelete = $state<SavedQueryItem | null>(null);
  let deleteOpen = $state(false);
  let deleteError = $state<string | null>(null);

  const filtered = $derived.by(() => {
    const q = tagFilter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.tags.some((t) => t.toLowerCase().includes(q)) || item.name.toLowerCase().includes(q)
    );
  });

  function askDelete(item: SavedQueryItem) {
    pendingDelete = item;
    deleteError = null;
    deleteOpen = true;
  }

  async function confirmDelete(signal: AbortSignal) {
    if (!pendingDelete) return;
    deleteError = null;
    try {
      await onDelete(pendingDelete.id, signal);
      pendingDelete = null;
    } catch (err) {
      deleteError = err instanceof Error ? err.message : m.saved_delete_failed();
      throw err;
    }
  }
</script>

<div class="flex min-h-0 flex-1 flex-col gap-3" data-slot="saved-queries-panel">
  <h2 class="text-sm font-medium">{m.query_saved_tab()}</h2>
  <Input
    type="search"
    bind:value={tagFilter}
    placeholder={m.saved_filter_tags()}
    aria-label={m.saved_filter_tags()}
  />

  {#if error}
    <p class="text-xs text-destructive" role="alert">{error}</p>
  {/if}

  {#if filtered.length === 0 && !loading}
    <p class="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
      {m.saved_empty()}
    </p>
  {:else}
    <ul class="grid min-h-0 flex-1 gap-2 overflow-y-auto">
      {#each filtered.slice(0, 200) as item (item.id)}
        <li class="grid gap-1 rounded-md border p-2.5 text-xs">
          <div class="flex items-start justify-between gap-2">
            <button
              type="button"
              class="grid flex-1 gap-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
              onclick={() => onSelect(item.sql, item.name)}
            >
              <span class="font-medium">{item.name}</span>
              {#if item.description}
                <span class="text-muted-foreground">{item.description}</span>
              {/if}
              <code class="line-clamp-2 font-mono text-muted-foreground">{item.sql}</code>
            </button>
            {#if canDelete && item.is_owner}
              <Button
                variant="ghost"
                size="icon"
                class="size-7 shrink-0"
                aria-label="{m.saved_delete()} {item.name}"
                onclick={() => askDelete(item)}
              >
                <Trash2Icon class="size-3.5" aria-hidden="true" />
              </Button>
            {/if}
          </div>
          <div class="flex flex-wrap items-center gap-1">
            {#if item.is_public}
              <Badge variant="outline" class="text-xs">{m.saved_public_badge()}</Badge>
            {/if}
            {#each item.tags as tag, i (`${tag}:${i}`)}
              <Badge variant="secondary" class="text-xs">{tag}</Badge>
            {/each}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<ConfirmDialog
  bind:open={deleteOpen}
  title={m.saved_delete_title()}
  target={pendingDelete?.name ?? ""}
  consequence={m.saved_delete_body({ name: pendingDelete?.name ?? "" })}
  confirmLabel={m.saved_delete()}
  onConfirm={confirmDelete}
>
  {#if deleteError}
    <p class="text-xs text-destructive" role="alert">{deleteError}</p>
  {/if}
</ConfirmDialog>
