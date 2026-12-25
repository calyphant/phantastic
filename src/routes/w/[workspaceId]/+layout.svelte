<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { untrack } from "svelte";
  import { invalidate } from "$app/navigation";
  import { page } from "$app/state";
  import { onRoleRefused, publicClient, type ConnectionResponse } from "#lib/api/index.ts";
  import { setAiState } from "#lib/features/ai/state.svelte.ts";
  import { createConnectionDetail } from "#lib/features/connections/detail.svelte.ts";
  import { createRoleRefresh } from "#lib/features/access/freshness.ts";
  import { subscribe } from "#lib/features/realtime/dispatch.ts";
  import { can, connectionAccess, type AccessContext } from "#lib/domain/access/can.ts";
  import { acquireSocket, type SocketHandle } from "#lib/features/realtime/registry.ts";
  import AppShell from "#lib/features/shell/AppShell.svelte";
  import ConnectionBanners from "#lib/features/shell/ConnectionBanners.svelte";
  import ConnectionSwitcher from "#lib/features/shell/ConnectionSwitcher.svelte";
  import { navFor } from "#lib/features/shell/nav.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import SocketBanner from "#lib/features/shell/SocketBanner.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import WorkspaceSupportBanner from "#lib/features/shell/WorkspaceSupportBanner.svelte";
  import WorkspaceSwitcher from "#lib/features/shell/WorkspaceSwitcher.svelte";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // One workspace, and one connection inside it (F1). Entering a connection swaps the sidebar to
  // the connection's sections; the connection's own layout supplies it through the page data.

  let { data, children }: LayoutProps = $props();

  const ai = setAiState();
  $effect(() => {
    const ac = new AbortController();
    void ai.loadStatus(publicClient(fetch), ac.signal);
    return () => {
      ac.abort();
      ai.dispose();
    };
  });

  // The open connection is a query seeded from the guard's read (D17), so a socket refetch or a
  // mutation's answer reaches the sidebar, the breadcrumb and the banners without a reload.
  const detail = createConnectionDetail(() => {
    const seed = page.data.connection as ConnectionResponse | undefined;
    return {
      workspaceId: data.workspaceId,
      connectionId: page.params.connectionId ?? null,
      seed: seed ? { data: seed, loadedAt: Number(page.data.connectionLoadedAt ?? 0) } : null,
    };
  });
  const connection = $derived(detail.current);
  const params = $derived({ workspaceId: data.workspaceId, connectionId: connection?.id });
  const access = $derived<AccessContext>({
    role: data.role,
    guest: data.access === "guest",
    connection: connection ? connectionAccess(connection) : null,
  });
  const sections = $derived(
    navFor(connection ? "connection" : "workspace", { params, access, current: page.route.id })
  );
  const here = $derived(sections.flatMap((s) => s.items).find((item) => item.current));

  const workspaceName = $derived(data.name ?? m.shell_shared_workspace());
  const homeHref = $derived(
    pageExists("/w/[workspaceId]") ? pathOf("/w/[workspaceId]", params) : null
  );
  const overviewHref = $derived(
    connection && pageExists("/w/[workspaceId]/c/[connectionId]")
      ? pathOf("/w/[workspaceId]/c/[connectionId]", params)
      : null
  );
  const crumbs = $derived([
    { label: workspaceName, href: homeHref },
    ...(connection ? [{ label: connection.name, href: overviewHref }] : []),
    ...(here && here.href !== homeHref && here.href !== overviewHref
      ? [{ label: here.label }]
      : []),
  ]);

  // The role the shell gates on is as old as this page (F2). A call refused on role, or the socket
  // saying the viewer's own role changed, reloads it and the connection data that depends on it.
  const queryClient = useQueryClient();
  const refreshRole = createRoleRefresh({ invalidate, queryClient });
  $effect(() => {
    const workspaceId = data.workspaceId;
    const userId = data.user?.id ?? null;
    const offRefused = onRoleRefused((id) => {
      if (id === workspaceId) void refreshRole(id);
    });
    const offChanged = subscribe("member_role_changed", { workspaceId }, (event) => {
      if (userId !== null && event.entity_id === userId) void refreshRole(workspaceId);
    });
    return () => {
      offRefused();
      offChanged();
    };
  });

  // The workspace socket: acquired on entry, released on leave or when the tab is hidden for the
  // back-forward cache, and acquired again if the page comes back from it (F5, task 82).
  let socket = $state<SocketHandle | null>(null);
  $effect(() => {
    const workspaceId = data.workspaceId;
    const userId = data.user?.id ?? null;
    const guest = data.access === "guest";
    return untrack(() => {
      const acquire = () => {
        socket?.release();
        socket = acquireSocket({ workspaceId, userId, guest, queryClient });
      };
      const release = () => {
        socket?.release();
        socket = null;
      };
      const onShow = (event: PageTransitionEvent) => {
        if (event.persisted) acquire();
      };
      acquire();
      window.addEventListener("pagehide", release);
      window.addEventListener("pageshow", onShow);
      return () => {
        window.removeEventListener("pagehide", release);
        window.removeEventListener("pageshow", onShow);
        release();
      };
    });
  });
</script>

<svelte:head>
  <!-- A page that names one thing (a table) puts it first: "users · Tables · Production". -->
  <title
    >{pageTitle(
      typeof page.data.titleLead === "string" ? page.data.titleLead : null,
      here?.label,
      connection?.name,
      data.name
    )}</title
  >
</svelte:head>

<AppShell
  {sections}
  {crumbs}
  account={data.user
    ? {
        name: data.user.full_name,
        email: data.user.email,
        staff: Boolean(data.user.is_superadmin),
        self: !data.impersonating,
      }
    : null}
>
  {#snippet sidebarHeader()}
    {#if connection}
      {#if homeHref}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
        <a
          href={homeHref}
          class="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <ArrowLeftIcon class="size-4" aria-hidden="true" />
          <span class="truncate group-data-[collapsible=icon]:hidden"
            >{m.shell_back_to_workspace()}</span
          >
        </a>
      {/if}
      <p class="truncate px-2 py-1 font-semibold group-data-[collapsible=icon]:hidden">
        {connection.name}
      </p>
    {:else}
      <p class="truncate px-2 py-1 font-semibold group-data-[collapsible=icon]:hidden">
        {workspaceName}
      </p>
    {/if}
  {/snippet}
  {#snippet switchers()}
    {#if data.access === "member" && data.name && pageExists("/w/[workspaceId]")}
      <WorkspaceSwitcher workspaceId={data.workspaceId} name={data.name} />
    {/if}
    {#if connection && pageExists("/w/[workspaceId]/c/[connectionId]")}
      <ConnectionSwitcher
        workspaceId={data.workspaceId}
        connectionId={connection.id}
        name={connection.name}
      />
    {/if}
  {/snippet}
  {#snippet sources()}
    {#if socket}
      <SocketBanner socket={socket.socket} />
    {/if}
    {#if connection}
      <ConnectionBanners {connection} />
    {/if}
    {#if data.access === "member" && can("support_access.manage", { role: data.role }).allowed}
      {#key data.workspaceId}
        <WorkspaceSupportBanner workspaceId={data.workspaceId} />
      {/key}
    {/if}
  {/snippet}
  {@render children()}
</AppShell>
