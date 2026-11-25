<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import { goto } from "$app/navigation";
  import {
    browserClient,
    deleteConnection,
    isApiError,
    workspace,
    type ConnectionPage,
    type ConnectionResponse,
  } from "#lib/api/index.ts";
  import Section from "#lib/components/page/Section.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { workspaceKeys } from "#lib/features/workspace/keys.ts";
  import { NOTICES } from "#lib/notices.ts";
  import { m } from "#paraglide/messages.js";
  import { connectionsKeys } from "../keys.ts";
  import { connectionErrorText, reportConnectionError } from "../messages.ts";

  // Delete (task 36, D15): owner and admin, the exact name typed first. There is no socket event
  // for it, so this tab drops the connection from its caches itself; a `404` means another tab got
  // there first, which ends the same way.

  let { connection }: { connection: ConnectionResponse } = $props();

  const queryClient = useQueryClient();
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function confirm() {
    problem = null;
    const { workspace_id: workspaceId, id } = connection;
    try {
      await deleteConnection(browserClient(workspace(workspaceId)), id);
    } catch (error) {
      if (!(isApiError(error) && error.status === 404)) {
        reportConnectionError(error, "delete");
        problem = connectionErrorText(error, "delete");
        throw error;
      }
    }
    queryClient.setQueriesData<{ pages: ConnectionPage[] }>(
      { queryKey: connectionsKeys.list(workspaceId) },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.id !== id),
            total: Math.max(0, page.total - 1),
          })),
        }
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: workspaceKeys.board(workspaceId, "summary") }),
      queryClient.invalidateQueries({ queryKey: workspaceKeys.board(workspaceId, "connections") }),
    ]);
    toast.success(NOTICES.connection_deleted());
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    await goto(pathOf("/w/[workspaceId]/connections", { workspaceId }), { replace: true });
    // Only once nothing on screen reads it, so no observer fetches it again into a 404.
    queryClient.removeQueries({ queryKey: connectionsKeys.detail(workspaceId, id) });
  }
</script>

<Section title={m.conn_delete_title()} description={m.conn_delete_lead()} tone="danger">
  <p class="text-sm text-text-secondary">{m.conn_delete_body()}</p>
  {#snippet footer()}
    <Button variant="destructive" onclick={() => (open = true)} data-testid="delete-open">
      {m.conn_delete_action()}
    </Button>
  {/snippet}
</Section>

<TypedConfirmDialog
  bind:open
  title={m.conn_delete_confirm_title()}
  target={connection.name}
  expected={connection.name}
  consequence={m.conn_delete_consequence()}
  confirmLabel={m.conn_delete_action()}
  cancellable={false}
  onConfirm={confirm}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</TypedConfirmDialog>
