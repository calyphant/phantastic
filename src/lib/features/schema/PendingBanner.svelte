<script lang="ts">
  import ClockIcon from "@lucide/svelte/icons/clock";
  import type { ProjectionBanner } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  // The pending banner (Phase 5 task 22, D4), read from the list's `projection_banner` as the
  // server sent it: the counts and risk levels are never recounted, and the simulation notice
  // never claims more confidence than the server gives. The timeline link appears only once the
  // migrations page exists (Phase 6).

  const TIMELINE: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations";

  let {
    banner,
    workspaceId,
    connectionId,
    pages,
  }: {
    banner: ProjectionBanner | null | undefined;
    workspaceId: string;
    connectionId: string;
    /** The pages of this build; a spec passes its own set. */
    pages?: ReadonlySet<RouteId>;
  } = $props();

  const partial = $derived(
    banner !== null &&
      banner !== undefined &&
      (!banner.projection_complete ||
        banner.projection_confidence !== "complete" ||
        banner.unsupported_sql_fragments.length > 0)
  );
  const timeline = $derived(
    pageExists(TIMELINE, pages) ? pathOf(TIMELINE, { workspaceId, connectionId }) : null
  );
</script>

{#if banner && banner.pending_count > 0}
  <Alert.Root class="mb-4" data-testid="pending-banner">
    <ClockIcon aria-hidden="true" />
    <Alert.Title>{m.schemas_pending_title({ count: banner.pending_count })}</Alert.Title>
    <Alert.Description>
      <p>{m.schemas_pending_lead()}</p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        {#if banner.destructive_migration_count > 0}
          <Badge variant="destructive" data-testid="pending-destructive">
            {m.schemas_pending_destructive({ count: banner.destructive_migration_count })}
          </Badge>
        {/if}
        {#if banner.risk_levels.length > 0}
          <span class="sr-only">{m.schemas_pending_risks()}</span>
          <ul class="flex flex-wrap gap-1" aria-label={m.schemas_pending_risks()}>
            {#each banner.risk_levels as level (level)}
              <li><RiskBadge {level} /></li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if partial}
        <p class="mt-2" data-testid="pending-partial">{m.schemas_pending_partial()}</p>
      {/if}
      {#if timeline}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
        <a href={timeline} class="mt-2 inline-block text-primary underline-offset-2 hover:underline"
          >{m.schemas_pending_timeline()}</a
        >
      {/if}
    </Alert.Description>
  </Alert.Root>
{/if}
