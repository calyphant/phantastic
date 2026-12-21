<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { untrack } from "svelte";
  import {
    applyMigration,
    browserClient,
    workspace,
    type MigrationResponse,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { applyBlockers, type RowContext } from "#lib/domain/migrations/actions.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import { roleRefusalMessage } from "#lib/features/errors/role.ts";
  import { subscribe } from "#lib/features/realtime/dispatch.ts";
  import RiskView from "#lib/features/risk/RiskView.svelte";
  import { m } from "#paraglide/messages.js";
  import { ApplyFlow, type FlowStep } from "./apply-flow.svelte.ts";
  import BackupStep from "./BackupStep.svelte";
  import ForceApplyDialog from "./ForceApplyDialog.svelte";

  // A row's Apply or Retry in the slide-in panel (Phase 6 task 28). Before the click it shows the
  // SQL with its risk and every gate the row reports; after, the step the server's answer leads
  // to, with only the actions that step has. The flow behind it holds the key and the gates
  // (task 27); this component only renders steps and forwards the person's choices.

  let {
    workspaceId,
    connectionId,
    row,
    ctx,
    firstPendingId,
    onsettled,
    onclose,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The row as the timeline holds it now, so a frame's refetch shows here too. */
    row: MigrationResponse;
    ctx: RowContext;
    /** The first pending row of the active branch, for "apply earlier migrations first". */
    firstPendingId: string | null;
    onsettled: (step: FlowStep, row: MigrationResponse) => void;
    onclose: () => void;
  } = $props();

  // The intent belongs to the row the panel opened for; a new row opens a new panel.
  const migrationId = untrack(() => row.id);
  const flow = new ApplyFlow({
    send: (gates, signal) =>
      applyMigration(
        browserClient(workspace(workspaceId)),
        connectionId,
        migrationId,
        gates,
        signal
      ),
    onSettled: (step) => onsettled(step, row),
  });
  $effect(() => () => flow.cancel());

  const retry = untrack(() => row.execution_status === "failed");
  const gates = $derived(applyBlockers(row, ctx).filter((gate) => gate.code !== "access"));
  const blocking = $derived(applyBlockers(row, ctx).some((gate) => gate.blocking));
  const step = $derived(flow.step);
  const target = $derived(row.label ? `${row.version} ${row.label}` : row.version);
  const canForce = $derived(
    row.force_apply_allowed === true && row.force_apply_requirements?.role_allowed === true
  );

  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  $effect(() => {
    if (step.kind === "confirm") {
      const challenge = step.challenge;
      untrack(() => dialog?.ask(challenge));
    }
  });

  // A queued apply finishes by frame (D13). The timeline refetches the row on the same frame.
  $effect(() => {
    const where = { workspaceId, connectionId };
    const offApplied = subscribe("migration_applied", where, (event) => {
      if (event.migration_id === migrationId) flow.finish({ applied: true });
    });
    const offFailed = subscribe("migration_failed", where, (event) => {
      if (event.migration_id === migrationId) {
        flow.finish({ applied: false, message: event.error_code });
      }
    });
    return () => {
      offApplied();
      offFailed();
    };
  });

  let forcing = $state(false);
</script>

<div class="grid gap-4" data-testid="apply-panel">
  <div class="flex flex-wrap items-center gap-2">
    <StatusBadge kind="migration" value={row.status} />
    <span class="font-medium">{row.label ?? row.version}</span>
    <span class="font-mono text-xs text-text-secondary">{row.version}</span>
  </div>

  <RiskView level={row.risk_level} reasons={row.risk_reasons} sql={row.up_sql} />

  {#if gates.length > 0 && (step.kind === "ready" || step.kind === "sending")}
    <section aria-labelledby="apply-gates" data-testid="apply-gates">
      <h3 id="apply-gates" class="mb-1 text-sm font-medium">{m.migrations_waits_for()}</h3>
      <ul class="grid gap-1 text-sm">
        {#each gates as gate (gate.code)}
          <li class="flex items-start gap-2" data-gate={gate.code}>
            <span
              class={[
                "mt-1.5 size-2 shrink-0 rounded-full",
                gate.blocking ? "bg-error" : "bg-warning",
              ]}
              aria-hidden="true"
            ></span>
            <span>{gate.label}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if step.kind === "ready" || step.kind === "sending"}
    <Button
      disabled={blocking || flow.busy}
      onclick={() => void flow.start()}
      data-testid="apply-send"
    >
      {#if flow.busy}<LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />{/if}
      {retry ? m.migrations_retry() : m.migrations_apply()}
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
      freshnessMinutes={row.backup_requirement?.backup_freshness_minutes ?? null}
      busy={flow.busy}
      onchoose={(choice) => void flow.useBackup(choice)}
    />
  {:else if step.kind === "blocked"}
    {@const answer = step.answer}
    <Alert.Root variant="destructive" data-testid="apply-blocked" data-code={answer.code}>
      <ShieldAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_blocked()}</Alert.Title>
      <Alert.Description>
        <p>{answer.message}</p>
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
    <div class="flex flex-wrap gap-2">
      <Button variant="outline" disabled={flow.busy} onclick={() => void flow.tryAgain()}
        >{m.migrations_try_again()}</Button
      >
      {#if canForce && !flow.forcing}
        <Button variant="destructive" onclick={() => (forcing = true)} data-testid="force-open"
          >{m.migrations_force_open()}</Button
        >
      {/if}
    </div>
  {:else if step.kind === "queued"}
    <Alert.Root data-testid="apply-queued" aria-live="polite">
      <LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_queued()}</Alert.Title>
      <Alert.Description>{m.migrations_apply_queued_hint()}</Alert.Description>
    </Alert.Root>
  {:else if step.kind === "applied" || step.kind === "registered"}
    <Alert.Root data-testid="apply-done" aria-live="polite">
      <CircleCheckIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_done({ version: row.version })}</Alert.Title>
    </Alert.Root>
    <Button variant="outline" onclick={onclose}>{m.migrations_close()}</Button>
  {:else if step.kind === "failed"}
    <Alert.Root variant="destructive" data-testid="apply-failed">
      <CircleXIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_apply_failed()}</Alert.Title>
      <Alert.Description>{row.error ?? step.message}</Alert.Description>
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
</div>

<ConfirmTokenDialog
  bind:this={dialog}
  title={m.migrations_confirm_title()}
  {target}
  consequence={m.migrations_confirm_consequence()}
  confirmLabel={retry ? m.migrations_retry() : m.migrations_apply()}
  sql={row.up_sql}
  inputKey={migrationId}
  onConfirm={(token, signal) => flow.confirm(token, signal)}
  onExpire={() => void flow.tryAgain()}
  onDismiss={() => flow.dismiss()}
/>

{#if canForce}
  <ForceApplyDialog bind:open={forcing} {target} onforce={(reason) => flow.force(reason)} />
{/if}
