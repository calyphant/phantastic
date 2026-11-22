<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can } from "#lib/domain/access/can.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import NewWorkspaceDialog from "#lib/features/workspaces/NewWorkspaceDialog.svelte";
  import { workspacesQuery } from "#lib/features/workspaces/queries.ts";
  import WorkspaceList from "#lib/features/workspaces/WorkspaceList.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const list = createQuery(() =>
    workspacesQuery({ data: data.workspaces, loadedAt: data.loadedAt })
  );
  // Creating a workspace is the person's own act; impersonation cannot (D7).
  const createAccess = $derived(
    can("account.profile", { role: null, impersonating: !!data.impersonation })
  );
</script>

<PageHeader title={m.workspaces_title()} lead={m.workspaces_lead()}>
  {#snippet actions()}
    <NewWorkspaceDialog access={createAccess} />
  {/snippet}
</PageHeader>

<AsyncView query={list} messages={accountMessages}>
  {#snippet success(workspaces)}
    <WorkspaceList {workspaces}>
      {#snippet create()}
        <NewWorkspaceDialog access={createAccess} />
      {/snippet}
    </WorkspaceList>
  {/snippet}
</AsyncView>
