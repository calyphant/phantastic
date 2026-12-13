<script lang="ts">
  import {
    browserClient,
    cancelRun,
    workspace,
    type PromotionRunResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    PROMOTION_STEPS,
    TERMINAL_PROMOTION_STATUSES,
    promotionItemCounts,
    promotionStep,
    type PromotionStep,
  } from "#lib/domain/migrations/promotion.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import ApplyStep from "./ApplyStep.svelte";
  import DriftStep from "./DriftStep.svelte";
  import ImportStep from "./ImportStep.svelte";

  // One promotion run's wizard (Phase 6 task 67, D27). The step comes from the run, so a
  // reload lands on the same step. Each step shows the run's state honestly; the drift check,
  // import and apply actions land in tasks 68 and 69. A stale drift (task 69) holds the
  // wizard on the drift check until the report is re-run: `staleFor` keys the override on the
  // report's stamp, so a fresh report — or a run the server reset — releases it.

  let {
    workspaceId,
    run,
    targetSchema,
    role,
    onChanged,
  }: {
    workspaceId: string;
    run: PromotionRunResponse;
    /** The schema from `?schema=`, chosen at the drift check (D27). */
    targetSchema: string | null;
    /** Who is reading: only an owner or admin may cancel (C7). */
    role: WorkspaceRole | null;
    /** After a step mutates the run, so the page re-reads it. */
    onChanged: () => Promise<unknown>;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const isAdmin = $derived(role === "owner" || role === "admin");
  const isTerminal = $derived(
    (TERMINAL_PROMOTION_STATUSES as readonly string[]).includes(run.status)
  );
  let staleFor = $state<string | null>(null);
  const reportStamp = $derived(run.drift_report?.introspection_timestamp ?? run.updated_at ?? null);
  const step = $derived(
    staleFor !== null && staleFor === reportStamp ? "drift" : promotionStep(run)
  );
  const counts = $derived(promotionItemCounts(run));
  const items = $derived(run.items ?? []);

  const cancelling = createIntentMutation(() => cancelRun(browserClient(scope), run.id), {
    idempotent: false,
    onSuccess: async () => {
      await onChanged();
    },
  });

  const stepLabel = (item: PromotionStep) =>
    item === "drift"
      ? m.promote_run_step_drift()
      : item === "import"
        ? m.promote_run_step_import()
        : item === "apply"
          ? m.promote_run_step_apply()
          : m.promote_run_step_outcome();
  /** `done` for a step the run has passed, `current` for the one it is on. */
  const stateOf = (item: PromotionStep) => {
    if (step === "outcome") return "done";
    const at = PROMOTION_STEPS.indexOf(step);
    const here = PROMOTION_STEPS.indexOf(item);
    return here < at ? "done" : here === at ? "current" : "upcoming";
  };
</script>

<div class="grid gap-4" data-testid="promotion-run">
  <div class="flex flex-wrap items-center gap-2">
    <h2 class="text-lg font-semibold">{m.promote_run_title()}</h2>
    <StatusBadge kind="promotion" value={run.status} />
    {#if isAdmin && !isTerminal}
      <Button
        variant="outline"
        size="sm"
        disabled={cancelling.pending}
        onclick={() => void cancelling.submit()}
        data-testid="promotion-cancel"
      >
        {cancelling.pending ? m.promote_apply_cancelling() : m.promote_apply_cancel()}
      </Button>
    {/if}
  </div>
  {#if cancelling.error}
    <p class="text-sm text-destructive" role="alert">{m.promote_apply_cancel_failed()}</p>
  {/if}

  <ol aria-label={m.promote_run_steps()} class="flex flex-wrap gap-4" data-testid="promotion-steps">
    {#each PROMOTION_STEPS as item (item)}
      {@const state = stateOf(item)}
      <li
        aria-current={state === "current" ? "step" : undefined}
        class="text-sm"
        data-testid={`promotion-step-${item}`}
      >
        <span class="font-medium">{stepLabel(item)}</span>
        {#if state === "done"}
          <span class="text-text-secondary"> · {m.promote_run_step_done()}</span>
        {:else if state === "current"}
          <span class="text-text-secondary"> · {m.promote_run_step_current()}</span>
        {/if}
      </li>
    {/each}
    {#if step === "outcome"}
      <li aria-current="step" class="text-sm" data-testid="promotion-step-outcome">
        <span class="font-medium">{m.promote_run_step_outcome()}</span>
        <span class="text-text-secondary"> · {m.promote_run_step_current()}</span>
      </li>
    {/if}
  </ol>

  <div data-testid="promotion-step-body">
    {#if step === "drift"}
      <DriftStep {workspaceId} {run} {targetSchema} {role} {onChanged} />
    {:else if step === "import"}
      <ImportStep {workspaceId} {run} {targetSchema} {role} {onChanged} />
    {:else if step === "apply"}
      <ApplyStep
        {workspaceId}
        {run}
        {targetSchema}
        {role}
        {onChanged}
        onStaleDrift={() => {
          staleFor = reportStamp;
        }}
      />
    {:else}
      <section aria-labelledby="promotion-outcome-heading" class="grid gap-2">
        <h3 id="promotion-outcome-heading" class="text-base font-semibold">
          {m.promote_run_step_outcome()}
        </h3>
        {#if run.status === "applied"}
          <p class="text-sm">{m.promote_run_applied()}</p>
        {/if}
        {#if items.length === 0}
          <p class="text-sm text-text-secondary">{m.promote_run_no_items()}</p>
        {:else}
          <p class="text-sm">{m.promote_run_items({ count: items.length })}</p>
          <ul class="flex flex-wrap gap-3" data-testid="promotion-item-counts">
            {#each counts as { status, count } (status)}
              {#if count > 0}
                <li class="flex items-center gap-1 text-sm">
                  <StatusBadge kind="migration" value={status} />
                  <span>{count}</span>
                </li>
              {/if}
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  </div>
</div>
