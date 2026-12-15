<script lang="ts">
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import type { LeaseView } from "#lib/domain/migrations/actions.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";

  // The connection's apply lease (Phase 6 D8), shown on every page of the section while it is
  // held, so nobody starts an apply or rollback the server would refuse with `APPLY_IN_PROGRESS`.
  // It reads only the combined view; it never decides on its own that the lease ended.

  let { view, now }: { view: LeaseView; now: number } = $props();

  const when = $derived(view.startedAt ? formatRelative(view.startedAt, now, getLocale()) : null);
</script>

{#if view.applying}
  <Alert.Root class="mb-4" data-testid="lease-banner" aria-live="polite">
    <LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />
    <Alert.Title>{m.migrations_lease_title()}</Alert.Title>
    <Alert.Description>
      {view.migrationVersion && when
        ? m.migrations_lease_named({ version: view.migrationVersion, when })
        : m.migrations_lease_unnamed()}
    </Alert.Description>
  </Alert.Root>
{/if}
