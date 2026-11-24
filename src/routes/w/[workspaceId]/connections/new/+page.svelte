<script lang="ts">
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import NewConnectionForm from "#lib/features/connections/new/NewConnectionForm.svelte";
  import { planLabel } from "#lib/features/workspaces/labels.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // Add a connection (tasks 17 to 21). The page holds nothing secret: the URL lives in the form.

  let { data }: PageProps = $props();
</script>

<PageHeader title={m.conn_new_title()} lead={m.conn_new_lead()} />

<NewConnectionForm
  workspaceId={data.workspaceId}
  owner={data.owner}
  defaultSchema={data.defaultSchema}
  canKeepAlive={data.canKeepAlive}
  planName={planLabel(data.tier)}
/>
