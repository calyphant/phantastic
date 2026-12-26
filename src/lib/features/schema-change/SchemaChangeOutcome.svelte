<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import ClockIcon from "@lucide/svelte/icons/clock";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { SchemaChangeResponseStatus, SchemaChangeResult } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaChangeMessage } from "./code-message.ts";

  // Shared outcome view for registry-backed `SchemaChangeResult` answers rendered by both the
  // schema editor and the query editor's DDL results (Phase 7 D6). Never shows a resend button on
  // non-applied outcomes so a migration already registered cannot be submitted twice.
  let {
    result,
    migrationHref,
  }: {
    result: SchemaChangeResult;
    migrationHref?: (migrationId: string) => string;
  } = $props();

  type OutcomeKind = "applied" | "waiting" | "problem";
  const STATUS_KIND = {
    applied: "applied",
    pending: "waiting",
    queued: "waiting",
    applying: "waiting",
    "needs-review": "waiting",
    blocked: "problem",
    failed: "problem",
    "refresh-needed": "problem",
  } as const satisfies Record<SchemaChangeResponseStatus, OutcomeKind>;

  const outcomeKind = $derived<OutcomeKind>(
    Object.hasOwn(STATUS_KIND, result.status) ? STATUS_KIND[result.status] : "problem"
  );
  const problemTitle = $derived.by(() => {
    switch (result.status) {
      case "failed":
        return m.schema_change_failed();
      case "blocked":
        return m.schema_change_refused();
      case "refresh-needed":
        return m.schema_change_refresh_needed();
      case "applied":
      case "pending":
      case "queued":
      case "applying":
      case "needs-review":
        return m.schema_change_refused();
      default:
        return m.schema_change_unknown_status();
    }
  });
  const label = $derived(
    result.migration_label ?? result.migration_version ?? result.migration_id ?? ""
  );
  const actionHint = $derived(result.code ? schemaChangeMessage(result.code) : null);
  const isLockContention = $derived(result.code === "APPLY_LOCK_CONTENTION");
</script>

{#if outcomeKind === "applied"}
  <Alert.Root role="status" data-slot="schema-change-outcome">
    <CircleCheckIcon aria-hidden="true" />
    <Alert.Title>{m.schema_change_applied()}</Alert.Title>
    <Alert.Description class="grid gap-1">
      {#if result.message}<p>{result.message}</p>{/if}
      {#if result.migration_id && migrationHref}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- caller resolves -->
        <a
          href={migrationHref(result.migration_id)}
          class="font-medium underline underline-offset-4"
        >
          {m.schema_change_open_migration()}
        </a>
      {/if}
    </Alert.Description>
  </Alert.Root>
{:else if outcomeKind === "waiting"}
  <Alert.Root role="status" data-slot="schema-change-outcome">
    <ClockIcon aria-hidden="true" />
    <Alert.Title>
      {label ? m.schema_change_registered({ label }) : m.schema_change_saved_for_later()}
    </Alert.Title>
    <Alert.Description class="grid gap-1">
      <p>
        {result.status === "applying"
          ? m.schema_change_applying()
          : result.status === "needs-review"
            ? m.schema_change_needs_review()
            : m.schema_change_saved_for_later()}
      </p>
      {#if result.message}<p>{result.message}</p>{/if}
      {#if actionHint}<p data-slot="schema-change-action">{actionHint}</p>{/if}
      {#if result.migration_id && migrationHref}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- caller resolves -->
        <a
          href={migrationHref(result.migration_id)}
          class="font-medium underline underline-offset-4"
        >
          {m.schema_change_open_migration()}
        </a>
      {/if}
    </Alert.Description>
  </Alert.Root>
{:else}
  <Alert.Root
    variant={result.status === "failed" ? "destructive" : "default"}
    data-slot="schema-change-outcome"
  >
    <TriangleAlertIcon aria-hidden="true" />
    <Alert.Title>
      {result.message ?? problemTitle}
    </Alert.Title>
    <Alert.Description class="grid gap-1">
      {#if isLockContention}
        <p class="font-medium">{m.query_lock_contention_warning()}</p>
      {/if}
      {#if actionHint}<p data-slot="schema-change-action">{actionHint}</p>{/if}
      {#if result.next_actions?.length}
        <ul class="list-disc pl-5">
          {#each result.next_actions as action (action.code)}
            <li>{action.label}</li>
          {/each}
        </ul>
      {/if}
      {#if result.migration_id && migrationHref}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- caller resolves -->
        <a
          href={migrationHref(result.migration_id)}
          class="font-medium underline underline-offset-4"
        >
          {m.query_open_migration()}
        </a>
      {/if}
    </Alert.Description>
  </Alert.Root>
{/if}
