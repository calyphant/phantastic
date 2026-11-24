<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    isApiError,
    type AiCreditBalanceResponse,
    type ConnectionPage,
    type LimitsResponse,
    type StorageSummaryResponse,
    type WorkspaceMemberItem,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import type { PlanLimitKey } from "#lib/domain/access/actions.ts";
  import { formatBytes } from "#lib/domain/format/quantity.ts";
  import type { Seed } from "#lib/features/account/queries.ts";
  import { formatLimit } from "#lib/features/billing/limit/plan-limit.ts";
  import { planLabel } from "#lib/features/workspaces/labels.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { membersQuery } from "../members/queries.ts";
  import { workspaceMessages } from "../messages.ts";
  import BoardCard from "./BoardCard.svelte";
  import { aiCreditsQuery, boardConnectionsQuery, limitsQuery, storageQuery } from "./queries.ts";

  // Plan usage (task 18, D1): each figure is shown only to the roles its route allows. Members
  // and connections are any member's; storage is admin and above (backups.md); AI credits owner
  // and admin (billing.md). A refused figure (403 or 404) is hidden, never shown as zero, and a
  // limit this build cannot read is Unknown (C43). Guests never see this card. Backup storage is
  // two pools with two limits (backups.md): Calyphant's against the plan's
  // `max_backup_storage_bytes`, and the workspace's own bucket against the `storage_limit_bytes`
  // it set, which `over_limit` describes. They are never added together.

  let {
    workspaceId,
    showStorage,
    showAiCredits,
    seeds,
  }: {
    workspaceId: string;
    /** `can("backups.admin")` allowed the viewer. */
    showStorage: boolean;
    /** `can("billing.manage")` allowed the viewer. */
    showAiCredits: boolean;
    seeds: {
      limits?: Seed<LimitsResponse>;
      connections?: Seed<ConnectionPage>;
      members?: Seed<WorkspaceMemberItem[]>;
      storage?: Seed<StorageSummaryResponse>;
      aiCredits?: Seed<AiCreditBalanceResponse>;
    };
  } = $props();

  const limits = createQuery(() => limitsQuery(workspaceId, true, seeds.limits));
  const connections = createQuery(() =>
    boardConnectionsQuery(workspaceId, true, seeds.connections)
  );
  const members = createQuery(() => membersQuery(workspaceId, seeds.members));
  const storage = createQuery(() => storageQuery(workspaceId, showStorage, seeds.storage));
  const credits = createQuery(() => aiCreditsQuery(workspaceId, showAiCredits, seeds.aiCredits));

  const locale = $derived(getLocale());
  /** A refusal hides the figure: the role changed, or the workspace is gone (D13). */
  const refused = (error: unknown) =>
    isApiError(error) && (error.status === 403 || error.status === 404);

  /** A numeric limit as the plan states it, or `null` when this build cannot read it. */
  const limitOf = (data: LimitsResponse, key: PlanLimitKey): number | null => {
    const value = (data.limits as Partial<Record<PlanLimitKey, unknown>>)[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const percent = (used: number, limit: number | null) =>
    limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
</script>

{#snippet figure(
  label: string,
  testid: string,
  used: string | null,
  limit: string | null,
  ratio: number | null,
  uncapped = false,
  over = false
)}
  <div class="flex flex-col gap-1.5" data-testid={testid}>
    <div class="flex items-baseline justify-between gap-2 text-sm">
      <span>{label}</span>
      <span class="tabular-nums">
        {#if used === null}
          <Unknown />
        {:else if uncapped}
          {m.board_usage_storage_uncapped({ used })}
        {:else if limit === null}
          {used} / <Unknown />
        {:else}
          {m.board_usage_of({ used, limit })}
        {/if}
      </span>
    </div>
    {#if ratio !== null}
      <Progress value={ratio} max={100} aria-label={label} />
    {/if}
    {#if over}
      <p class="text-xs text-destructive">{m.board_usage_storage_over()}</p>
    {/if}
  </div>
{/snippet}

<BoardCard
  title={m.board_usage_title()}
  description={limits.data
    ? m.board_usage_plan({ plan: planLabel(limits.data.tier) ?? m.state_unknown() })
    : undefined}
  testid="card-usage"
>
  <AsyncView query={limits} messages={workspaceMessages}>
    {#snippet success(plan)}
      {@const connectionLimit = limitOf(plan, "connections")}
      {@const memberLimit = limitOf(plan, "workspace_members")}
      {#if connections.data}
        {@render figure(
          m.board_usage_connections(),
          "usage-connections",
          formatLimit("connections", connections.data.total, locale),
          connectionLimit === null ? null : formatLimit("connections", connectionLimit, locale),
          percent(connections.data.total, connectionLimit)
        )}
      {/if}
      {#if members.data}
        {@render figure(
          m.board_usage_members(),
          "usage-members",
          formatLimit("workspace_members", members.data.length, locale),
          memberLimit === null ? null : formatLimit("workspace_members", memberLimit, locale),
          percent(members.data.length, memberLimit)
        )}
      {/if}
      {#if showStorage && storage.data && !refused(storage.error)}
        {@const managed = storage.data.calyphant.total_bytes}
        {@const managedLimit = limitOf(plan, "max_backup_storage_bytes")}
        {@render figure(
          m.board_usage_storage_managed(),
          "usage-storage-managed",
          formatBytes(managed, locale),
          managedLimit === null ? null : formatBytes(managedLimit, locale),
          managedLimit === null ? null : percent(managed, managedLimit)
        )}
        {@const external = storage.data.external.total_bytes}
        {@const cap = storage.data.storage_limit_bytes ?? null}
        {#if storage.data.external.backup_count > 0 || cap !== null}
          {@render figure(
            m.board_usage_storage_external(),
            "usage-storage-external",
            formatBytes(external, locale),
            cap === null ? null : formatBytes(cap, locale),
            cap === null ? null : percent(external, cap),
            cap === null,
            storage.data.over_limit
          )}
        {/if}
      {/if}
      {#if showAiCredits && credits.data && !refused(credits.error)}
        <div class="flex items-baseline justify-between gap-2 text-sm" data-testid="usage-ai">
          <span>{m.board_usage_ai()}</span>
          <span class="tabular-nums">
            {new Intl.NumberFormat(locale).format(credits.data.total_remaining)}
          </span>
        </div>
      {/if}
    {/snippet}
  </AsyncView>
</BoardCard>
