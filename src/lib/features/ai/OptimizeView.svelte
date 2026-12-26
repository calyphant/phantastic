<script lang="ts">
  import {
    classifyAiFailure,
    optimizeAiQuery,
    type AiOptimizeResponse,
    type Client,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import type { AiState } from "./state.svelte.ts";

  let {
    client,
    connectionId,
    ai,
    sql,
    canRegister = false,
    onQuotaChanged,
    onSaveMigration,
    onOpenInQuery,
  }: {
    client: Client;
    connectionId: string;
    ai: AiState;
    sql: string;
    canRegister?: boolean;
    onQuotaChanged?: () => void;
    onSaveMigration?: (indexSql: string) => void;
    onOpenInQuery?: (nextSql: string) => void;
  } = $props();

  let status = $state<"idle" | "loading" | "ready" | "cache_not_ready" | "error">("idle");
  let error = $state<string | null>(null);
  let result = $state<AiOptimizeResponse | null>(null);
  let controller: AbortController | null = null;
  let lastKey = "";

  $effect(() => {
    const key = `${connectionId}\0${sql}`;
    if (lastKey && lastKey !== key) {
      controller?.abort();
      controller = null;
      status = "idle";
      error = null;
      result = null;
    }
    lastKey = key;
    return () => controller?.abort();
  });

  async function runOptimize() {
    if (!sql.trim() || !ai.canSendRequest || status === "loading") return;
    controller?.abort();
    const ac = new AbortController();
    controller = ac;
    status = "loading";
    error = null;
    try {
      const res = await optimizeAiQuery(
        client,
        connectionId,
        { sql, use_thinking_model: ai.activeThinking },
        ac.signal
      );
      if (ac.signal.aborted) return;
      result = res;
      status = "ready";
      onQuotaChanged?.();
    } catch (err) {
      if (ac.signal.aborted) return;
      const failure = classifyAiFailure(err);
      if (failure.kind === "schema_cache_not_ready") {
        status = "cache_not_ready";
      } else {
        status = "error";
        error = failure.message;
        if (failure.kind === "rate_limited" && failure.retryAfter) {
          ai.startCooldown(failure.retryAfter);
        } else if (failure.kind === "quota_exhausted") {
          onQuotaChanged?.();
        }
      }
    } finally {
      if (controller === ac) controller = null;
    }
  }

  const hasSuggestions = $derived(
    Boolean(
      result &&
      (result.suggestions.warnings.length > 0 ||
        result.suggestions.indexes.length > 0 ||
        result.suggestions.rewrites.length > 0)
    )
  );
</script>

<div class="grid gap-3" data-slot="ai-optimize-view" aria-busy={status === "loading"}>
  <Button
    size="sm"
    variant="outline"
    class="w-fit"
    disabled={!sql.trim() || !ai.canSendRequest || status === "loading"}
    onclick={runOptimize}
  >
    {m.ai_optimize_action()}
  </Button>

  {#if status === "loading"}
    <p class="text-xs text-muted-foreground" role="status">{m.query_running()}</p>
  {:else if status === "cache_not_ready"}
    <Alert.Root role="status">
      <Alert.Title>{m.ai_cache_not_ready_title()}</Alert.Title>
      <Alert.Description>{m.ai_cache_not_ready_body()}</Alert.Description>
    </Alert.Root>
  {:else if status === "error" && error}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if result && !hasSuggestions}
    <p class="text-xs text-muted-foreground" role="status">{m.ai_optimize_empty()}</p>
  {/if}

  {#if result}
    {#if result.suggestions.warnings.length > 0}
      <Alert.Root>
        <Alert.Title>{m.ai_optimize_warnings()}</Alert.Title>
        <Alert.Description>
          <ul class="list-disc pl-4 text-xs">
            {#each result.suggestions.warnings as w, i (i)}
              <li>{w}</li>
            {/each}
          </ul>
        </Alert.Description>
      </Alert.Root>
    {/if}

    {#if result.suggestions.indexes.length > 0}
      <div class="grid gap-2">
        <h4 class="text-xs font-semibold">{m.ai_optimize_indexes()}</h4>
        {#each result.suggestions.indexes as idxSql, i (i)}
          <div class="grid gap-2 rounded-md border p-2.5">
            <pre class="overflow-x-auto font-mono text-xs"><code>{idxSql}</code></pre>
            <div class="flex flex-wrap gap-2">
              {#if onOpenInQuery}
                <Button size="sm" variant="outline" onclick={() => onOpenInQuery(idxSql)}>
                  {m.ai_send_to_query()}
                </Button>
              {/if}
              {#if canRegister && onSaveMigration}
                <Button size="sm" onclick={() => onSaveMigration(idxSql)}>
                  {m.ai_save_as_migration()}
                </Button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}

    {#if result.suggestions.rewrites.length > 0}
      <div class="grid gap-2">
        <h4 class="text-xs font-semibold">{m.ai_optimize_rewrites()}</h4>
        {#each result.suggestions.rewrites as rw, i (i)}
          <div class="grid gap-2 rounded-md border p-2.5 text-xs">
            <p class="text-muted-foreground">{rw.reason}</p>
            <pre class="overflow-x-auto rounded bg-muted p-2 font-mono"><code>{rw.original}</code
              ></pre>
            <pre class="overflow-x-auto rounded border bg-background p-2 font-mono"><code
                >{rw.improved}</code
              ></pre>
            {#if onOpenInQuery}
              <Button
                size="sm"
                variant="outline"
                class="w-fit"
                onclick={() => onOpenInQuery(rw.improved)}
              >
                {m.ai_send_to_query()}
              </Button>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>
