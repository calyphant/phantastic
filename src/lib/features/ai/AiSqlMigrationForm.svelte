<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    classifyAiFailure,
    registerAiSqlMigration,
    type AiSqlMigrationResponse,
    type Client,
    type Scope,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { m } from "#paraglide/messages.js";

  // Registers AI-generated SQL as a tracked pending migration via POST /ai/{id}/sql/migration.
  // Conflict explanations remain strictly advisory (Phase 7 D22, Q97).
  let {
    client,
    scope,
    connectionId,
    sql = $bindable(""),
    migrationHref,
  }: {
    client: Client;
    scope?: Scope;
    connectionId: string;
    sql?: string;
    migrationHref?: (id: string) => string;
  } = $props();

  const queryClient = useQueryClient();
  const fieldId = $props.id();
  const LABEL_MAX = 255;
  const SQL_MAX = 250_000;
  const ADVISORY_MAX = 5000;

  let label = $state("");
  let downSql = $state("");
  let advisoryText = $state("");
  let pending = $state(false);
  let error = $state<string | null>(null);
  let created = $state<AiSqlMigrationResponse | null>(null);
  let controller: AbortController | null = null;

  $effect(() => () => controller?.abort());

  const valid = $derived(
    label.trim().length > 0 &&
      label.trim().length <= LABEL_MAX &&
      sql.trim().length > 0 &&
      sql.length <= SQL_MAX &&
      downSql.length <= SQL_MAX &&
      advisoryText.length <= ADVISORY_MAX
  );

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!valid || pending) return;
    controller?.abort();
    const ac = new AbortController();
    controller = ac;
    pending = true;
    error = null;
    try {
      const res = await registerAiSqlMigration(
        client,
        connectionId,
        {
          label: label.trim(),
          sql,
          down_sql: downSql.trim() || null,
          advisory_conflict_explanation: advisoryText.trim() || null,
        },
        ac.signal
      );
      if (ac.signal.aborted) return;
      created = res;
      if (scope) {
        void queryClient.invalidateQueries({
          queryKey: migrationsKeys.connection(scope, connectionId),
        });
      }
    } catch (err) {
      if (ac.signal.aborted) return;
      error = classifyAiFailure(err).message;
    } finally {
      if (controller === ac) controller = null;
      pending = false;
    }
  }
</script>

<form class="grid gap-3" data-slot="ai-sql-migration-form" onsubmit={submit}>
  <h3 class="text-sm font-semibold">{m.ai_sql_migration_title()}</h3>
  <div class="grid gap-1.5">
    <Label for="{fieldId}-label">{m.ai_sql_migration_label()}</Label>
    <Input
      id="{fieldId}-label"
      bind:value={label}
      maxlength={LABEL_MAX}
      required
      disabled={pending}
    />
  </div>
  <div class="grid gap-1.5">
    <Label for="{fieldId}-sql">{m.ai_sc_sql_label()}</Label>
    <Textarea
      id="{fieldId}-sql"
      bind:value={sql}
      maxlength={SQL_MAX}
      rows={5}
      class="font-mono text-xs"
      required
      disabled={pending}
    />
  </div>
  <div class="grid gap-1.5">
    <Label for="{fieldId}-down">{m.query_rollback_sql()}</Label>
    <Textarea
      id="{fieldId}-down"
      bind:value={downSql}
      maxlength={SQL_MAX}
      rows={2}
      class="font-mono text-xs"
      disabled={pending}
    />
    {#if !downSql.trim()}
      <p class="text-xs text-muted-foreground">{m.ai_sql_migration_no_rollback_warning()}</p>
    {/if}
  </div>
  <div class="grid gap-1.5">
    <div class="flex items-center gap-2">
      <Label for="{fieldId}-advisory">{m.ai_optimize_warnings()}</Label>
      <Badge variant="outline" class="text-xs">{m.ai_advisory_only_badge()}</Badge>
    </div>
    <Textarea
      id="{fieldId}-advisory"
      bind:value={advisoryText}
      maxlength={ADVISORY_MAX}
      rows={2}
      disabled={pending}
    />
  </div>

  {#if error}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  <Button type="submit" size="sm" class="w-fit" disabled={!valid || pending}>
    {m.ai_sql_migration_submit()}
  </Button>

  {#if created}
    <Alert.Root
      variant={created.syntax_valid === false ? "destructive" : "default"}
      role={created.has_conflict || created.syntax_valid !== true ? "alert" : "status"}
    >
      <Alert.Title>{created.label} ({created.version})</Alert.Title>
      <Alert.Description class="grid gap-1">
        {#if created.advisory_only}
          <Badge variant="outline" class="w-fit text-xs">{m.ai_advisory_only_badge()}</Badge>
        {/if}
        {#if created.syntax_valid === false}
          <p class="text-xs font-medium text-destructive">{m.ai_sql_syntax_invalid()}</p>
        {:else if created.syntax_valid === null || created.syntax_valid === undefined}
          <p class="text-xs font-medium">{m.ai_sql_syntax_unparsed()}</p>
        {/if}
        {#if created.advisory_conflict_explanation}
          <p class="text-xs text-muted-foreground">{created.advisory_conflict_explanation}</p>
        {/if}
        {#if created.has_conflict}
          <p class="text-xs font-medium text-destructive">{m.schema_change_conflicts()}</p>
        {/if}
        {#if created.conflict_report}
          <p class="text-xs text-muted-foreground">
            {JSON.stringify(created.conflict_report)}
          </p>
        {/if}
        {#if created.parser_fallback_objects?.length}
          <p class="font-mono text-xs text-muted-foreground">
            {created.parser_fallback_objects
              .map((o) =>
                [o.operation, o.schema_name, o.table_name, `${o.type}:${o.name}`]
                  .filter(Boolean)
                  .join(".")
              )
              .join(", ")}
          </p>
        {/if}
        {#if migrationHref}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- caller resolves -->
          <a
            href={migrationHref(created.migration_id)}
            class="font-medium underline underline-offset-4"
          >
            {m.query_open_migration()}
          </a>
        {/if}
      </Alert.Description>
    </Alert.Root>
  {/if}
</form>
