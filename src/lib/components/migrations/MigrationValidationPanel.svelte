<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationsApi } from "$lib/api/engine/migrations";
  import type { MigrationBackendBlocker } from "$lib/stores/migrations/context";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";

  let {
    api,
    connectionId,
    sql,
    token = null,
    blocker = null,
    debounceMs = 350,
    onValidated = undefined,
  }: {
    api: MigrationsApi;
    connectionId: string;
    sql: string;
    token?: string | null;
    blocker?: MigrationBackendBlocker | null;
    debounceMs?: number;
    onValidated?: ((valid: boolean) => void) | undefined;
  } = $props();
  let status = $state<"idle" | "validating" | "success" | "warning" | "error">("idle");
  let message = $state("Enter SQL to validate before creating a migration.");
  let timer: ReturnType<typeof setTimeout> | null = null;
  let runId = 0;

  $effect(() => {
    const value = sql.trim();
    runId += 1;
    const current = runId;
    if (timer) clearTimeout(timer);
    if (!value) {
      status = "idle";
      message = "Enter SQL to validate before creating a migration.";
      onValidated?.(false);
      return;
    }
    status = "validating";
    message = "Validating SQL…";
    timer = setTimeout(async () => {
      const result = await api.validate(connectionId, { up_sql: value }, token);
      if (current !== runId) return;
      if (!result.ok) {
        status = "error";
        message = result.error.error;
        onValidated?.(false);
        return;
      }
      status = result.data.syntax_valid ? "success" : "warning";
      message = result.data.syntax_valid
        ? "SQL validated successfully."
        : (result.data.validation_error ?? "Validation returned warnings.");
      onValidated?.(result.data.syntax_valid);
    }, debounceMs);
  });

  onDestroy(() => {
    runId += 1;
    if (timer) clearTimeout(timer);
  });
</script>

<section
  class="validation validation--{status}"
  aria-live="polite"
  aria-busy={status === "validating"}
>
  <div>
    <p class="eyebrow">Migration validation</p>
    <p>{message}</p>
  </div>
  <button
    type="button"
    disabled={status === "validating" || !sql.trim()}
    onclick={() => {
      const s = sql;
      sql = "";
      queueMicrotask(() => (sql = s));
    }}>Revalidate</button
  >
  <MigrationApplyBlockerPanel {blocker} />
</section>

<style>
  .validation {
    display: grid;
    gap: 0.75rem;
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
    background: #fff;
  }
  .validation--success {
    border-color: #22c55e;
    background: #f0fdf4;
  }
  .validation--warning {
    border-color: #f59e0b;
    background: #fffbeb;
  }
  .validation--error {
    border-color: #ef4444;
    background: #fef2f2;
  }
  .eyebrow {
    margin: 0 0 0.25rem;
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #64748b;
  }
  p {
    margin: 0;
  }
  button {
    justify-self: start;
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    background: white;
    padding: 0.45rem 0.7rem;
  }
</style>
