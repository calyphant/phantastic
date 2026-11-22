<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { ACCOUNT, browserClient, listWorkspaces } from "#lib/api/index.ts";
  import { scopedKey } from "#lib/features/query/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { pathOf } from "./routes.ts";
  import Switcher from "./Switcher.svelte";

  // The person's workspaces (account token), read when the switcher opens. The caller shows it
  // only once the workspace home exists, so every entry leads somewhere.

  let { workspaceId, name }: { workspaceId: string; name: string } = $props();

  let open = $state(false);
  const list = createQuery(() => ({
    queryKey: scopedKey(ACCOUNT, "workspace", "list"),
    queryFn: ({ signal }) => listWorkspaces(browserClient(ACCOUNT), signal),
    enabled: open,
  }));

  const items = $derived(
    (list.data ?? []).map((ws) => ({
      id: ws.id,
      label: ws.name,
      href: pathOf("/w/[workspaceId]", { workspaceId: ws.id }),
    }))
  );
</script>

<Switcher
  bind:open
  label={m.shell_workspace()}
  current={name}
  currentId={workspaceId}
  {items}
  status={list.isError ? "error" : list.isSuccess ? "ready" : "loading"}
  onRetry={() => void list.refetch()}
/>
