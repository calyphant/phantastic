<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import type { Snippet } from "svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import DriftBanner from "#lib/features/migrations/governance/DriftBanner.svelte";
  import BranchSwitcher from "#lib/features/migrations/branches/BranchSwitcher.svelte";
  import MigrationsTabs from "#lib/features/migrations/MigrationsTabs.svelte";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // The Migrations section (Phase 6 task 20): its header and tabs. The policy read by the server
  // load is shared through `data.policy`; the lease banner lives on the Timeline, which holds the
  // rows whose `apply_lease_state` it combines with the lease read (D8). The drift banner sits
  // under the tabs (Phase 6 task 53, D22); adopting re-reads the policy, so the banner clears.

  let { data, children }: LayoutProps & { children: Snippet } = $props();

  const createAccess = $derived(
    can("migration.create", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(data.connection),
    })
  );
</script>

<PageHeader title={m.migrations_title()} lead={m.migrations_lead()} />

<MigrationsTabs workspaceId={data.workspaceId} connectionId={data.connection.id} />

<div class="mt-4">
  <BranchSwitcher
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    role={data.role}
    policy={data.policy.ok ? data.policy.data.effective_policy : undefined}
    onActivated={() => void invalidateAll()}
  />
</div>

<div class="mt-4">
  <DriftBanner
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    drift={data.policy.ok ? data.policy.data.drift : null}
    access={createAccess}
    onAdopted={() => void invalidateAll()}
  />
</div>

{@render children()}
