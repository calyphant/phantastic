<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { browserClient, isApiError, refreshConnection, workspace } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { connectionsKeys } from "../keys.ts";
  import { connectionErrorText, reportConnectionError } from "../messages.ts";

  // Refresh (task 28): re-tests and stores fresh metadata. Always a `200`; an answer whose
  // `status` is `unreachable` says the database could not be reached, with the test's own message
  // from `connectivity_error` when the server stored one (connections.md, question 78).

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();

  const queryClient = useQueryClient();
  const wait = createWait();
  let note = $state<{ ok: boolean; text: string } | null>(null);
  $effect(() => () => wait.dispose());

  const refresh = createIntentMutation(
    () => refreshConnection(browserClient(workspace(workspaceId)), connectionId),
    { idempotent: false }
  );

  async function run() {
    if (refresh.pending || wait.waiting) return;
    note = null;
    try {
      const answer = await refresh.submit();
      queryClient.setQueryData(connectionsKeys.detail(workspaceId, connectionId), answer);
      void queryClient.invalidateQueries({ queryKey: connectionsKeys.list(workspaceId) });
      note =
        answer.status !== "unreachable"
          ? { ok: true, text: m.conn_refresh_done() }
          : answer.connectivity_error
            ? {
                ok: false,
                text: m.conn_refresh_unreachable_reason({ reason: answer.connectivity_error }),
              }
            : { ok: false, text: m.conn_refresh_unreachable() };
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      reportConnectionError(error, "refresh");
      note = { ok: false, text: connectionErrorText(error, "refresh") };
    }
  }
</script>

<div class="flex flex-col items-start gap-1">
  <Button
    variant="outline"
    size="sm"
    onclick={run}
    disabled={refresh.pending || wait.waiting}
    aria-busy={refresh.pending}
    data-testid="refresh"
  >
    {#if refresh.pending}
      <LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
    {:else}
      <RefreshCwIcon aria-hidden="true" />
    {/if}
    {m.conn_refresh()}
  </Button>
  <p
    role="status"
    class={note && !note.ok ? "text-xs text-destructive" : "text-xs text-text-secondary"}
    data-testid="refresh-result"
  >
    {#if note}{note.text}{/if}
    {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
  </p>
</div>
