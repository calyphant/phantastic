<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { isApiError, type SupportGrant } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { reportSwallowed } from "#lib/features/errors/report.ts";
  import { supportAccessQuery } from "#lib/features/workspace/settings/queries.ts";
  import RevokeGrantDialog from "#lib/features/workspace/settings/RevokeGrantDialog.svelte";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { useBanners } from "./banners.svelte.ts";

  // Tells a workspace's owners and admins that Calyphant support holds access right now (task 49,
  // support.md "Workspace side"), with a way to end it. The staff side's own session banner is
  // `SupportSessionBanner`. The grants are read on entry and again on window focus, through
  // TanStack's one focus listener; queries never fetch during SSR. No active grant shows nothing.
  // A failed read is not "no grant": support may hold access, so the banner says the state is
  // unknown, offers a new check and reports the failure (C24, C43, C47). A 403 or 404 means the
  // viewer's role or the workspace changed; the layout handles that and this stays quiet.

  let { workspaceId }: { workspaceId: string } = $props();

  const banners = useBanners();
  const grants = createQuery(() => ({
    ...supportAccessQuery(workspaceId, true),
    staleTime: 0,
    refetchOnWindowFocus: "always" as const,
  }));
  const active = $derived(
    (grants.data ?? []).find(
      (g: SupportGrant) =>
        g.status === "active" && (!g.expires_at || Date.parse(g.expires_at) > Date.now())
    ) ?? null
  );
  let open = $state(false);
  const failed = $derived(
    grants.isError && !(isApiError(grants.error) && [403, 404].includes(grants.error.status))
  );

  $effect(() => {
    if (!failed) return;
    reportSwallowed(grants.error, { area: "support-access", action: "banner-read" });
    return banners?.register({
      id: `workspace-support-unknown:${workspaceId}`,
      kind: "workspace_support_access",
      tone: "warning",
      title: m.support_banner_unknown(),
      dismissible: false,
      actions: retryAction,
    });
  });

  $effect(() => {
    const grant = active;
    if (!grant) return;
    const time = grant.expires_at
      ? (formatAbsolute(grant.expires_at, undefined, getLocale()) ?? grant.expires_at)
      : null;
    return banners?.register({
      id: `workspace-support:${grant.grant_id}`,
      kind: "workspace_support_access",
      tone: "warning",
      title: time
        ? m.support_banner({ time, ticket: grant.ticket })
        : m.support_banner_no_end({ ticket: grant.ticket }),
      dismissible: false,
      actions,
    });
  });
</script>

{#snippet retryAction()}
  <Button
    size="sm"
    variant="outline"
    disabled={grants.isFetching}
    aria-busy={grants.isFetching}
    onclick={() => void grants.refetch()}>{m.support_banner_retry()}</Button
  >
{/snippet}

{#snippet actions()}
  <Button size="sm" variant="outline" onclick={() => (open = true)}>{m.support_revoke()}</Button>
{/snippet}

<RevokeGrantDialog bind:open {workspaceId} grant={active} />
