<script lang="ts">
  import {
    browserClient,
    rollbackMigration,
    workspace,
    type MigrationResponse,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { reasonValid } from "#lib/domain/migrations/revert.ts";
  import { ApplyFlow, type FlowStep } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import RiskView from "#lib/features/risk/RiskView.svelte";
  import { m } from "#paraglide/messages.js";
  import RevertFlowSteps from "./RevertFlowSteps.svelte";

  // Roll back one applied row (Phase 6 task 72, D29): the reason first, then the apply flow's
  // confirm and backup steps, with the row's down SQL previewed. The server refuses a baseline
  // row (`BASELINE_ROLLBACK_FORBIDDEN`) and a row with a later migration still applied
  // (`ROLLBACK_ORDER_VIOLATION`, whose next action names the head to roll back first); both show
  // the server's words, never the code alone.

  let {
    workspaceId,
    connectionId,
    row,
    onsettled,
    onclose,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The applied row to roll back, with its down SQL. */
    row: MigrationResponse;
    /** After the rollback settles, so the caller patches the row the answer lists. */
    onsettled: (step: FlowStep, row: MigrationResponse) => void;
    /** Close the panel. */
    onclose: () => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  let reason = $state("");

  const flow = new ApplyFlow({
    send: (gates, signal) =>
      rollbackMigration(browserClient(scope), connectionId, row.id, { reason, ...gates }, signal),
    onSettled: (step) => onsettled(step, row),
  });
  $effect(() => () => flow.cancel());
  const step = $derived(flow.step);
  const done = $derived(m.revert_rollback_done({ version: row.version }));
</script>

<div class="grid gap-4" data-testid="rollback-panel">
  <p class="text-sm text-text-secondary">{m.revert_rollback_lead()}</p>
  {#if row.down_sql}
    <RiskView level={row.risk_level} reasons={row.risk_reasons} sql={row.down_sql} />
  {:else}
    <p class="text-sm text-text-secondary">{m.revert_rollback_no_down_sql()}</p>
  {/if}

  {#if step.kind === "ready" || step.kind === "sending"}
    <div class="grid gap-1.5">
      <Label for="rollback-reason">{m.revert_reason_label()}</Label>
      <Textarea id="rollback-reason" bind:value={reason} data-testid="rollback-reason" />
      <p class="text-xs text-text-secondary">{m.revert_reason_hint()}</p>
    </div>
    <div>
      <Button
        disabled={!reasonValid(reason) || flow.busy}
        onclick={() => void flow.start()}
        data-testid="rollback-run"
      >
        {m.revert_rollback_run()}
      </Button>
    </div>
  {/if}

  <RevertFlowSteps
    {flow}
    {workspaceId}
    {connectionId}
    target={row.version}
    {done}
    freshnessMinutes={null}
    sql={row.down_sql ?? null}
    confirmTitle={m.revert_confirm_rollback_title({ version: row.version })}
    confirmConsequence={m.revert_confirm_rollback_consequence()}
    confirmLabel={m.revert_rollback_run()}
  />

  <div>
    <Button variant="outline" disabled={flow.busy} onclick={onclose}>{m.migrations_close()}</Button>
  </div>
</div>
