<script lang="ts">
  import HourglassIcon from "@lucide/svelte/icons/hourglass";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    browserClient,
    getConnection,
    isApiError,
    retryBaseline,
    workspace,
    type ConnectionResponse,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createPoll, type Poll } from "#lib/features/realtime/poll.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { connectionsKeys } from "../keys.ts";
  import { baselineErrorLabel } from "../labels.ts";
  import { connectionErrorText, reportConnectionError } from "../messages.ts";

  // The baseline (tasks 26 and 27, D9, D11). While it is in flight the socket's
  // `connection_lifecycle_changed` refetches the connection; this poll is only the fallback, every
  // 30 seconds for 2 minutes, paused while the tab is hidden. A failed attempt has nothing in
  // flight, so it shows the error and Retry instead. A ready connection shows nothing here.

  let { connection, canRetry }: { connection: ConnectionResponse; canRetry: boolean } = $props();

  const POLL_MS = 30_000;
  const DEADLINE_MS = 120_000;

  const queryClient = useQueryClient();
  const wait = createWait();
  let problem = $state<string | null>(null);

  const failed = $derived(connection.baseline_state.last_attempt_status === "failed");
  const inFlight = $derived(connection.lifecycle_state === "baseline_required" && !failed);

  const retry = createIntentMutation(
    () => retryBaseline(browserClient(workspace(connection.workspace_id)), connection.id),
    { idempotent: false }
  );

  // One poll per connection, started only while a baseline is in flight, stopped the moment the
  // query reads ready or failed, and on destroy (the effect's teardown). The effect reads only
  // these primitives: every read the poll stores is a new `connection` object, and an effect keyed
  // on the object would restart the poll, and its 2-minute deadline, on each one (C16).
  const workspaceId = $derived(connection.workspace_id);
  const connectionId = $derived(connection.id);
  let poll = $state<Poll<ConnectionResponse> | null>(null);
  $effect(() => {
    if (!inFlight) return;
    const ws = workspaceId;
    const id = connectionId;
    const next = createPoll((signal) => getConnection(browserClient(workspace(ws)), id, signal), {
      intervalMs: POLL_MS,
      deadlineMs: DEADLINE_MS,
      isDone: (value) =>
        value.lifecycle_state === "ready" || value.baseline_state.last_attempt_status === "failed",
    });
    poll = next;
    const stop = next.start();
    return () => {
      stop();
      poll = null;
    };
  });
  // Each read the poll makes becomes the query's data, so the layout and banners follow it (D17).
  $effect(() => {
    const value = poll?.value;
    if (value)
      queryClient.setQueryData(connectionsKeys.detail(value.workspace_id, value.id), value);
  });
  const gaveUp = $derived(poll?.state === "gave-up");

  $effect(() => () => wait.dispose());

  async function runRetry() {
    if (retry.pending || wait.waiting) return;
    problem = null;
    try {
      const answer = await retry.submit();
      // `200` either way: the outcome is in `baseline_state`.
      queryClient.setQueryData(connectionsKeys.detail(answer.workspace_id, answer.id), answer);
      void queryClient.invalidateQueries({
        queryKey: connectionsKeys.list(connection.workspace_id),
      });
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      reportConnectionError(error, "retry-baseline");
      problem = connectionErrorText(error, "retry-baseline");
    }
  }
</script>

{#if connection.lifecycle_state === "baseline_required"}
  <section
    class={cn(
      "flex flex-col gap-2 rounded-xl border p-4 text-sm",
      failed ? TONE_CLASS.danger : TONE_CLASS.progress
    )}
    aria-labelledby="baseline-title"
    data-testid="baseline-panel"
    data-state={failed ? "failed" : "in-flight"}
  >
    <h2 id="baseline-title" class="flex items-center gap-2 font-medium">
      {#if failed}
        <TriangleAlertIcon class="size-4" aria-hidden="true" />{m.conn_baseline_failed()}
      {:else}
        <LoaderCircleIcon
          class="size-4 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {m.conn_baseline_running()}
      {/if}
    </h2>
    {#if failed}
      {@const label = baselineErrorLabel(connection.baseline_state.last_error_code)}
      {#if label}<p data-testid="baseline-error-code">{label}</p>{/if}
      {#if connection.baseline_state.last_error}
        <p class="font-mono text-xs break-words" data-testid="baseline-error">
          {connection.baseline_state.last_error}
        </p>
      {/if}
      {#if connection.baseline_state.retry_available && canRetry}
        <div>
          <Button
            size="sm"
            onclick={runRetry}
            disabled={retry.pending || wait.waiting}
            aria-busy={retry.pending}
            data-testid="baseline-retry"
          >
            {retry.pending ? m.conn_baseline_retrying() : m.conn_baseline_retry()}
          </Button>
        </div>
      {:else if connection.baseline_state.retry_available}
        <p class="text-text-secondary">{m.conn_baseline_ask_admin()}</p>
      {/if}
    {:else}
      <p>{m.conn_baseline_running_lead()}</p>
      {#if gaveUp}
        <p class="flex items-center gap-2" role="status" data-testid="baseline-notify">
          <HourglassIcon class="size-4" aria-hidden="true" />{m.conn_baseline_notify()}
        </p>
      {/if}
    {/if}
    {#if problem}
      <p role="alert" class="text-destructive">
        {problem}
        {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
      </p>
    {/if}
  </section>
{/if}
