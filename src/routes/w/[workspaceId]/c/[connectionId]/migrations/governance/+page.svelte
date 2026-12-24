<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { page } from "$app/state";
  import { SvelteURLSearchParams } from "svelte/reactivity";
  import { browserClient, getGovernancePolicy, workspace } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { governanceTabs, type GovernanceTab } from "#lib/domain/migrations/policy.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import ApplyWindows from "#lib/features/migrations/governance/ApplyWindows.svelte";
  import Diagnostics from "#lib/features/migrations/governance/Diagnostics.svelte";
  import ForceLog from "#lib/features/migrations/governance/ForceLog.svelte";
  import PolicyForm from "#lib/features/migrations/governance/PolicyForm.svelte";
  import PolicyView from "#lib/features/migrations/governance/PolicyView.svelte";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The Governance page (Phase 6 task 48): Policy, Apply windows, Force-apply log and
  // Diagnostics, the open one in `?tab=` so a link opens it. Viewers and editors see Policy and
  // Apply windows; the admin tabs join for owners and admins. The policy itself is the layout's
  // one shared read, seeded into the page's query; a save refetches it (tasks 49 and 50). The
  // windows tab is tasks 51 and 52; the force log and diagnostics tabs are task 55.

  let { data }: PageProps = $props();

  const scope = $derived(workspace(data.workspaceId));
  const tabs = $derived(governanceTabs(data.role));
  const tab = $derived<GovernanceTab>(
    (tabs.find((item) => item === page.url.searchParams.get("tab")) ?? "policy") as GovernanceTab
  );
  // Task 65, D28: `?environment_id=` scopes the policy editor to one environment. The layout's
  // seed is the unscoped policy, so a scoped read never seeds from it; the scoped query fetches
  // its own policy, under a key that carries the environment.
  const environmentId = $derived(page.url.searchParams.get("environment_id"));
  const hrefOf = (id: GovernanceTab) => {
    const query = new SvelteURLSearchParams();
    if (environmentId) query.set("environment_id", environmentId);
    if (id !== "policy") query.set("tab", id);
    const suffix = query.toString();
    return suffix ? `${page.url.pathname}?${suffix}` : page.url.pathname;
  };
  const tabLabel = (id: GovernanceTab) =>
    id === "policy"
      ? m.governance_tab_policy()
      : id === "windows"
        ? m.governance_tab_windows()
        : id === "force"
          ? m.governance_tab_force()
          : m.governance_tab_diagnostics();
  const query = createQuery(() => ({
    queryKey: migrationsKeys.policy(scope, data.connection.id, environmentId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getGovernancePolicy(
        browserClient(scope),
        data.connection.id,
        signal,
        environmentId ?? undefined
      ),
    ...(data.policy.ok && !environmentId
      ? seedFromLoad(data.policy.data, data.policyLoadedAt)
      : {}),
  }));
  const read = $derived(query.data ?? (data.policy.ok ? data.policy.data : null));
  const isOwner = $derived(data.role === "owner");
</script>

<svelte:head><title>{m.governance_title()}</title></svelte:head>

<h2 class="mb-3 text-lg font-semibold">{m.governance_title()}</h2>

<nav
  aria-label={m.governance_tabs_label()}
  class="mb-4 overflow-x-auto border-b border-border"
  data-testid="governance-tabs"
>
  <ul class="flex gap-4 whitespace-nowrap">
    {#each tabs as item (item)}
      <li>
        <a
          href={hrefOf(item)}
          aria-current={tab === item ? "page" : undefined}
          class="inline-block border-b-2 border-transparent px-1 pb-2 text-sm text-text-secondary hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
          >{tabLabel(item)}</a
        >
      </li>
    {/each}
  </ul>
</nav>

{#if tab === "policy"}
  {#if query.isPending && !read}
    <Skeleton class="h-64 w-full" data-testid="governance-loading" />
  {:else if query.isError}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if !read?.effective_policy && !read?.policy}
    <EmptyState title={m.governance_no_policy()} />
  {:else if read}
    <div class="grid gap-8" data-testid="governance-policy">
      <PolicyView {read} />
      {#if isOwner}
        <PolicyForm
          workspaceId={data.workspaceId}
          connectionId={data.connection.id}
          {read}
          {environmentId}
          onSaved={() => query.refetch()}
        />
      {/if}
    </div>
  {/if}
{:else if tab === "windows"}
  <ApplyWindows workspaceId={data.workspaceId} connectionId={data.connection.id} role={data.role} />
{:else if tab === "force"}
  <ForceLog workspaceId={data.workspaceId} connectionId={data.connection.id} />
{:else}
  <Diagnostics workspaceId={data.workspaceId} connectionId={data.connection.id} />
{/if}
