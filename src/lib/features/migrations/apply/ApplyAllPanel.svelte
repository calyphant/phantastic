<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { untrack } from "svelte";
  import { applyAll, browserClient, workspace, type MigrationResponse } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { RowContext } from "#lib/domain/migrations/actions.ts";
  import { failingMigrations } from "#lib/domain/migrations/apply-all.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import { roleRefusalMessage } from "#lib/features/errors/role.ts";
  import { subscribe } from "#lib/features/realtime/dispatch.ts";
  import { m } from "#paraglide/messages.js";
  import { ApplyFlow, type FlowStep } from "./apply-flow.svelte.ts";
  import BackupStep from "./BackupStep.svelte";

  // Apply all on the timeline header (Phase 6 task 33). It names the pending rows the timeline has
  // loaded and says when the server may hold more, since `apply-all` runs every pending migration
  // of the active branch whether or not it is loaded. The same flow as a row's Apply sends it
  // (task 27): one token confirms the whole set, and a renewed token says the set changed (D11).
  // A `202` hands the outcome to the frames, which finish one migration each (D7, D13).

  let {
    workspaceId,
    connectionId,
    pending,
    hasMore,
    ctx,
    firstPendingId,
    onsettled,
    onclose,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The loaded pending rows of the active branch, in run order. */
    pending: MigrationResponse[];
    /** Whether the timeline has pages it has not loaded. */
    hasMore: boolean;
    ctx: RowContext;
    firstPendingId: string | null;
    /** `ids` are the loaded pending rows the intent was sent for. */
    onsettled: (step: FlowStep, ids: string[]) => void;
    onclose: () => void;
  } = $props();

  // The set the person saw when they pressed Apply all: what the queued job's frames are counted
  // against when the `202` gives no count.
  let sentFor: string[] = [];
  const flow = new ApplyFlow({
    send: (gates, signal) =>
      applyAll(browserClient(workspace(workspaceId)), connectionId, gates, signal),
    onSettled: (step) => onsettled(step, sentFor),
  });
  $effect(() => () => flow.cancel());

  function start() {
    sentFor = pending.map((row) => row.id);
    void flow.start();
  }

  const step = $derived(flow.step);
  const leaseHeld = $derived(ctx.lease.applying);
  const accessBlocker = $derived(ctx.apply.allowed ? null : ctx.apply.blocker.label);
  const sql = $derived(pending.map((row) => row.up_sql));
  const target = $derived(m.migrations_apply_all_target({ count: pending.length }));

  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  // The first challenge opens the dialog. A renewed one is asked inside `confirmSet` instead, so
  // the dialog stays open on the new set rather than closing on the resend that got it.
  $effect(() => {
    if (step.kind === "confirm" && !step.renewed) {
      const challenge = step.challenge;
      untrack(() => dialog?.ask(challenge));
    }
  });

  async function confirmSet(token: string, signal: AbortSignal) {
    await flow.confirm(token, signal);
    const next = flow.step;
    if (next.kind === "confirm" && next.renewed) {
      dialog?.ask({ ...next.challenge, message: m.migrations_apply_all_set_changed() });
      // Not done: the dialog keeps the question open for the new token.
      throw new Error("the pending set changed");
    }
  }

  // Progress of a queued batch, from the frames of this connection. The batch stops at its first
  // failure, so one `migration_failed` ends the intent.
  let applied = $state(0);
  let stoppedAt = $state<string | null>(null);
  const total = $derived(step.kind === "queued" ? (step.count ?? sentFor.length) : sentFor.length);
  $effect(() => {
    const where = { workspaceId, connectionId };
    const offApplied = subscribe("migration_applied", where, () => {
      if (flow.step.kind !== "queued") return;
      applied += 1;
      if (applied >= total) flow.finish({ applied: true });
    });
    const offFailed = subscribe("migration_failed", where, (event) => {
      if (flow.step.kind !== "queued") return;
      stoppedAt =
        pending.find((row) => row.id === event.migration_id)?.version ?? event.migration_id;
      flow.finish({ applied: false, message: event.error_code });
    });
    return () => {
      offApplied();
      offFailed();
    };
  });
</script>

