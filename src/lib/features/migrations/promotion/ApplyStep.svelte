<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { untrack } from "svelte";
  import {
    applyRun,
    browserClient,
    workspace,
    type PromotionRunResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { promotionItemCounts } from "#lib/domain/migrations/promotion.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import { roleRefusalMessage } from "#lib/features/errors/role.ts";
  import { ApplyFlow } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import BackupStep from "#lib/features/migrations/apply/BackupStep.svelte";
  import ForceApplyDialog from "#lib/features/migrations/apply/ForceApplyDialog.svelte";
  import { m } from "#paraglide/messages.js";

  // The promotion apply step (Phase 6 task 69, D27): the run's items through the apply flow
  // of task 27, with the drift report's epoch and checksum (D27) and one confirmation for the
  // whole run (D11). The step the flow lands on decides what shows; the run itself, re-read
  // after each answer and on every promotion frame, decides the wizard's step. A stale drift
  // (2026-12-13, backend question 91) means three different things, and the run says which:
  // the run is `blocked` — offer a drift re-check, on the drift step; the run is `ready` with
  // a warning report — offer a force approval; the run is `ready` with a report that needs
  // review — show the findings and wait for a review approval, never a re-check.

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
    /** Who is reading: the apply needs an admin (C12). */
    role: WorkspaceRole | null;
    /** After a step mutates the run, so the page re-reads it. */
    onChanged: () => Promise<unknown>;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const isAdmin = $derived(role === "owner" || role === "admin");
  const items = $derived(run.items ?? []);
  const counts = $derived(promotionItemCounts(run));
  // The target's state as the drift check last saw it; apply names it for optimistic
  // concurrency, and the server answers `PROMOTION_DRIFT_STALE` when it moved on.
  const target = $derived({
    schema: targetSchema ?? "public",
    epoch: run.drift_report?.target_schema_epoch ?? null,
    checksum: run.drift_report?.target_schema_checksum ?? null,
  });

  const flow = new ApplyFlow({
    send: (gates, signal) => applyRun(browserClient(scope), run.id, target, gates, signal),
    onSettled: () => onChanged(),
  });
  $effect(() => () => flow.cancel());
  const step = $derived(flow.step);

  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  $effect(() => {
    if (step.kind === "confirm") {
      const challenge = step.challenge;
      untrack(() => dialog?.ask(challenge));
    }
  });

  const stale = $derived(
    step.kind === "refused" &&
      step.answer.kind === "refused" &&
      step.answer.code === "PROMOTION_DRIFT_STALE"
  );
  const driftStatus = $derived(run.drift_report?.status ?? null);
  const reviewFindings = $derived(
    (run.drift_report?.findings ?? []).filter((finding) => finding.severity === "requires_review")
  );
  let forceOpen = $state(false);
  // A stale refusal re-reads the run once, so the wizard's step follows the run's own status
  // (C1): blocked moves to the drift step, ready stays here with the force or review offer.
  let staleNotified = $state(false);
  $effect(() => {
    if (stale && !staleNotified) {
      staleNotified = true;
      untrack(() => void onChanged());
    } else if (!stale) {
      staleNotified = false;
    }
  });
</script>

<section aria-labelledby="promotion-apply-heading" class="grid gap-3" data-testid="promotion-apply">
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
    <ol class="grid gap-1 text-sm" aria-label={m.promote_run_items({ count: items.length })}>
      {#each items as item, index (index)}
        <li
          class="flex items-center gap-2"
          data-testid="promotion-apply-item"
          data-status={item.status}
        >
          <StatusBadge kind="migration" value={item.status} />
          <span>{m.promote_apply_migration({ index: item.order_index + 1 })}</span>
        </li>
      {/each}
    </ol>
  {/if}

  {#if run.status === "ready" && (step.kind === "ready" || step.kind === "sending")}
    {#if isAdmin}
      <Button
        disabled={items.length === 0 || flow.busy}
        onclick={() => void flow.start()}
        data-testid="promotion-apply-run"
      >
        {#if flow.busy}<LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />{/if}
        {m.promote_apply_send()}
      </Button>
    {/if}
  {:else if step.kind === "confirm"}
    <p class="text-sm text-text-secondary">{m.promote_apply_confirming()}</p>
  {:else if step.kind === "confirm_unavailable"}
    <Alert.Root data-testid="promotion-apply-confirm-unavailable">
      <TriangleAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_confirm_unavailable()}</Alert.Title>
      <Alert.Description>{step.message}</Alert.Description>
    </Alert.Root>
    <Button variant="outline" disabled={flow.busy} onclick={() => void flow.tryAgain()}
      >{m.migrations_try_again()}</Button
    >
  {:else if step.kind === "backup"}
    <BackupStep
      {workspaceId}
      connectionId={run.target_connection_id}
      message={step.message}
      tooOld={step.tooOld}
      freshnessMinutes={null}
      busy={flow.busy}
      onchoose={(choice) => void flow.useBackup(choice)}
    />
  {:else if step.kind === "blocked"}
    <Alert.Root
      variant="destructive"
      data-testid="promotion-apply-blocked"
      data-code={step.answer.code}
    >
      <ShieldAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_blocked()}</Alert.Title>
      <Alert.Description>
        <p>{step.answer.message}</p>
        {#each step.answer.warnings as warning, i (i)}<p>{warning}</p>{/each}
        {#if step.answer.nextActions.length > 0}
          <ul class="mt-1 list-disc pl-5">
            {#each step.answer.nextActions as action (action.code)}
              <li>{action.label}</li>
            {/each}
          </ul>
        {/if}
      </Alert.Description>
    </Alert.Root>
    <Button variant="outline" disabled={flow.busy} onclick={() => void flow.tryAgain()}
      >{m.migrations_try_again()}</Button
    >
  {:else if step.kind === "queued"}
    <Alert.Root data-testid="promotion-apply-queued" aria-live="polite">
      <LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />
      <Alert.Title>{m.promote_apply_queued()}</Alert.Title>
      <Alert.Description>{m.promote_apply_queued_hint()}</Alert.Description>
    </Alert.Root>
  {:else if step.kind === "promotion_run" || run.status === "applying"}
    <p class="text-sm text-text-secondary" aria-live="polite">{m.promote_run_applying()}</p>
  {:else if step.kind === "failed"}
    <Alert.Root variant="destructive" data-testid="promotion-apply-failed">
      <CircleXIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_failed()}</Alert.Title>
      <Alert.Description>{step.message}</Alert.Description>
    </Alert.Root>
  {:else if step.kind === "stale_key"}
    <Alert.Root data-testid="promotion-apply-stale">
      <TriangleAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_stale_key()}</Alert.Title>
      <Alert.Description>{step.message}</Alert.Description>
    </Alert.Root>
    <Button disabled={flow.busy} onclick={() => void flow.restart()}
      >{m.migrations_confirm_again()}</Button
    >
  {:else if step.kind === "refused"}
    {#if stale}
      {@const answer = step.answer}
      {#if run.status === "blocked" || driftStatus === "hard_block"}
        <!-- The run is blocked: the drift check is where it returns to `ready`. -->
        <Alert.Root variant="destructive" data-testid="promotion-apply-drift-stale">
          <ShieldAlertIcon aria-hidden="true" />
          <Alert.Title>{m.promote_apply_stale_title()}</Alert.Title>
          <Alert.Description>
            <p>{answer.message}</p>
          </Alert.Description>
        </Alert.Root>
        <Button
          variant="outline"
          onclick={() => void onChanged()}
          data-testid="promotion-apply-back-to-drift">{m.promote_apply_back_to_drift()}</Button
        >
      {:else if driftStatus === "warning"}
        <!-- The run stayed `ready`: a warning drift takes a force approval, not a re-check. -->
        <Alert.Root data-testid="promotion-apply-drift-warning">
          <TriangleAlertIcon aria-hidden="true" />
          <Alert.Title>{m.promote_apply_warning_title()}</Alert.Title>
          <Alert.Description>
            <p>{answer.message}</p>
            <p>{m.promote_apply_warning_hint()}</p>
          </Alert.Description>
        </Alert.Root>
        {#if isAdmin}
          <Button
            variant="outline"
            onclick={() => (forceOpen = true)}
            data-testid="promotion-apply-force">{m.promote_apply_force()}</Button
          >
        {/if}
      {:else if driftStatus === "requires_review"}
        <!-- The run stayed `ready`: the findings need a review approval, never a re-check. -->
        <Alert.Root data-testid="promotion-apply-drift-review">
          <TriangleAlertIcon aria-hidden="true" />
          <Alert.Title>{m.promote_apply_review_title()}</Alert.Title>
          <Alert.Description>
            <p>{answer.message}</p>
            <p>{m.promote_apply_review_hint()}</p>
          </Alert.Description>
        </Alert.Root>
        {#if reviewFindings.length > 0}
          <h4 class="text-sm font-medium">{m.promote_apply_review_findings()}</h4>
          <ul class="grid gap-2" data-testid="promotion-apply-review-findings">
            {#each reviewFindings as finding (finding.object_key ?? finding.message)}
              <li class="grid gap-1 rounded-md border p-3">
                <div class="flex flex-wrap items-center gap-2">
                  <StatusBadge kind="finding" value={finding.severity} />
                  <code class="text-xs text-text-secondary">{finding.code}</code>
                </div>
                <p class="text-sm">{finding.message}</p>
                {#if finding.review_reason}<p class="text-sm text-text-secondary">
                    {finding.review_reason}
                  </p>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      {:else}
        <Alert.Root variant="destructive" data-testid="promotion-apply-drift-stale">
          <ShieldAlertIcon aria-hidden="true" />
          <Alert.Title>{m.promote_apply_stale_title()}</Alert.Title>
          <Alert.Description>
            <p>{answer.message}</p>
          </Alert.Description>
        </Alert.Root>
        <Button
          variant="outline"
          onclick={() => void onChanged()}
          data-testid="promotion-apply-back-to-drift">{m.promote_apply_back_to_drift()}</Button
        >
      {/if}
    {:else}
      {@const answer = step.answer}
      <Alert.Root variant="destructive" data-testid="promotion-apply-refused">
        <ShieldAlertIcon aria-hidden="true" />
        <Alert.Title>{m.migrations_apply_refused()}</Alert.Title>
        <Alert.Description>
          {#if answer.kind === "role"}
            <p>{answer.detail ? roleRefusalMessage(answer.detail) : answer.message}</p>
          {:else if answer.kind === "access"}
            <p>{answer.message}</p>
            {#if answer.hint}<p>{answer.hint}</p>{/if}
            {#if answer.missingPrivileges.length > 0}
              <p class="font-mono text-xs">{answer.missingPrivileges.join(", ")}</p>
            {/if}
          {:else if answer.kind === "refused"}
            <p>{answer.message || answer.code}</p>
          {:else}
            <p>{answer.message}</p>
          {/if}
        </Alert.Description>
      </Alert.Root>
    {/if}
  {:else if step.kind === "applied" || step.kind === "registered"}
    <Alert.Root data-testid="promotion-apply-done" aria-live="polite">
      <CircleCheckIcon aria-hidden="true" />
      <Alert.Title>{m.promote_run_applied()}</Alert.Title>
    </Alert.Root>
  {/if}
</section>

<ForceApplyDialog
  bind:open={forceOpen}
  target={m.promote_run_items({ count: items.length })}
  onforce={(reason) => flow.force(reason)}
/>

<ConfirmTokenDialog
  bind:this={dialog}
  title={m.promote_apply_confirm_title()}
  target={m.promote_run_items({ count: items.length })}
  consequence={m.promote_apply_confirm_consequence()}
  confirmLabel={m.promote_apply_send()}
  sql={[]}
  inputKey={run.id}
  onConfirm={(token, signal) => flow.confirm(token, signal)}
  onExpire={() => void flow.tryAgain()}
  onDismiss={() => flow.dismiss()}
/>
