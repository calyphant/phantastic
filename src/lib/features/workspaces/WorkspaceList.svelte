<script lang="ts">
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import LayoutGridIcon from "@lucide/svelte/icons/layout-grid";
  import { useQueryClient } from "@tanstack/svelte-query";
  import type { Snippet } from "svelte";
  import { toast } from "svelte-sonner";
  import { goto } from "$app/navigation";
  import { enterWorkspace, isApiError, type WorkspaceSummary } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { NOTICES } from "#lib/notices.ts";
  import { m } from "#paraglide/messages.js";
  import { workspacesKeys } from "./keys.ts";
  import { planLabel, roleLabel } from "./labels.ts";

  // Every workspace the person belongs to. Enter is offered only once the workspace home exists
  // (D6), so no control leads to a 404; a 403 on entry means the membership ended meanwhile.

  let {
    workspaces,
    create,
    pages,
  }: {
    workspaces: WorkspaceSummary[];
    /** The "New workspace" control, for the empty state. */
    create?: Snippet;
    /** The pages this build has; injected by a spec, otherwise the route tree. */
    pages?: ReadonlySet<RouteId>;
  } = $props();

  const queryClient = useQueryClient();
  const canEnter = $derived(pageExists("/w/[workspaceId]", pages));
  let entering = $state<string | null>(null);

  async function enter(workspace: WorkspaceSummary) {
    if (entering) return;
    entering = workspace.id;
    try {
      await enterWorkspace(workspace.id);
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf resolves it
      await goto(pathOf("/w/[workspaceId]", { workspaceId: workspace.id }));
    } catch (error) {
      if (isApiError(error) && error.status === 403) {
        queryClient.setQueryData<WorkspaceSummary[]>(workspacesKeys.list(), (list) =>
          list?.filter((w) => w.id !== workspace.id)
        );
        toast.warning(NOTICES.workspace_access_ended());
      } else {
        toast.error(m.workspaces_enter_failed());
      }
    } finally {
      entering = null;
    }
  }
</script>

{#if workspaces.length === 0}
  <EmptyState
    icon={LayoutGridIcon}
    title={m.workspaces_empty_title()}
    description={m.workspaces_empty_lead()}
    action={create}
  />
{:else}
  <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={m.workspaces_list_label()}>
    {#each workspaces as workspace (workspace.id)}
      {@const plan = planLabel(workspace.billing_tier)}
      {@const role = roleLabel(workspace.role)}
      <li
        class="flex flex-col gap-3 rounded-xl border bg-surface p-4 shadow-(--elevation-sm)"
        data-testid="workspace-row"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="truncate font-medium">{workspace.name}</h2>
            <p class="truncate font-mono text-xs text-text-secondary">
              {workspace.subdomain ?? workspace.slug}
            </p>
          </div>
          {#if canEnter}
            <Button
              size="sm"
              variant="outline"
              disabled={entering !== null}
              aria-label={m.workspaces_enter_named({ name: workspace.name })}
              onclick={() => void enter(workspace)}
            >
              {m.workspaces_enter()}
              <ArrowRightIcon aria-hidden="true" />
            </Button>
          {/if}
        </div>
        <dl class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
          <div class="flex items-center gap-1.5">
            <dt>{m.workspaces_role()}</dt>
            <dd>
              {#if role}<Badge variant="secondary">{role}</Badge>{:else}<Unknown />{/if}
            </dd>
          </div>
          <div class="flex items-center gap-1.5">
            <dt>{m.workspaces_plan()}</dt>
            <dd>
              {#if plan}<Badge variant="outline">{plan}</Badge>{:else}<Unknown />{/if}
            </dd>
          </div>
        </dl>
      </li>
    {/each}
  </ul>
{/if}
