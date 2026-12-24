<script lang="ts">
  import {
    browserClient,
    migrationRefusal,
    rollbackTo,
    simulateRollbackTo,
    workspace,
    type MigrationResponse,
    type RollbackSimulationResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { reasonValid, rollbackBlockerLabel } from "#lib/domain/migrations/revert.ts";
  import { ApplyFlow } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import RevertFlowSteps from "./RevertFlowSteps.svelte";
  import SimulationView from "./SimulationView.svelte";

  // Roll back to a target (Phase 6 task 73, D29): simulate first, then confirm with a reason.
  // The simulation shows what the rollback drops before anything runs; the answer's list patches
  // each row it rolled back. A policy that keeps history forward-only answers
  // `ROLLBACK_TO_NOT_ALLOWED`, and a chain with a migration that has no down SQL answers
  // `IRREVERSIBLE_CHAIN_MIGRATION`: both show the server's message, never the code alone.
  // A chain with a row no rollback can undo answers 409 REWIND_PLAN_BLOCKED with the rows
  // listed in `detail.blockers`, newest first (2026-12-13): each is shown with its reason.

  let {
    workspaceId,
    connectionId,
    target,
    isAdmin,
    onApplied,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The applied row to roll back to. */
    target: MigrationResponse;
    /** Whether the reader may send the rollback (C12). */
    isAdmin: boolean;
    /** After the rollback, so the timeline patches every row the answer lists. */
    onApplied: (rows: MigrationResponse[]) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  let simulation = $state<RollbackSimulationResponse | null>(null);
  let simulating = $state(false);
  let problem = $state<string | null>(null);
  let blockers = $state<NonNullable<ReturnType<typeof migrationRefusal>>["blockers"]>(null);
  let reason = $state("");

  const flow = new ApplyFlow({
    send: (gates, signal) =>
      rollbackTo(browserClient(scope), connectionId, target.id, { reason, ...gates }, signal),
    onSettled: (step) => {
      if (step.kind === "applied") onApplied(step.rows);
    },
  });
  $effect(() => () => flow.cancel());
  const step = $derived(flow.step);
  const done = $derived(m.revert_rollback_to_done({ version: target.version }));

  async function simulate(): Promise<void> {
    simulating = true;
    problem = null;
    blockers = null;
    try {
      // The target is read live when the call goes out, never from a stale preview (C35's
      // sibling rule: the confirm sends the live value, not the previewed one).
      simulation = await simulateRollbackTo(browserClient(scope), connectionId, target.id);
    } catch (error) {
      const refusal = migrationRefusal(error);
      problem = refusal ? refusal.message || refusal.code : m.error_network();
      blockers = refusal?.blockers ?? null;
      simulation = null;
    } finally {
      simulating = false;
    }
  }
</script>

<section
  id="revert-rollback-to"
  tabindex="-1"
  aria-labelledby="revert-rollback-to-heading"
  class="grid gap-3"
  data-testid="revert-rollback-to"
>
  <h3 id="revert-rollback-to-heading" class="text-base font-semibold">
    {m.revert_rollback_to_title()}
  </h3>
  <p class="text-sm text-text-secondary">{m.revert_rollback_to_lead()}</p>

  {#if step.kind === "ready" || step.kind === "sending"}
    {#if !simulation}
      <div>
        <Button
          disabled={simulating}
          onclick={() => void simulate()}
          data-testid="revert-rollback-to-simulate"
        >
          {simulating ? m.revert_simulating() : m.revert_simulate()}
        </Button>
      </div>
    {:else}
      <SimulationView {simulation} />
      <div class="grid gap-1.5">
        <Label for="revert-rollback-to-reason">{m.revert_reason_label()}</Label>
        <Textarea
          id="revert-rollback-to-reason"
          bind:value={reason}
          data-testid="revert-rollback-to-reason"
        />
        <p class="text-xs text-text-secondary">{m.revert_reason_hint()}</p>
      </div>
      {#if isAdmin}
        <div>
          <Button
            disabled={!reasonValid(reason) || flow.busy}
            onclick={() => void flow.start()}
            data-testid="revert-rollback-to-run"
          >
            {m.revert_rollback_to_run()}
          </Button>
        </div>
      {/if}
    {/if}
    {#if problem}
      <Alert.Root variant="destructive" data-testid="revert-rollback-to-error" role="alert">
        <Alert.Description>
          <p>{problem}</p>
          {#if blockers && blockers.length > 0}
            <p class="mt-2 font-medium">{m.revert_simulation_blockers()}:</p>
            <ul class="mt-1 list-disc pl-5" data-testid="revert-rollback-to-blockers">
              {#each blockers as blocker (blocker.migration_id)}
                <li>
                  <span class="font-mono">{blocker.version}</span> —
                  {rollbackBlockerLabel(blocker.code)}
                </li>
              {/each}
            </ul>
          {/if}
        </Alert.Description>
      </Alert.Root>
    {/if}
  {/if}

  <RevertFlowSteps
    {flow}
    {workspaceId}
    {connectionId}
    target={target.version}
    {done}
    freshnessMinutes={null}
    confirmTitle={m.revert_confirm_rollback_to_title({ version: target.version })}
    confirmConsequence={m.revert_confirm_rollback_to_consequence({
      version: target.version,
    })}
    confirmLabel={m.revert_rollback_to_run()}
  />
</section>
