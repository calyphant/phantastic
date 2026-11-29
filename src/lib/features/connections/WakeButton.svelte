<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PowerIcon from "@lucide/svelte/icons/power";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { browserClient, isApiError, pingConnection, workspace } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { connectionsKeys } from "./keys.ts";
  import { connectionErrorText, reportConnectionError } from "./messages.ts";

  // Wake up (D14): one ping, one flight. `success: false` is the database's answer, not an error,
  // so both outcomes show the server's `message` and refetch the connection, whose status the
  // ping has just changed. A 429 holds the button for `Retry-After`, or 30 seconds.

  let {
    workspaceId,
    connectionId,
    size = "sm",
    onresult,
    onanswer,
  }: {
    workspaceId: string;
    connectionId: string;
    size?: "sm" | "default";
    /**
     * Where the answer goes when the caller shows it: a woken connection stops being sleeping and
     * the caller removes this button, so the line must outlive it.
     */
    onresult?: (text: string) => void;
    /** Whether the ping woke the database, so a page that could not read can read again. */
    onanswer?: (woke: boolean) => void;
  } = $props();

  const queryClient = useQueryClient();
  const wait = createWait();
  let result = $state<{ ok: boolean; text: string } | null>(null);

  const ping = createIntentMutation(
    () => pingConnection(browserClient(workspace(workspaceId)), connectionId),
    { idempotent: false }
  );

  $effect(() => () => wait.dispose());

  async function wake() {
    if (ping.pending || wait.waiting) return;
    result = null;
    try {
      const answer = await ping.submit();
      result = { ok: answer.success, text: answer.message };
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      reportConnectionError(error, "ping");
      result = { ok: false, text: connectionErrorText(error, "ping") };
    }
    onresult?.(result.text);
    onanswer?.(result.ok);
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: connectionsKeys.detail(workspaceId, connectionId),
      }),
      queryClient.invalidateQueries({ queryKey: connectionsKeys.list(workspaceId) }),
    ]);
  }
</script>

<div class="flex flex-col items-start gap-1">
  <Button
    variant="outline"
    {size}
    onclick={wake}
    disabled={ping.pending || wait.waiting}
    aria-busy={ping.pending}
    data-testid="wake-up"
  >
    {#if ping.pending}
      <LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
      {m.conn_waking()}
    {:else}
      <PowerIcon aria-hidden="true" />
      {m.conn_wake()}
    {/if}
  </Button>
  {#if !onresult || wait.waiting}
    <p role="status" class="text-xs text-text-secondary" data-testid="wake-result">
      {#if result && !onresult}{result.text}{/if}
      {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
    </p>
  {/if}
</div>
