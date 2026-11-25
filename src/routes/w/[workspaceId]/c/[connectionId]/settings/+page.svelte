<script lang="ts">
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import CaBundle from "#lib/features/connections/settings/CaBundle.svelte";
  import DeleteConnection from "#lib/features/connections/settings/DeleteConnection.svelte";
  import GeneralSettings from "#lib/features/connections/settings/GeneralSettings.svelte";
  import KeepAlive from "#lib/features/connections/settings/KeepAlive.svelte";
  import Reonboard from "#lib/features/connections/settings/Reonboard.svelte";
  import TlsSettings from "#lib/features/connections/settings/TlsSettings.svelte";
  import { planLabel } from "#lib/features/workspaces/labels.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // Connection settings (tasks 31 to 36). Every section reads the one detail query (D17) and
  // asks `can()` before it offers a control; the server still refuses what this allows by mistake.

  let { data }: PageProps = $props();

  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const connection = $derived(live.current);
  const ctx = $derived<AccessContext>({ role: data.role, guest: data.access === "guest" });
  const allowed = (action: Parameters<typeof can>[0]) => can(action, ctx).allowed;
  const owner = $derived(allowed("connections.ca_bundle"));
</script>

<PageHeader
  title={m.conn_settings_title()}
  lead={m.conn_settings_lead({ name: connection.name })}
/>

<div class="flex max-w-3xl flex-col gap-6">
  {#key connection.id}
    <GeneralSettings {connection} canEdit={allowed("connections.edit")} />
    <KeepAlive
      {connection}
      canEdit={allowed("connections.edit")}
      canKeepAlive={data.canKeepAlive}
      planName={planLabel(data.tier)}
      canChangePlan={allowed("billing.manage")}
    />
    <TlsSettings
      {connection}
      canEdit={allowed("connections.edit")}
      {owner}
      workspaceFingerprint={data.workspaceFingerprint}
    />
    {#if owner}
      <CaBundle {connection} />
    {/if}
    {#if allowed("connections.baseline")}
      <Reonboard {connection} />
    {/if}
    {#if allowed("connections.delete")}
      <DeleteConnection {connection} />
    {/if}
  {/key}
</div>
