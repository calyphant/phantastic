<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import OctagonAlertIcon from "@lucide/svelte/icons/octagon-alert";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { createQuery } from "@tanstack/svelte-query";
  import type { Component } from "svelte";
  import {
    browserClient,
    getAccessMatrix,
    workspace,
    type AccessMatrixResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";

  // The Access view (Phase 5 task 75, D27): `GET /access-matrix`, the summary as returned (never
  // recounted), one row per table with its RLS, policy count, grants and exposure. Unknown cells
  // say so (C43). A row opens the table's Security tab.

  type Level = AccessMatrixResponse["tables"][number]["exposure"]["level"];
  const TABLE_PAGE: RouteId = "/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]";

  let {
    workspaceId,
    connectionId,
    schema,
  }: { workspaceId: string; connectionId: string; schema: string } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.access(scope, connectionId, schema),
    queryFn: ({ signal }) => getAccessMatrix(browserClient(scope), connectionId, schema, signal),
  }));

  const LEVELS = {
    ok: { icon: CircleCheckIcon, label: m.schemas_access_ok, tone: TONE_CLASS.success },
    warning: { icon: TriangleAlertIcon, label: m.schemas_access_warning, tone: TONE_CLASS.warning },
    critical: { icon: OctagonAlertIcon, label: m.schemas_access_critical, tone: TONE_CLASS.danger },
    unknown: { icon: CircleHelpIcon, label: m.schemas_access_unknown, tone: TONE_CLASS.neutral },
  } satisfies Record<Level, { icon: Component; label: () => string; tone: string }>;
  const ORDER: readonly Level[] = ["critical", "warning", "unknown", "ok"];

  const linked = $derived(pageExists(TABLE_PAGE));
  const hrefOf = (table: string) =>
    `${pathOf(TABLE_PAGE, { workspaceId, connectionId, schema, table })}?tab=security`;
</script>

{#snippet level(value: Level)}
  {@const entry = LEVELS[value]}
  <Badge variant="outline" class={`gap-1 ${entry.tone}`}>
    <entry.icon class="size-3" aria-hidden="true" />{entry.label()}
  </Badge>
{/snippet}

<AsyncView {query} isEmpty={(data) => data.tables.length === 0}>
  {#snippet empty()}
    <EmptyState title={m.schemas_access_empty({ schema })} />
  {/snippet}
  {#snippet success(data)}
    <section
      aria-label={m.schemas_access_summary()}
      class="mb-4 flex flex-wrap gap-2"
      data-testid="access-summary"
    >
      {#each ORDER as value (value)}
        <span class="flex items-center gap-1 text-sm">
          {@render level(value)}<span class="tabular-nums">{data.summary[value]}</span>
        </span>
      {/each}
    </section>
    <Table.Root data-testid="access-matrix" aria-label={m.schemas_access_label({ schema })}>
      <Table.Header>
        <Table.Row>
          <Table.Head>{m.schemas_access_col_table()}</Table.Head>
          <Table.Head>{m.schemas_access_col_exposure()}</Table.Head>
          <Table.Head>{m.schemas_access_col_rls()}</Table.Head>
          <Table.Head>{m.schemas_access_col_policies()}</Table.Head>
          <Table.Head>{m.schemas_access_col_grants()}</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.tables as row (row.table)}
          <Table.Row>
            <Table.Cell class="font-mono">
              {#if linked}
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
                <a href={hrefOf(row.table)} class="text-primary underline-offset-2 hover:underline"
                  >{row.table}</a
                >
              {:else}{row.table}{/if}
            </Table.Cell>
            <Table.Cell>
              {@render level(row.exposure.level)}
              {#if row.exposure.exposed_roles.length}
                <span class="block text-xs text-text-secondary">
                  {m.schemas_access_exposed_to({ roles: row.exposure.exposed_roles.join(", ") })}
                </span>
              {/if}
              {#each row.exposure.findings as finding (finding.code)}
                <span class="block text-xs">{finding.message}</span>
              {/each}
            </Table.Cell>
            <Table.Cell>
              {#if !row.rls_known}
                <Unknown reason={m.schemas_access_rls_unknown()} />
              {:else if row.rls_enabled}
                {row.rls_forced ? m.schemas_access_rls_forced() : m.schemas_access_rls_on()}
              {:else}
                {m.schemas_access_rls_off()}
              {/if}
            </Table.Cell>
            <Table.Cell class="tabular-nums">
              {#if row.rls_known}{row.policy_count}{:else}<Unknown
                  reason={m.schemas_access_rls_unknown()}
                />{/if}
            </Table.Cell>
            <Table.Cell class="font-mono text-xs">
              {#if !row.grants_known}
                <Unknown reason={m.schemas_access_grants_unknown()} />
              {:else}
                {row.grants.map((g) => `${g.grantee}: ${g.privilege}`).join(", ")}
              {/if}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  {/snippet}
</AsyncView>
