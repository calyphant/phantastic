<script lang="ts">
  import type { Snippet } from "svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import MigrationsTabs from "#lib/features/migrations/MigrationsTabs.svelte";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // The Migrations section (Phase 6 task 20): its header and tabs. The policy read by the server
  // load is shared through `data.policy`; the lease banner lives on the Timeline, which holds the
  // rows whose `apply_lease_state` it combines with the lease read (D8).

  let { data, children }: LayoutProps & { children: Snippet } = $props();
</script>

<PageHeader title={m.migrations_title()} lead={m.migrations_lead()} />

<MigrationsTabs workspaceId={data.workspaceId} connectionId={data.connection.id} />

{@render children()}
