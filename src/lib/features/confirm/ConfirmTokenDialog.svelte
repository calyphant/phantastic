<script lang="ts">
  import TimerOffIcon from "@lucide/svelte/icons/timer-off";
  import { untrack } from "svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Countdown from "#lib/components/countdown/Countdown.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import RiskView from "#lib/features/risk/RiskView.svelte";
  import { m } from "#paraglide/messages.js";
  import { ConfirmTokenHold, type Challenge } from "./confirm-token.svelte.ts";

  // Asks the person to confirm what the server asked about, then sends its token back once.
  // The caller hands over a challenge with `ask` and gets the token only inside `onConfirm`, to
  // resend the same body with `confirmed: true`. The token is dropped when the input changes,
  // when the dialog closes and when its time runs out; past that, the caller previews again.

  let {
    title,
    target,
    consequence,
    confirmLabel,
    sql,
    expected,
    inputKey,
    onConfirm,
    onExpire,
    onDismiss,
  }: {
    title: string;
    target: string;
    consequence: string;
    confirmLabel: string;
    /** The statements the server will run, as it returned them. A flow with no single SQL to
     * preview, such as rollback-to, leaves it out and the view says so. */
    sql?: string | readonly string[];
    /**
     * Ask the person to type this before confirming. Pass it for destructive and
     * security-decreasing changes.
     */
    expected?: string;
    /** A value that changes whenever the request body would; a change drops the token. */
    inputKey: string;
    /** Resend the same body with `confirmed: true` and this token. */
    onConfirm: (token: string, signal: AbortSignal) => Promise<void>;
    /** The token ran out while the dialog was open. */
    onExpire?: () => void;
    /** The dialog closed without a confirmation going through. */
    onDismiss?: () => void;
  } = $props();

  const hold = new ConfirmTokenHold();
  let open = $state(false);
  // Changes with each challenge, so a fresh token restarts the countdown.
  let asked = $state(0);
  // The question whose token was sent and refused for a reason other than a fresh challenge.
  let failedFor = $state<number | null>(null);
  // Set when CONFIRMATION_INVALID issued a fresh token so the dialog explains why it reopened.
  let reopenedNotice = $state(false);

  /** Show this challenge. A new one replaces any token held before. */
  export function ask(challenge: Challenge, options: { reopened?: boolean } = {}): void {
    hold.hold(challenge);
    reopenedNotice = Boolean(options.reopened);
    asked += 1;
    open = true;
  }

  // Set when a confirmation went through, so its closing is not reported as a dismissal.
  let succeeded = false;
  let wasOpen = false;
  $effect(() => {
    const now = open;
    untrack(() => {
      if (!now) {
        hold.clear();
        failedFor = null;
        reopenedNotice = false;
        if (wasOpen && !succeeded) onDismiss?.();
      }
      if (now && !wasOpen) succeeded = false;
      wasOpen = now;
    });
  });

  let lastKey: string | undefined;
  $effect(() => {
    const key = inputKey;
    if (lastKey !== undefined && key !== lastKey) {
      // The body changed under the question: the token answers a request that will not be sent.
      untrack(() => {
        hold.clear();
        reopenedNotice = false;
        open = false;
      });
    }
    lastKey = key;
  });

  async function confirm(signal: AbortSignal) {
    const token = hold.take();
    if (token === null) {
      // Out of time by the clock, or already sent: the dialog stays open and says so.
      if (!hold.expired) hold.expire();
      throw new Error("confirmation token unavailable");
    }
    const question = asked;
    try {
      await onConfirm(token, signal);
      succeeded = true;
    } catch (error) {
      // A fresh challenge from the caller (`ask`) replaces this question; anything else leaves a
      // spent token, so the dialog says to start again instead of offering a dead button.
      if (asked === question && !signal.aborted) failedFor = question;
      throw error;
    }
  }

  function expire() {
    hold.expire();
    onExpire?.();
  }

  const view = $derived(hold.view);
  const statementList = $derived(
    view?.statementIndexes?.length ? view.statementIndexes.map((i) => i + 1).join(", ") : null
  );
</script>

{#snippet details()}
  {#if view}
    <div class="grid gap-3">
      {#if reopenedNotice}
        <Alert.Root>
          <Alert.Title>{m.confirm_token_reopened()}</Alert.Title>
          <Alert.Description>{m.confirm_token_reopened_hint()}</Alert.Description>
        </Alert.Root>
      {/if}
      {#if view.message}
        <p class="text-sm">{view.message}</p>
      {/if}
      {#if view.governedBy || view.statementClass || statementList}
        <div class="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {#if view.governedBy === "migration"}
            <span>{m.confirm_governed_migration()}</span>
          {:else if view.governedBy === "query"}
            <span>{m.confirm_governed_query()}</span>
          {/if}
          {#if view.statementClass}
            <span>{m.confirm_statement_class({ kind: view.statementClass })}</span>
          {/if}
          {#if statementList}
            <span>{m.confirm_statement_indexes({ indexes: statementList })}</span>
          {/if}
        </div>
      {/if}
      <RiskView level={view.riskLevel} reasons={view.riskReasons} sql={sql ?? ""} />
      {#if failedFor === asked}
        <Alert.Root>
          <Alert.Title>{m.confirm_token_spent()}</Alert.Title>
          <Alert.Description>{m.confirm_token_spent_hint()}</Alert.Description>
        </Alert.Root>
      {:else if hold.expired}
        <Alert.Root>
          <TimerOffIcon aria-hidden="true" />
          <Alert.Title>{m.confirm_token_expired()}</Alert.Title>
          <Alert.Description>{m.confirm_token_expired_hint()}</Alert.Description>
        </Alert.Root>
      {:else}
        <p class="text-sm text-muted-foreground">
          {m.confirm_token_expires_in()}
          {#key asked}
            <Countdown
              source={{ expiresInSeconds: view.expiresInSeconds }}
              receivedAt={view.receivedAt}
              onExpire={expire}
            />
          {/key}
        </p>
      {/if}
    </div>
  {/if}
{/snippet}

{#if expected !== undefined}
  <TypedConfirmDialog
    bind:open
    {title}
    {target}
    {consequence}
    {confirmLabel}
    {expected}
    confirmDisabled={!hold.ready}
    onConfirm={confirm}
  >
    {@render details()}
  </TypedConfirmDialog>
{:else}
  <ConfirmDialog
    bind:open
    {title}
    {target}
    {consequence}
    {confirmLabel}
    confirmDisabled={!hold.ready}
    onConfirm={confirm}
  >
    {@render details()}
  </ConfirmDialog>
{/if}
