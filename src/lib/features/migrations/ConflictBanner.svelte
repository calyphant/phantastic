<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    getPendingConflicts,
    workspace,
    type PendingConflictsResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "./keys.ts";

  // The pending-conflict summary (Phase 6 task 25), in the server's words. It shows only while
  // the server reports a conflict or divergent heads; a failed read shows nothing here, because the
  // rows carry their own `has_conflict` marker and the banner is a summary, not the gate (C7).

  let {
    workspaceId,
    connectionId,
    seed,
  }: {
    workspaceId: string;
    connectionId: string;
    seed?: { data: PendingConflictsResponse; loadedAt: number } | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: migrationsKeys.conflicts(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getPendingConflicts(browserClient(scope), connectionId, signal),
    ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
  }));

  const report = $derived(query.data);
  const shown = $derived(
    report !== undefined && (report.conflicted_count > 0 || report.has_divergent_heads)
  );
</script>

{#if report && shown}
  <Alert.Root variant="destructive" class="mb-4" data-testid="conflict-banner">
    <TriangleAlertIcon aria-hidden="true" />
    <Alert.Title>{m.migrations_conflicts_title({ count: report.conflicted_count })}</Alert.Title>
    <Alert.Description>
      {#if report.summary}<p>{report.summary}</p>{/if}
      {#if report.has_divergent_heads && report.divergent_head_versions.length > 0}
        <p>
          {m.migrations_conflicts_heads({ versions: report.divergent_head_versions.join(", ") })}
        </p>
      {/if}
      {#if report.conflicts.length > 0}
        <ul class="mt-1 list-disc pl-5">
          {#each report.conflicts as conflict (conflict.conflict_id)}
            <li>
              <span class="font-mono">{conflict.migration_version}</span>
              {conflict.message}
            </li>
          {/each}
        </ul>
      {/if}
    </Alert.Description>
  </Alert.Root>
{/if}
