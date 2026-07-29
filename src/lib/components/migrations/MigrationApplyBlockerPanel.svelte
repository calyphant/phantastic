<script lang="ts">
  import type { MigrationBackendBlocker } from "$lib/stores/migrations/context";
  import type { MigrationRecoveryMetadata } from "$lib/stores/migrations/recovery";

  let {
    blocker = null,
    recovery = null,
    onAction = undefined,
  }: {
    blocker?: MigrationBackendBlocker | null;
    recovery?: MigrationRecoveryMetadata | null;
    onAction?: ((action: string) => void) | undefined;
  } = $props();
  const data = $derived(blocker?.recovery ?? recovery);
  const message = $derived(
    blocker?.message ?? data?.message ?? "Refresh migration state and try again."
  );
  const actions = $derived(
    blocker?.nextActions?.length
      ? blocker.nextActions
      : data
        ? [data.primaryAction, ...data.secondaryActions]
        : ["refresh"]
  );
</script>

{#if data}
  <section
    class="blocker blocker--{data.severity}"
    role={data.severity === "blocked" || data.severity === "error" ? "alert" : "status"}
    aria-labelledby="migration-blocker-title"
  >
    <div>
      <p class="eyebrow">{data.type.replaceAll("_", " ")}</p>
      <h3 id="migration-blocker-title">{data.title}</h3>
      <p>{message}</p>
    </div>
    <div class="actions" aria-label="Recovery actions">
      {#each actions as action}
        <button type="button" onclick={() => onAction?.(action)}
          >{action.replaceAll("_", " ")}</button
        >
      {/each}
    </div>
  </section>
{/if}

<style>
  .blocker {
    border: 1px solid #f59e0b;
    background: #fffbeb;
    border-radius: 1rem;
    padding: 1rem;
    display: grid;
    gap: 0.75rem;
  }
  .blocker--error {
    border-color: #ef4444;
    background: #fef2f2;
  }
  .blocker--info {
    border-color: #38bdf8;
    background: #f0f9ff;
  }
  .eyebrow {
    margin: 0 0 0.25rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 0.72rem;
    color: #64748b;
  }
  h3,
  p {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    background: white;
    padding: 0.45rem 0.7rem;
    text-transform: capitalize;
  }
</style>
