<script lang="ts">
  import RestoreWizard from "#lib/features/backups/restore/RestoreWizard.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.restore_title()}</title></svelte:head>

{#key `${data.workspaceId}:${data.connection.id}:${data.backup.id}`}
  <RestoreWizard
    workspaceId={data.workspaceId}
    connection={data.connection}
    backup={data.backup}
    initialProposal={data.proposal.ok ? data.proposal.data : null}
    initialSession={data.session?.ok ? data.session.data : null}
    policy={data.policy.ok ? (data.policy.data.effective_policy ?? data.policy.data.policy) : null}
    initialSchemaEpoch={data.schemaEpoch}
    role={data.role}
    guest={data.access === "guest"}
    impersonating={data.impersonating}
  />
{/key}
