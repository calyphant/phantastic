<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { ApiResult, ValidateMigrationResponse } from "#lib/api/types.ts";
  import {
    createMigrationValidationState,
    type ValidationFetcher,
    type ValidationSnapshot,
  } from "#lib/stores/migrations/validation-state.svelte.ts";

  interface Props {
    connectionId: string;
    sql: string;
    /** Injected wrapper around `MigrationsApi.validate` — panel never imports the SDK directly. */
    fetch: ValidationFetcher;
    debounceMs?: number;
    /** Emits every snapshot so the parent modal can gate submit off `syntaxValid`. */
    onSnapshot?: (snapshot: ValidationSnapshot) => void;
  }

  let { connectionId, sql, fetch, debounceMs = 300, onSnapshot }: Props = $props();

  // Panel is mounted per connection/modal. If the caller ever needs a different
  // connectionId or debounce window, they remount via {#key connectionId}.
  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialDebounceMs = debounceMs;

  const state = createMigrationValidationState({
    connectionId: initialConnectionId,
    fetch: (id, upSql, signal): Promise<ApiResult<ValidateMigrationResponse>> =>
      fetch(id, upSql, signal),
    debounceMs: initialDebounceMs,
  });

  // Re-fire whenever SQL changes. `untrack` on setSql keeps the effect one-way —
  // reads from the snapshot below never re-run this branch.
  $effect(() => {
    const nextSql = sql;
    untrack(() => state.setSql(nextSql));
  });

  $effect(() => {
    const snapshot = state.snapshot;
    untrack(() => onSnapshot?.(snapshot));
  });

  onDestroy(() => state.dispose());
</script>

<section
  class="validation-panel validation-panel--{state.snapshot.status}"
  aria-live="polite"
  data-status={state.snapshot.status}
>
  {#if state.snapshot.status === "idle"}
    <p class="validation-panel__hint">Enter SQL to validate.</p>
  {:else if state.snapshot.status === "pending"}
    <p class="validation-panel__hint">Validating…</p>
  {:else if state.snapshot.status === "valid"}
    <p class="validation-panel__status validation-panel__status--valid">Syntax valid.</p>
    <p class="validation-panel__aside">
      Validation checks parseable SQL only. Apply may still fail on constraints, privileges, or
      conflicts.
    </p>
  {:else if state.snapshot.status === "invalid"}
    <p class="validation-panel__status validation-panel__status--invalid">Syntax error</p>
    {#if state.snapshot.error}
      <pre class="validation-panel__error"><code>{state.snapshot.error}</code></pre>
    {/if}
  {:else if state.snapshot.status === "network"}
    <p class="validation-panel__status validation-panel__status--network">Validation unavailable</p>
    <p class="validation-panel__aside">
      {#if state.snapshot.networkDetail?.status}
        Server responded {state.snapshot.networkDetail.status}.
      {:else}
        Network error reaching the validator.
      {/if}
      {#if state.snapshot.networkDetail?.message}
        {state.snapshot.networkDetail.message}
      {/if}
    </p>
  {/if}
</section>

<style>
  .validation-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 10px);
    padding: 0.6875rem 0.875rem;
    background: var(--surface-subtle);
    display: grid;
    gap: 0.25rem;
  }

  .validation-panel--valid {
    border-color: var(--success-border, var(--border));
    background: var(--success-subtle, var(--surface-subtle));
  }

  .validation-panel--invalid,
  .validation-panel--network {
    border-color: var(--error-border, var(--border));
    background: var(--error-subtle, var(--surface-subtle));
  }

  .validation-panel__hint,
  .validation-panel__aside {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .validation-panel__status {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 700;
  }

  .validation-panel__status--valid {
    color: var(--success);
  }

  .validation-panel__status--invalid,
  .validation-panel__status--network {
    color: var(--error);
  }

  .validation-panel__error {
    margin: 0.25rem 0 0;
    padding: 0.5rem 0.625rem;
    border-radius: 8px;
    background: var(--surface);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.4;
    color: var(--text-primary);
    white-space: pre-wrap;
    overflow-x: auto;
  }
</style>