<div class="grid gap-4" data-testid="apply-all-panel">
  <p class="text-sm" data-testid="apply-all-count">
    {pending.length > 0
      ? m.migrations_apply_all_loaded({ count: pending.length })
      : m.migrations_apply_all_none()}
  </p>
  {#if hasMore}
    <p class="text-sm text-text-secondary" data-testid="apply-all-more">
      {m.migrations_apply_all_more()}
    </p>
  {/if}

  {#if pending.length > 0}
    <ol class="grid gap-1 text-sm" aria-label={target}>
      {#each pending as row (row.id)}
        <li class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-xs text-text-secondary">{row.version}</span>
          <span class="font-medium">{row.label ?? row.version}</span>
          {#if row.risk_level}<RiskBadge level={row.risk_level} />{/if}
        </li>
      {/each}
    </ol>
  {/if}

  {#if (step.kind === "ready" || step.kind === "sending") && (accessBlocker || leaseHeld)}
    <section aria-labelledby="apply-all-gates" data-testid="apply-gates">
      <h3 id="apply-all-gates" class="mb-1 text-sm font-medium">{m.migrations_waits_for()}</h3>
      <ul class="grid gap-1 text-sm">
        {#if accessBlocker}<li data-gate="access">{accessBlocker}</li>{/if}
        {#if leaseHeld}
          <li data-gate="lease">
            {ctx.lease.migrationVersion && ctx.lease.startedAt
              ? m.migration_blocker_lease_named({
                  version: ctx.lease.migrationVersion,
                  time: ctx.formatTime(ctx.lease.startedAt),
                })
              : m.migration_blocker_lease()}
          </li>
        {/if}
      </ul>
    </section>
  {/if}

  {#if step.kind === "ready" || step.kind === "sending"}
    <Button
      disabled={accessBlocker !== null || leaseHeld || flow.busy}
      onclick={start}
      data-testid="apply-all-send"
    >
      {#if flow.busy}<LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />{/if}
      {m.migrations_apply_all()}
    </Button>
  {:else if step.kind === "confirm"}
    <p class="text-sm text-text-secondary">{m.migrations_apply_confirming()}</p>
  {:else if step.kind === "confirm_unavailable"}
    <Alert.Root data-testid="confirm-unavailable">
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
      {connectionId}
      message={step.message}
      tooOld={step.tooOld}
      freshnessMinutes={null}
      busy={flow.busy}
      onchoose={(choice) => void flow.useBackup(choice)}
    />
  {:else if step.kind === "blocked"}
    {@const answer = step.answer}
    {@const failing =
      answer.code === "PROJECTED_CHAIN_VALIDATION_FAILED"
        ? failingMigrations(answer.conflicts ?? [])
        : []}
    <Alert.Root variant="destructive" data-testid="apply-blocked" data-code={answer.code}>
      <ShieldAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_blocked()}</Alert.Title>
      <Alert.Description>
        <p>{answer.message}</p>
        {#if failing.length > 0}
          <p>{m.migrations_apply_all_chain_failed()}</p>
          <ul class="list-disc pl-5 font-mono text-xs" data-testid="chain-failing">
            {#each failing as name (name)}<li>{name}</li>{/each}
          </ul>
        {/if}
        {#if answer.code === "BATCH_GOVERNANCE_INPUT_REQUIRED"}
          <p data-testid="batch-backup">{m.migrations_apply_all_batch_backup()}</p>
        {/if}
        {#if answer.nextWindowStartsAt}
          <p>{m.migrations_window_next({ when: ctx.formatTime(answer.nextWindowStartsAt) })}</p>
        {/if}
        {#if answer.lease?.migration_version}
          <p>{m.migrations_lease_holder({ version: answer.lease.migration_version })}</p>
        {/if}
        {#each answer.warnings as warning, i (i)}<p>{warning}</p>{/each}
        {#if answer.nextActions.length > 0}
          <ul class="mt-1 list-disc pl-5" data-testid="next-actions">
            {#each answer.nextActions as action (action.code)}
              <li data-effect={action.effect}>
                {#if action.effect === "first_pending" && firstPendingId}
                  <a
                    class="underline"
                    href={`#migration-${firstPendingId}`}
                    onclick={() => onclose()}>{action.label}</a
                  >
                {:else}
                  {action.label}
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </Alert.Description>
    </Alert.Root>
    <Button variant="outline" disabled={flow.busy} onclick={() => void flow.tryAgain()}
      >{m.migrations_try_again()}</Button
    >
  {:else if step.kind === "queued"}
    <Alert.Root data-testid="apply-queued" aria-live="polite">
      <LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_queued()}</Alert.Title>
      <Alert.Description>
        <p data-testid="apply-all-progress">
          {m.migrations_apply_all_progress({ done: applied, count: total })}
        </p>
        <p>{m.migrations_apply_queued_hint()}</p>
      </Alert.Description>
    </Alert.Root>
  {:else if step.kind === "applied" || step.kind === "registered"}
    <Alert.Root data-testid="apply-done" aria-live="polite">
      <CircleCheckIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_all_done()}</Alert.Title>
    </Alert.Root>
    <Button variant="outline" onclick={onclose}>{m.migrations_close()}</Button>
  {:else if step.kind === "failed"}
    <Alert.Root variant="destructive" data-testid="apply-failed">
      <CircleXIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_failed()}</Alert.Title>
      <Alert.Description>
        {#if stoppedAt}<p>{m.migrations_apply_all_stopped({ version: stoppedAt })}</p>{/if}
        <p>{step.message}</p>
      </Alert.Description>
    </Alert.Root>
    <Button variant="outline" onclick={onclose}>{m.migrations_close()}</Button>
  {:else if step.kind === "stale_key"}
    <Alert.Root data-testid="apply-stale">
      <TriangleAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_stale_key()}</Alert.Title>
      <Alert.Description>{step.message}</Alert.Description>
    </Alert.Root>
    <Button disabled={flow.busy} onclick={() => void flow.restart()}
      >{m.migrations_confirm_again()}</Button
    >
  {:else if step.kind === "refused"}
    {@const answer = step.answer}
    <Alert.Root variant="destructive" data-testid="apply-refused">
      <ShieldAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_refused()}</Alert.Title>
      <Alert.Description>
        {#if answer.kind === "role"}
          <p>{answer.detail ? roleRefusalMessage(answer.detail) : answer.message}</p>
        {:else if answer.kind === "access"}
          <p>{answer.message}</p>
          {#if answer.hint}<p>{answer.hint}</p>{/if}
        {:else if answer.kind === "refused"}
          <p>{answer.message || answer.code}</p>
        {:else}
          <p>{answer.message}</p>
        {/if}
      </Alert.Description>
    </Alert.Root>
  {/if}
</div>

<ConfirmTokenDialog
  bind:this={dialog}
  title={m.migrations_apply_all_confirm_title()}
  {target}
  consequence={m.migrations_confirm_consequence()}
  confirmLabel={m.migrations_apply_all()}
  {sql}
  inputKey={connectionId}
  onConfirm={confirmSet}
  onExpire={() => void flow.tryAgain()}
  onDismiss={() => flow.dismiss()}
/>
