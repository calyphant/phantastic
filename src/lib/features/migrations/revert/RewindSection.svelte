<script lang="ts">
  import {
    applyRewind,
    browserClient,
    migrationRefusal,
    planRewind,
    simulateRewind,
    workspace,
    type MigrationResponse,
    type RewindPlanResponse,
    type RollbackSimulationResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { reasonValid } from "#lib/domain/migrations/revert.ts";
  import { ApplyFlow } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import BackupStep from "#lib/features/migrations/apply/BackupStep.svelte";
  import { m } from "#paraglide/messages.js";
  import RevertFlowSteps from "./RevertFlowSteps.svelte";
  import RewindPlanView from "./RewindPlanView.svelte";
  import SimulationView from "./SimulationView.svelte";

  // Rewind to a target (Phase 6 task 74, D29): plan, then simulate, then apply the forward-only
  // compensating migration. When the plan requires a snapshot, no apply goes out without a
  // backup choice: the backup step comes first and its choice sends the apply. A destructive
  // rewind is refused with a confirmation token before any record is written (D11); the new
  // rewind migration is added and the timeline reloads after it applies.

  let {
    workspaceId,
    connectionId,
    target,
    isAdmin,
    backupFreshnessMinutes,
    onApplied,
    onReload,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The applied row to rewind to. */
    target: MigrationResponse;
    /** Whether the reader may send the rewind (C12). */
    isAdmin: boolean;
    /** The policy's rewind backup freshness, for the backup picker. */
    backupFreshnessMinutes: number | null;
    /** After the rewind applies, so the timeline patches the new migration in. */
    onApplied: (rows: MigrationResponse[]) => void;
    /** After the rewind applies, so the timeline reloads with the new row. */
    onReload: () => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  let plan = $state<RewindPlanResponse | null>(null);
  let planning = $state(false);
  let planProblem = $state<string | null>(null);
  let planProblemCode = $state<string | null>(null);
  let simulation = $state<RollbackSimulationResponse | null>(null);
  let simulating = $state(false);
  let simProblem = $state<string | null>(null);
  let reason = $state("");

  const flow = new ApplyFlow({
    send: (gates, signal) =>
      applyRewind(browserClient(scope), connectionId, target.id, { reason, ...gates }, signal),
    onSettled: (step) => {
      if (step.kind === "applied") {
        onApplied(step.rows);
        onReload();
      }
    },
  });
  $effect(() => () => flow.cancel());
  const step = $derived(flow.step);
  const done = $derived(m.revert_rewind_done({ version: target.version }));

  function refusalOf(error: unknown): { message: string; code: string | null } {
    const refusal = migrationRefusal(error);
    return refusal
      ? { message: refusal.message || refusal.code, code: refusal.code }
      : { message: m.error_network(), code: null };
  }

  async function planIt(): Promise<void> {
    planning = true;
    planProblem = null;
    planProblemCode = null;
    try {
      plan = await planRewind(browserClient(scope), connectionId, target.id);
    } catch (error) {
      const refusal = refusalOf(error);
      planProblem = refusal.message;
      planProblemCode = refusal.code;
      plan = null;
    } finally {
      planning = false;
    }
  }

  async function simulate(): Promise<void> {
    simulating = true;
    simProblem = null;
    try {
      simulation = await simulateRewind(browserClient(scope), connectionId, target.id);
    } catch (error) {
      simProblem = refusalOf(error).message;
      simulation = null;
    } finally {
      simulating = false;
    }
  }

  /** A refused rewind cannot run at all: offer rollback-to to the same target instead. */
  function useRollbackTo(): void {
    const section = document.getElementById("revert-rollback-to");
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
    section?.focus({ preventScroll: true });
  }
</script>

<section aria-labelledby="revert-rewind-heading" class="grid gap-3" data-testid="revert-rewind">
  <h3 id="revert-rewind-heading" class="text-base font-semibold">{m.revert_rewind_title()}</h3>
  <p class="text-sm text-text-secondary">{m.revert_rewind_lead()}</p>

  {#if step.kind === "ready" || step.kind === "sending"}
    {#if !plan}
      <div>
        <Button disabled={planning} onclick={() => void planIt()} data-testid="revert-rewind-plan">
          {planning ? m.revert_planning() : m.revert_plan()}
        </Button>
      </div>
      {#if planProblem}
        <Alert.Root variant="destructive" data-testid="revert-rewind-plan-error" role="alert">
          <Alert.Description>
            <p>{planProblem}</p>
            {#if planProblemCode === "REWIND_PLAN_BLOCKED"}
              <!-- The chain cannot be rewound at all (2026-12-13): rollback-to to the same
                   target is the way, one step at a time. -->
              <p class="mt-2">
                <Button
                  variant="outline"
                  onclick={useRollbackTo}
                  data-testid="revert-rewind-use-rollback-to"
                >
                  {m.revert_rewind_use_rollback_to({ version: target.version })}
                </Button>
              </p>
            {/if}
          </Alert.Description>
        </Alert.Root>
      {/if}
    {:else}
      <RewindPlanView {plan} />
      {#if !simulation}
        <div>
          <Button
            disabled={simulating}
            onclick={() => void simulate()}
            data-testid="revert-rewind-simulate"
          >
            {simulating ? m.revert_simulating() : m.revert_simulate()}
          </Button>
        </div>
        {#if simProblem}
          <Alert.Root variant="destructive" data-testid="revert-rewind-sim-error" role="alert">
            <Alert.Description>{simProblem}</Alert.Description>
          </Alert.Root>
        {/if}
      {:else}
        <SimulationView {simulation} />
        <div class="grid gap-1.5">
          <Label for="revert-rewind-reason">{m.revert_reason_label()}</Label>
          <Textarea
            id="revert-rewind-reason"
            bind:value={reason}
            data-testid="revert-rewind-reason"
          />
          <p class="text-xs text-text-secondary">{m.revert_reason_hint()}</p>
        </div>
        {#if isAdmin}
          {#if plan.requires_snapshot}
            <!-- The backup choice sends the apply: nothing goes out without one (D29). The
                 choices stay disabled until the reason is long enough to send. -->
            <BackupStep
              {workspaceId}
              {connectionId}
              message={m.revert_snapshot_required()}
              tooOld={false}
              freshnessMinutes={backupFreshnessMinutes}
              busy={flow.busy || !reasonValid(reason)}
              onchoose={(choice) => void flow.useBackup(choice)}
            />
          {:else}
            <div>
              <Button
                disabled={!reasonValid(reason) || flow.busy}
                onclick={() => void flow.start()}
                data-testid="revert-rewind-run"
              >
                {m.revert_rewind_apply()}
              </Button>
            </div>
          {/if}
        {/if}
      {/if}
    {/if}
  {/if}

  <RevertFlowSteps
    {flow}
    {workspaceId}
    {connectionId}
    target={target.version}
    {done}
    freshnessMinutes={backupFreshnessMinutes}
    sql={plan?.combined_sql ?? null}
    confirmTitle={m.revert_confirm_rewind_title()}
    confirmConsequence={m.revert_confirm_rewind_consequence()}
    confirmLabel={m.revert_rewind_apply()}
  />
</section>
