<script lang="ts">
  import { tick } from "svelte";
  import type {
    CreateMigrationRequest,
    MigrationGeneratedBy,
    MigrationResponse,
    SchemaAffectedObject,
  } from "$lib/api/types";
  import type { MigrationsApi } from "$lib/api/engine/migrations";
  import type { MigrationBackendBlocker } from "$lib/stores/migrations/context";
  import { MIGRATION_RECOVERY } from "$lib/stores/migrations/recovery";
  import { MigrationIdempotentSubmitGuard } from "$lib/stores/migrations/idempotency.svelte";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";
  import MigrationValidationPanel from "./MigrationValidationPanel.svelte";

  let {
    open = false,
    api,
    connectionId,
    sql,
    downSql = null,
    generatedBy = "manual",
    token = null,
    onClose,
    onCreated,
    returnFocusTo = null,
    affectedObjects = [],
    currentSchemaEpoch = null,
    clientSchemaEpoch = null,
    initialLabel = "",
  }: {
    open?: boolean;
    api: MigrationsApi;
    connectionId: string;
    sql: string;
    downSql?: string | null;
    generatedBy?: MigrationGeneratedBy;
    token?: string | null;
    onClose: () => void;
    onCreated: (migration: MigrationResponse) => Promise<void> | void;
    returnFocusTo?: HTMLElement | null;
    affectedObjects?: SchemaAffectedObject[];
    currentSchemaEpoch?: number | null;
    clientSchemaEpoch?: number | null;
    initialLabel?: string;
  } = $props();
  let label = $state("");
  let validated = $state(false);
  let simulate = $state(false);
  let status = $state<"idle" | "creating" | "success" | "error" | "blocked">("idle");
  let message = $state("");
  let blocker = $state<MigrationBackendBlocker | null>(null);
  let dialog = $state<HTMLDivElement | null>(null);
  const guard = new MigrationIdempotentSubmitGuard();
  let activeAttempt: ReturnType<MigrationIdempotentSubmitGuard["begin"]> = null;

  $effect(() => {
    if (!open) return;
    label = initialLabel;
    tick().then(() => dialog?.focus());
  });
  function close() {
    if (activeAttempt) guard.cancel(activeAttempt);
    activeAttempt = null;
    onClose();
    returnFocusTo?.focus();
  }
  async function create() {
    if (status === "creating" || !validated || !label.trim()) return;
    const attempt = guard.begin("create-migration", `create:${label}:${sql.length}`);
    if (!attempt) return;
    activeAttempt = attempt;
    status = "creating";
    blocker = null;
    message = "Creating migration…";
    const body: CreateMigrationRequest = {
      label: label.trim(),
      up_sql: sql,
      down_sql: downSql,
      generated_by:
        generatedBy === "restore" || generatedBy === "auto_migration" ? "manual" : generatedBy,
    };
    const result = await api.create(connectionId, body, token);
    if (!result.ok) {
      guard.failForRetry(attempt);
      activeAttempt = null;
      const recovery = MIGRATION_RECOVERY[api.classifyFailure(result)];
      blocker = {
        type: recovery.type,
        recovery,
        message: result.error.error,
        nextActions: [recovery.primaryAction, ...recovery.secondaryActions],
        failure: result,
      };
      status = recovery.severity === "blocked" ? "blocked" : "error";
      message = result.error.error;
      return;
    }
    guard.succeed(attempt);
    activeAttempt = null;
    status = "success";
    message = simulate
      ? "Migration created after validation and simulation review."
      : "Migration created.";
    await onCreated(result.data);
  }
</script>

{#if open}
  <div class="scrim" role="presentation" onclick={close}></div>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="save-migration-title"
    tabindex="-1"
    bind:this={dialog}
    onkeydown={(event) => {
      if (event.key === "Escape") close();
    }}
  >
    <header>
      <h2 id="save-migration-title">Save change as migration</h2>
      <button type="button" aria-label="Close migration modal" onclick={close}>×</button>
    </header>
    <label for="migration-label">Migration label</label>
    <input
      id="migration-label"
      bind:value={label}
      disabled={status === "creating"}
      placeholder="Describe this schema change"
    />
    <MigrationValidationPanel
      {api}
      {connectionId}
      {sql}
      {token}
      {blocker}
      onValidated={(valid) => (validated = valid)}
    />
    <label class="check"
      ><input type="checkbox" bind:checked={simulate} disabled={status === "creating"} /> Run optional
      simulation before handoff</label
    >
    {#if currentSchemaEpoch !== null || clientSchemaEpoch !== null}
      <div class="meta" role="status">
        <span>Current schema epoch: {currentSchemaEpoch ?? "unknown"}</span>
        <span>Client schema epoch: {clientSchemaEpoch ?? "unknown"}</span>
      </div>
    {/if}
    {#if affectedObjects.length}
      <div class="affected" aria-label="Affected schema objects">
        <strong>Affected objects</strong>
        <ul>
          {#each affectedObjects as object (`${object.type}:${object.schema_name}:${object.name}:${object.operation}`)}<li
            >
              {object.operation}: {object.schema_name}.{object.name}
            </li>{/each}
        </ul>
      </div>
    {/if}
    <pre aria-label="Backend-authored SQL preview">{sql}</pre>
    {#if status === "blocked" || status === "error"}<MigrationApplyBlockerPanel
        {blocker}
        recovery={blocker?.recovery}
      />{/if}
    {#if message}<p class="message" role={status === "success" ? "status" : "alert"}>
        {message}
      </p>{/if}
    <footer>
      <button type="button" onclick={close}>Cancel</button><button
        type="button"
        onclick={create}
        disabled={status === "creating" || !validated || !label.trim()}
        >{status === "creating" ? "Creating…" : "Create migration"}</button
      >
    </footer>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.42);
    z-index: 40;
  }
  .modal {
    position: fixed;
    z-index: 41;
    inset: 5vh max(1rem, calc(50vw - 32rem)) auto;
    max-height: 90vh;
    overflow: auto;
    display: grid;
    gap: 0.85rem;
    background: white;
    border-radius: 1rem;
    padding: 1rem;
    box-shadow: 0 24px 80px rgba(15, 23, 42, 0.25);
  }
  header,
  footer {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    align-items: center;
  }
  h2 {
    margin: 0;
  }
  label {
    font-weight: 650;
  }
  input,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.55rem 0.75rem;
  }
  pre {
    white-space: pre-wrap;
    background: #0f172a;
    color: #e2e8f0;
    border-radius: 0.75rem;
    padding: 0.85rem;
    max-height: 12rem;
    overflow: auto;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .meta,
  .affected {
    border: 1px solid #e2e8f0;
    border-radius: 0.75rem;
    padding: 0.75rem;
    display: grid;
    gap: 0.35rem;
    background: #f8fafc;
  }
  .affected ul {
    margin: 0.25rem 0 0;
    padding-left: 1.25rem;
  }
  .message {
    margin: 0;
  }
</style>
