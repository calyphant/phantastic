<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { untrack } from "svelte";
  import { getLocale } from "#paraglide/runtime.js";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import { roleRefusalMessage } from "#lib/features/errors/role.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { ApplyFlow } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
  import BackupStep from "#lib/features/migrations/apply/BackupStep.svelte";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  // What a revert flow lands on (Phase 6 tasks 72 to 74, D10, D11, D12, D15): the confirm dialog
  // the server's token opens, the backup step its gate asks for, and the blocked, refused and
  // stale answers in the server's words. The section owns the send button; this only renders
  // the step the flow is on, so the three revert flows never drift apart.

  let {
    flow,
    workspaceId,
    connectionId,
    target,
    done,
    freshnessMinutes,
    sql,
    confirmTitle,
    confirmConsequence,
    confirmLabel,
  }: {
    flow: ApplyFlow;
    workspaceId: string;
    connectionId: string;
    /** The version the confirmation names, such as the target's version. */
    target: string;
    /** The done line, such as which version was rolled back. */
    done: string;
    freshnessMinutes: number | null;
    /** The SQL the confirmation previews, when the flow has one. */
    sql?: string | readonly string[] | null;
    /** The confirm dialog's title, in the flow's own words (F8). */
    confirmTitle: string;
    /** What the confirm dialog says will happen (F8). */
    confirmConsequence: string;
    /** The confirm dialog's button, in the flow's own words (F8). */
    confirmLabel: string;
  } = $props();

  const step = $derived(flow.step);

  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  $effect(() => {
    if (step.kind === "confirm") {
      const challenge = step.challenge;
      untrack(() => dialog?.ask(challenge));
    }
  });
</script>

{#if step.kind === "confirm"}
  <p class="text-sm text-text-secondary">{m.migrations_apply_confirming()}</p>
{:else if step.kind === "confirm_unavailable"}
  <Alert.Root data-testid="revert-confirm-unavailable">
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
    {freshnessMinutes}
    busy={flow.busy}
    onchoose={(choice) => void flow.useBackup(choice)}
  />
{:else if step.kind === "blocked"}
  {@const answer = step.answer}
  <Alert.Root variant="destructive" data-testid="revert-blocked" data-code={answer.code}>
    <ShieldAlertIcon aria-hidden="true" />
    <Alert.Title>{m.revert_blocked()}</Alert.Title>
    <Alert.Description>
      <p>{answer.message}</p>
      {#if answer.nextWindowStartsAt}
        {@const when = formatAbsolute(answer.nextWindowStartsAt, undefined, getLocale())}
        {#if when}<p>{m.migrations_window_next({ when })}</p>{/if}
      {/if}
      {#if answer.lease?.migration_version}
        <p>{m.migrations_lease_holder({ version: answer.lease.migration_version })}</p>
      {/if}
      {#each answer.warnings as warning, i (i)}<p>{warning}</p>{/each}
      {#if answer.nextActions.length > 0}
        <ul class="mt-1 list-disc pl-5" data-testid="revert-next-actions">
          {#each answer.nextActions as action (action.code)}
            <li data-effect={action.effect}>{action.label}</li>
          {/each}
        </ul>
      {/if}
      {#if answer.code === "ROLLBACK_BLOCKED_BY_BASELINE"}
        <!-- A later baseline freezes the history (2026-12-13): the way past it is a rollback
             to a target after the baseline, on the revert page. -->
        <p class="mt-2">
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
          <a
            class="underline"
            href={pathOf("/w/[workspaceId]/c/[connectionId]/migrations/revert", {
              workspaceId,
              connectionId,
            })}>{m.revert_go_to_revert_page()}</a
          >
        </p>
      {/if}
    </Alert.Description>
  </Alert.Root>
  <Button variant="outline" disabled={flow.busy} onclick={() => void flow.tryAgain()}
    >{m.migrations_try_again()}</Button
  >
{:else if step.kind === "queued"}
  <Alert.Root data-testid="revert-queued" aria-live="polite">
    <LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />
    <Alert.Title>{m.revert_queued()}</Alert.Title>
    <Alert.Description>{m.revert_queued_hint()}</Alert.Description>
  </Alert.Root>
{:else if step.kind === "applied" || step.kind === "registered"}
  <Alert.Root data-testid="revert-done" aria-live="polite">
    <CircleCheckIcon aria-hidden="true" />
    <Alert.Title>{done}</Alert.Title>
  </Alert.Root>
{:else if step.kind === "failed"}
  <Alert.Root variant="destructive" data-testid="revert-failed">
    <CircleXIcon aria-hidden="true" />
    <Alert.Title>{m.revert_failed()}</Alert.Title>
    <Alert.Description>{step.message}</Alert.Description>
  </Alert.Root>
{:else if step.kind === "stale_key"}
  <Alert.Root data-testid="revert-stale">
    <TriangleAlertIcon aria-hidden="true" />
    <Alert.Title>{m.migrations_stale_key()}</Alert.Title>
    <Alert.Description>{step.message}</Alert.Description>
  </Alert.Root>
  <Button disabled={flow.busy} onclick={() => void flow.restart()}
    >{m.migrations_confirm_again()}</Button
  >
{:else if step.kind === "refused"}
  {@const answer = step.answer}
  <Alert.Root variant="destructive" data-testid="revert-refused">
    <ShieldAlertIcon aria-hidden="true" />
    <Alert.Title>{m.revert_refused()}</Alert.Title>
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

<ConfirmTokenDialog
  bind:this={dialog}
  title={confirmTitle}
  {target}
  consequence={confirmConsequence}
  {confirmLabel}
  sql={sql ?? undefined}
  inputKey={target}
  onConfirm={(token, signal) => flow.confirm(token, signal)}
  onExpire={() => void flow.tryAgain()}
  onDismiss={() => flow.dismiss()}
/>
