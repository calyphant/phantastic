<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type {
    LimitsResponse,
    WorkspaceDefaultSchemaResponse,
    WorkspaceResolveResponse,
  } from "#lib/api/index.ts";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import { limitsQuery } from "#lib/features/workspace/board/queries.ts";
  import DefaultSchema from "#lib/features/workspace/settings/DefaultSchema.svelte";
  import DeleteWorkspace from "#lib/features/workspace/settings/DeleteWorkspace.svelte";
  import LeaveWorkspace from "#lib/features/workspace/settings/LeaveWorkspace.svelte";
  import RenameWorkspace from "#lib/features/workspace/settings/RenameWorkspace.svelte";
  import Subdomain from "#lib/features/workspace/settings/Subdomain.svelte";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // General settings (tasks 36 to 40). Each section asks `can()` for its own control.

  let { data }: PageProps = $props();

  const ctx = $derived<AccessContext>({ role: data.role, guest: data.access === "guest" });
  const allowed = (action: Parameters<typeof can>[0]) => can(action, ctx).allowed;
  const limits = createQuery(() =>
    limitsQuery(
      data.workspaceId,
      true,
      seedOf(data.limits as Settled<LimitsResponse>, data.loadedAt)
    )
  );
  const name = $derived(data.name ?? "");
  const DELETE_ID = "delete-workspace";
</script>

{#if data.name}
  <RenameWorkspace
    workspaceId={data.workspaceId}
    name={data.name}
    canRename={allowed("workspace.rename")}
  />
{/if}
<Subdomain
  workspaceId={data.workspaceId}
  tier={limits.data?.tier ?? null}
  isOwner={allowed("workspace.subdomain")}
  seed={seedOf(data.resolved as Settled<WorkspaceResolveResponse>, data.loadedAt)}
/>
<DefaultSchema
  workspaceId={data.workspaceId}
  canEdit={allowed("workspace.default_schema")}
  seed={seedOf(data.defaultSchema as Settled<WorkspaceDefaultSchemaResponse>, data.loadedAt)}
/>
{#if allowed("workspace.leave")}
  <LeaveWorkspace
    workspaceId={data.workspaceId}
    name={name || m.board_title()}
    deleteAnchor={allowed("workspace.delete") ? `#${DELETE_ID}` : null}
  />
{/if}
{#if allowed("workspace.delete") && data.name}
  <DeleteWorkspace workspaceId={data.workspaceId} name={data.name} id={DELETE_ID} />
{/if}
