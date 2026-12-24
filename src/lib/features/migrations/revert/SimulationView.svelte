<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { RollbackSimulationResponse } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { dataLossRiskLabel } from "#lib/domain/migrations/revert.ts";
  import { m } from "#paraglide/messages.js";

  // A rollback-to or rewind simulation (Phase 6 tasks 73 and 74, D29): the hops, what is dropped
  // and restored, whether the projection completed, and the data-loss estimate. Rows at risk the
  // server cannot estimate read as Unknown, never as zero (C43, D29).

  let { simulation }: { simulation: RollbackSimulationResponse } = $props();

  const estimate = $derived(simulation.data_loss_estimate);
  const dropped = $derived(simulation.dropped_objects ?? []);
  const restored = $derived(simulation.restored_objects ?? []);
</script>

<section
  aria-labelledby="revert-simulation-heading"
  class="grid gap-3"
  data-testid="revert-simulation"
>
  <h3 id="revert-simulation-heading" class="text-base font-semibold">
    {m.revert_simulation_title()}
  </h3>

  <dl class="grid gap-1 text-sm">
    <div class="flex gap-2">
      <dt class="text-text-secondary">{m.revert_simulation_hops()}</dt>
      <dd class="font-medium" data-testid="revert-simulation-hops">{simulation.hops}</dd>
    </div>
    <div class="flex gap-2">
      <dt class="text-text-secondary">{m.revert_data_loss_title()}</dt>
      <dd class="flex items-center gap-1" data-testid="revert-simulation-data-loss">
        {#if estimate.risk === "lossy"}
          <TriangleAlertIcon class="size-4 text-warning" aria-hidden="true" />
        {:else}
          <CircleCheckIcon class="size-4 text-success" aria-hidden="true" />
        {/if}
        <span>{dataLossRiskLabel(estimate.risk)}</span>
      </dd>
    </div>
    <div class="flex gap-2">
      <dt class="text-text-secondary">{m.revert_rows_at_risk()}</dt>
      <dd data-testid="revert-simulation-rows-at-risk">
        {estimate.estimated_rows_at_risk ?? m.migrations_field_unknown()}
      </dd>
    </div>
  </dl>

  {#if estimate.reason}
    <p class="text-sm text-text-secondary">{estimate.reason}</p>
  {/if}

  <p>
    {#if simulation.projection_complete}
      <Badge variant="outline" data-testid="revert-simulation-projection">
        <CircleCheckIcon aria-hidden="true" />
        {m.revert_projection_complete()}
      </Badge>
    {:else}
      <Badge variant="outline" data-testid="revert-simulation-projection">
        <CircleXIcon aria-hidden="true" />
        {m.revert_projection_incomplete()}
      </Badge>
    {/if}
  </p>

  {#if dropped.length > 0}
    <div class="grid gap-1">
      <h4 class="text-sm font-medium">{m.revert_dropped_objects()}</h4>
      <ul class="grid gap-1 text-sm" data-testid="revert-simulation-dropped">
        {#each dropped as object (object)}
          <li class="font-mono text-xs break-words">{object}</li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if restored.length > 0}
    <div class="grid gap-1">
      <h4 class="text-sm font-medium">{m.revert_restored_objects()}</h4>
      <ul class="grid gap-1 text-sm" data-testid="revert-simulation-restored">
        {#each restored as object (object)}
          <li class="font-mono text-xs break-words">{object}</li>
        {/each}
      </ul>
    </div>
  {/if}
</section>
