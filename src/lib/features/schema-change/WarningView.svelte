<script lang="ts">
  import type { MessageWarning } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import type { Answer } from "#lib/domain/schema-change/machine.ts";

  // One schema-change warning, narrowed on `code` (migrations-frontend-guide.md, "Schema-change
  // warnings"). Every generated warning type has its own branch, and the last branch only
  // compiles when none is left over, so a new type in the schema fails `pnpm check` here.

  type Warning = NonNullable<Answer["warnings"]>[number];

  let {
    warning,
    extensionsHref,
  }: {
    warning: Warning;
    /** Where extensions are enabled, when the caller has that page. */
    extensionsHref?: string;
  } = $props();

  const MESSAGE_CODES = new Set<string>([
    "EXTENSION_PREREQUISITE_MISSING",
    "EXTENSION_DEPENDENCY_MISSING",
    "PARENT_NOT_APPLIED",
    "PENDING_PREDECESSORS",
    "ENUM_VALUE_DROP_REQUIRES_REPLACEMENT_WORKFLOW",
  ] satisfies MessageWarning["code"][]);

  /** The warnings that are only a code and the server's message. */
  const isMessage = (value: Warning): value is MessageWarning => MESSAGE_CODES.has(value.code);

  /** Compiles only when every warning type has a branch above it. */
  function unreachable(value: never): string {
    return String((value as { code?: unknown }).code ?? "");
  }
</script>

{#snippet extensions(names: string[], text: string)}
  <p>{text}</p>
  <ul class="flex flex-wrap gap-1">
    {#each names as name (name)}
      <li class="rounded border border-border px-1.5 font-mono text-xs">{name}</li>
    {/each}
  </ul>
  {#if extensionsHref}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller resolves it -->
    <a href={extensionsHref} class="text-sm font-medium underline underline-offset-4">
      {m.schema_change_enable_extensions()}
    </a>
  {/if}
{/snippet}

<div class="grid gap-1 text-sm" data-warning={warning.code}>
  {#if warning.code === "SCHEMA_CHANGE_CONFLICTS"}
    <p class="font-medium">{warning.summary}</p>
    <ul class="list-disc space-y-1 pl-5">
      {#each warning.conflicts as conflict, index (conflict.conflict_id ?? index)}
        <li>
          {conflict.message}
          {#if conflict.pending_migration?.label}
            <span class="text-muted-foreground">
              ({m.schema_change_conflict_with({ label: conflict.pending_migration.label })})
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if warning.code === "RISK_LEVEL"}
    <div class="flex items-center gap-2">
      <RiskBadge level={warning.risk_level} reasons={warning.reasons} />
      {#if warning.affected_objects.length > 0}
        <span class="text-muted-foreground">
          {warning.affected_objects
            .map((object) =>
              [object.schema_name, object.table_name, object.name].filter(Boolean).join(".")
            )
            .join(", ")}
        </span>
      {/if}
    </div>
  {:else if warning.code === "CONFIRMATION_CHALLENGE"}
    <!-- The token is carried by the confirmation dialog and never shown. -->
    <p>{m.schema_change_confirmation_needed()}</p>
  {:else if warning.code === "CONFIRMATION_REQUIRED"}
    <div class="flex items-center gap-2">
      <p>{m.schema_change_confirmation_required()}</p>
      <RiskBadge level={warning.risk_level} />
    </div>
  {:else if warning.code === "ACTIVE_ROW_EDITS"}
    <p>{warning.message}</p>
    <ul class="list-disc pl-5">
      {#each warning.tables as table (`${table.schema_name}.${table.table_name}`)}
        <li>
          <span class="font-mono">{table.schema_name}.{table.table_name}</span>:
          {m.schema_change_row_edits({ count: table.active_row_edit_count })}
        </li>
      {/each}
    </ul>
  {:else if warning.code === "EXTENSIONS_REQUIRED"}
    {@render extensions(warning.extensions, m.schema_change_extensions_required())}
  {:else if warning.code === "EXTENSION_DEPENDENCIES"}
    {@render extensions(warning.extensions, m.schema_change_extension_dependencies())}
  {:else if isMessage(warning)}
    <p>{warning.message}</p>
  {:else}
    <p>{unreachable(warning)}</p>
  {/if}
</div>
