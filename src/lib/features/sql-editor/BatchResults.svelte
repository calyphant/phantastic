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

  let selectedIndex = $state(0);
  $effect(() => {
    if (firstErrorIndex !== null && firstErrorIndex >= 0 && firstErrorIndex < results.length) {
      selectedIndex = firstErrorIndex;
    } else if (selectedIndex >= results.length) {
      selectedIndex = 0;
    }
  });

  const active = $derived(results[selectedIndex] ?? results[0]);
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
        role="tab"
        aria-selected={i === selectedIndex}
        variant={i === selectedIndex ? "default" : "outline"}
        size="sm"
        onclick={() => (selectedIndex = i)}
      >
        {#if stmt.status === "ok"}
          <CircleCheckIcon class="size-3.5" aria-hidden="true" />
        {:else if stmt.status === "error"}
          <CircleXIcon class="size-3.5" aria-hidden="true" />
        {:else}
          <MinusIcon class="size-3.5" aria-hidden="true" />
        {/if}
        <span>{m.query_batch_statement({ n: stmt.index + 1 })}</span>
        <Badge variant="secondary" class="ml-1 text-[10px]">
          {stmt.status === "ok"
            ? m.query_batch_status_ok()
            : stmt.status === "error"
              ? m.query_batch_status_error()
              : m.query_batch_status_skipped()}
        </Badge>
      </Button>
    {/each}
  </div>

  {#if active}
    <div role="tabpanel" class="grid gap-2">
      {#if active.error}
        <Alert.Root variant="destructive">
          <CircleXIcon aria-hidden="true" />
          <Alert.Title>{m.query_batch_statement({ n: active.index + 1 })}</Alert.Title>
          <Alert.Description class="font-mono text-xs">{active.error}</Alert.Description>
        </Alert.Root>
      {:else if active.status === "skipped"}
        <p class="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {m.query_batch_status_skipped()}
        </p>
      {:else}
        <ResultsGrid
          columns={active.columns}
          rows={active.rows}
          rowCount={active.row_count}
          durationMs={active.duration_ms}
          truncated={active.truncated}
          {locale}
          {zone}
        />
      {/if}
    </div>
  {/if}
</div>
