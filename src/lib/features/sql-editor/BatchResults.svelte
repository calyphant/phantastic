<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import MinusIcon from "@lucide/svelte/icons/minus";
  import type { StatementResult } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import ResultsGrid from "./ResultsGrid.svelte";

  // Tabbed view for multi-statement batches in exact server order (Phase 7 D5). Automatically opens
  // the first failing statement so a rolled-back error is immediately visible.
  let {
    results,
    transaction,
    firstErrorIndex = null,
    locale = "en-US",
    zone = undefined,
  }: {
    results: readonly StatementResult[];
    transaction: "committed" | "rolled_back" | null;
    firstErrorIndex?: number | null;
    locale?: string;
    zone?: string | undefined;
  } = $props();

  let pickedIndex = $state<number | null>(null);
  const tabGroupId = $props.id();
  const defaultIndex = $derived(
    firstErrorIndex !== null && firstErrorIndex >= 0 && firstErrorIndex < results.length
      ? firstErrorIndex
      : 0
  );
  const selectedIndex = $derived(
    pickedIndex !== null && pickedIndex >= 0 && pickedIndex < results.length
      ? pickedIndex
      : defaultIndex
  );
  const active = $derived(results[selectedIndex] ?? results[0]);

  function statusLabel(status: BatchResultsItemStatus): string {
    switch (status) {
      case "ok":
        return m.query_batch_status_ok();
      case "error":
        return m.query_batch_status_error();
      case "skipped":
        return m.query_batch_status_skipped();
      default:
        return m.query_unknown();
    }
  }

  function onTabKeydown(event: KeyboardEvent, index: number) {
    if (results.length === 0) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      pickedIndex = (index + 1) % results.length;
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      pickedIndex = (index - 1 + results.length) % results.length;
    } else if (event.key === "Home") {
      event.preventDefault();
      pickedIndex = 0;
    } else if (event.key === "End") {
      event.preventDefault();
      pickedIndex = results.length - 1;
    }
  }

  type BatchResultsItemStatus = (typeof results)[number]["status"];
</script>

<div class="grid gap-3" data-slot="batch-results">
  {#if transaction === "rolled_back"}
    <Alert.Root variant="destructive" role="alert">
      <CircleXIcon aria-hidden="true" />
      <Alert.Title>{m.query_batch_rolled_back()}</Alert.Title>
    </Alert.Root>
  {:else if transaction === "committed"}
    <Alert.Root role="status">
      <CircleCheckIcon aria-hidden="true" />
      <Alert.Title>{m.query_batch_committed()}</Alert.Title>
    </Alert.Root>
  {/if}

  <div class="flex flex-wrap gap-1.5" role="tablist" aria-label={m.query_results_tab()}>
    {#each results as stmt, i (stmt.index)}
      <Button
        id="{tabGroupId}-tab-{i}"
        role="tab"
        tabindex={i === selectedIndex ? 0 : -1}
        aria-selected={i === selectedIndex}
        aria-controls="{tabGroupId}-panel"
        variant={i === selectedIndex ? "default" : "outline"}
        size="sm"
        onclick={() => (pickedIndex = i)}
        onkeydown={(e) => onTabKeydown(e, i)}
      >
        {#if stmt.status === "ok"}
          <CircleCheckIcon class="size-3.5" aria-hidden="true" />
        {:else if stmt.status === "error"}
          <CircleXIcon class="size-3.5" aria-hidden="true" />
        {:else}
          <MinusIcon class="size-3.5" aria-hidden="true" />
        {/if}
        <span>{m.query_batch_statement({ n: stmt.index + 1 })}</span>
        <Badge variant="secondary" class="ml-1 text-xs">
          {statusLabel(stmt.status)}
        </Badge>
      </Button>
    {/each}
  </div>

  {#if active}
    <div
      id="{tabGroupId}-panel"
      role="tabpanel"
      aria-labelledby="{tabGroupId}-tab-{selectedIndex}"
      class="grid gap-2"
    >
      {#if active.status === "error" || active.error}
        <Alert.Root variant="destructive" role="alert">
          <CircleXIcon aria-hidden="true" />
          <Alert.Title>{m.query_batch_statement({ n: active.index + 1 })}</Alert.Title>
          <Alert.Description class="font-mono text-xs">
            {active.error || m.query_batch_status_error()}
          </Alert.Description>
        </Alert.Root>
      {:else if active.status === "skipped"}
        <p class="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {m.query_batch_status_skipped()}
        </p>
      {:else if active.status === "ok"}
        <ResultsGrid
          columns={active.columns}
          rows={active.rows}
          rowCount={active.row_count}
          durationMs={active.duration_ms}
          truncated={active.truncated}
          {locale}
          {zone}
        />
      {:else}
        <p class="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {m.query_unknown()}
        </p>
      {/if}
    </div>
  {/if}
</div>
