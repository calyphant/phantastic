<script lang="ts">
  import {
    classifyAiFailure,
    registerAiSqlMigration,
    type AiSqlMigrationResponse,
    type Client,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { m } from "#paraglide/messages.js";

  // Registers AI-generated SQL as a tracked pending migration via POST /ai/{id}/sql/migration.
  // Conflict explanations remain strictly advisory (Phase 7 D22, Q97).
  let {
    client,
    connectionId,
    sql = $bindable(""),
    migrationHref,
  }: {
    client: Client;
    connectionId: string;
    sql?: string;
    migrationHref?: (id: string) => string;
  } = $props();

  let label = $state("");
  let downSql = $state("");
  let advisoryText = $state("");
  let pending = $state(false);
  let error = $state<string | null>(null);
  let created = $state<AiSqlMigrationResponse | null>(null);

  const valid = $derived(label.trim().length > 0 && sql.trim().length > 0);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!valid || pending) return;
    pending = true;
    error = null;
    try {
      created = await registerAiSqlMigration(client, connectionId, {
        label: label.trim(),
        sql,
        down_sql: downSql.trim() || null,
        advisory_conflict_explanation: advisoryText.trim() || null,
      });
    } catch (err) {
      error = classifyAiFailure(err).message;
    } finally {
      pending = false;
    }
  }
</script>

<form class="grid gap-3" data-slot="ai-sql-migration-form" onsubmit={submit}>
  <h3 class="text-sm font-semibold">{m.ai_sql_migration_title()}</h3>
  <div class="grid gap-1.5">
    <Label for="ai-mig-label">{m.ai_sql_migration_label()}</Label>
    <Input id="ai-mig-label" bind:value={label} required disabled={pending} />
  </div>
  <div class="grid gap-1.5">
    <Label for="ai-mig-sql">SQL</Label>
    <Textarea
      id="ai-mig-sql"
      bind:value={sql}
      rows={5}
      class="font-mono text-xs"
      required
      disabled={pending}
    />
  </div>
  <div class="grid gap-1.5">
    <Label for="ai-mig-down">{m.query_rollback_sql()}</Label>
    <Textarea
      id="ai-mig-down"
      bind:value={downSql}
      rows={2}
      class="font-mono text-xs"
      disabled={pending}
    />
  </div>
  <div class="grid gap-1.5">
    <div class="flex items-center gap-2">
      <Label for="ai-mig-advisory">{m.ai_optimize_warnings()}</Label>
      <Badge variant="outline" class="text-[10px]">{m.ai_advisory_only_badge()}</Badge>
    </div>
    <Textarea id="ai-mig-advisory" bind:value={advisoryText} rows={2} disabled={pending} />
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
    <Alert.Root role={created.has_conflict ? "alert" : "status"}>
      <Alert.Title>{created.label} ({created.version})</Alert.Title>
      <Alert.Description class="grid gap-1">
        {#if created.advisory_only}
          <Badge variant="outline" class="w-fit text-[10px]">{m.ai_advisory_only_badge()}</Badge>
        {/if}
        {#if created.advisory_conflict_explanation}
          <p class="text-xs text-muted-foreground">{created.advisory_conflict_explanation}</p>
        {/if}
        {#if created.has_conflict}
          <p class="text-xs font-medium text-destructive">{m.schema_change_conflicts()}</p>
        {/if}
        {#if created.parser_fallback_objects?.length}
          <p class="font-mono text-xs text-muted-foreground">
            {created.parser_fallback_objects.map((o) => `${o.type}:${o.name}`).join(", ")}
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
