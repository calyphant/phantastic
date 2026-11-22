<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, listConnections, workspace } from "#lib/api/index.ts";
  import { scopedKey } from "#lib/features/query/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { pathOf } from "./routes.ts";
  import Switcher from "./Switcher.svelte";

  // The workspace's connections (workspace token), read when the switcher opens. Only the first
  // page is listed; the note says so when there are more, and the connections page has them all.

  const PAGE = 100;

  let {
    workspaceId,
    connectionId,
    name,
  }: { workspaceId: string; connectionId: string; name: string } = $props();

  let open = $state(false);
  const scope = $derived(workspace(workspaceId));
  const list = createQuery(() => ({
    queryKey: scopedKey(scope, "connections", "list", { limit: PAGE, offset: 0 }),
    queryFn: ({ signal }) => listConnections(browserClient(scope), { limit: PAGE }, signal),
    enabled: open,
  }));

  const items = $derived(
    (list.data?.items ?? []).map((connection) => ({
      id: connection.id,
      label: connection.name,
      href: pathOf("/w/[workspaceId]/c/[connectionId]", {
        workspaceId,
        connectionId: connection.id,
      }),
    }))
  );
  const more = $derived(list.data && list.data.total > list.data.items.length);
</script>

<Switcher
  bind:open
  label={m.shell_connection()}
  current={name}
  currentId={connectionId}
  {items}
  status={list.isError ? "error" : list.isSuccess ? "ready" : "loading"}
  onRetry={() => void list.refetch()}
  note={more
    ? m.shell_switch_first_page({ shown: items.length, total: list.data!.total })
    : undefined}
/>
