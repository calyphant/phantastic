<script lang="ts">
  import type { PromotionRunResponse } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import {
    PROMOTION_STEPS,
    promotionItemCounts,
    promotionStep,
    type PromotionStep,
  } from "#lib/domain/migrations/promotion.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // One promotion run's wizard (Phase 6 task 67, D27). The step comes from the run, so a
  // reload lands on the same step. Each step shows the run's state honestly; the drift check,
  // import and apply actions land in tasks 68 and 69.

  let { run }: { run: PromotionRunResponse } = $props();

  const step = $derived(promotionStep(run));
  const counts = $derived(promotionItemCounts(run));
  const items = $derived(run.items ?? []);
  const report = $derived(run.drift_report ?? null);
  const locale = $derived(getLocale());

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
  </div>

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
      <section aria-labelledby="promotion-drift-heading" class="grid gap-2">
        <h3 id="promotion-drift-heading" class="text-base font-semibold">
          {m.promote_run_step_drift()}
        </h3>
        {#if report}
          <div class="flex flex-wrap items-center gap-2" data-testid="promotion-drift-report">
            <StatusBadge kind="drift" value={report.status} />
            <span class="text-sm text-text-secondary">
              {m.promote_run_drift_findings({ count: report.findings.length })}
            </span>
            <span class="text-sm text-text-secondary">
              {m.promote_run_drift_checked({
                when: formatAbsolute(report.introspection_timestamp, undefined, locale) ?? "",
              })}
            </span>
          </div>
        {:else}
          <p class="text-sm text-text-secondary">{m.promote_run_drift_none()}</p>
        {/if}
      </section>
    {:else if step === "import"}
      <section aria-labelledby="promotion-import-heading" class="grid gap-2">
        <h3 id="promotion-import-heading" class="text-base font-semibold">
          {m.promote_run_step_import()}
        </h3>
        {#if items.length === 0}
          <p class="text-sm text-text-secondary">{m.promote_run_no_items()}</p>
        {:else}
          <p class="text-sm">{m.promote_run_items({ count: items.length })}</p>
          <p class="text-sm text-text-secondary">{m.promote_run_import_ready()}</p>
        {/if}
      </section>
    {:else if step === "apply"}
      <section aria-labelledby="promotion-apply-heading" class="grid gap-2">
        <h3 id="promotion-apply-heading" class="text-base font-semibold">
          {m.promote_run_step_apply()}
        </h3>
        {#if items.length === 0}
          <p class="text-sm text-text-secondary">{m.promote_run_no_items()}</p>
        {:else}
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
          {#if run.status === "applying"}
            <p class="text-sm text-text-secondary">{m.promote_run_applying()}</p>
          {:else}
            <p class="text-sm text-text-secondary">{m.promote_run_apply_ready()}</p>
          {/if}
        {/if}
      </section>
    {:else}
      <section aria-labelledby="promotion-outcome-heading" class="grid gap-2">
        <h3 id="promotion-outcome-heading" class="text-base font-semibold">
          {m.promote_run_step_outcome()}
        </h3>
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
