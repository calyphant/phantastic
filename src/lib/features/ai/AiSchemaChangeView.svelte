<script lang="ts">
  import {
    classifyAiFailure,
    registerAiSchemaChange,
    type AiStructuredSchemaChangeRequest,
    type Client,
    type SchemaChangeResult,
    type SqlPreviewResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import {
    challengeFromSchemaChange,
    type Challenge,
  } from "#lib/features/confirm/confirm-token.svelte.ts";
  import RiskView from "#lib/features/risk/RiskView.svelte";
  import SchemaChangeOutcome from "#lib/features/schema-change/SchemaChangeOutcome.svelte";
  import { m } from "#paraglide/messages.js";

  // Structured AI schema change flow (Phase 7 D22, Q97, Q99): always runs `dry_run: true` first
  // (SqlPreviewResponse), then submits `dry_run: false` with `apply_mode: "pending"` (default).
  let {
    client,
    connectionId,
    baseSchemaEpoch = null,
    migrationHref,
  }: {
    client: Client;
    connectionId: string;
    baseSchemaEpoch?: number | null;
    migrationHref?: (id: string) => string;
  } = $props();

  let action = $state<AiStructuredSchemaChangeRequest["action"]>("add_column");
  let schemaName = $state("public");
  let tableName = $state("");
  let columnName = $state("");
  let columnType = $state("text");
  let preview = $state<SqlPreviewResponse | null>(null);
  let outcome = $state<SchemaChangeResult | null>(null);
  let error = $state<string | null>(null);
  let pending = $state(false);
  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();

  function buildBody(dryRun: boolean, confirmToken?: string): AiStructuredSchemaChangeRequest {
    const base: AiStructuredSchemaChangeRequest = {
      action,
      schema_name: schemaName.trim() || "public",
      table_name: tableName.trim(),
      dry_run: dryRun,
      apply_mode: "pending",
      base_schema_epoch: baseSchemaEpoch,
      ...(confirmToken ? { confirmed: true, confirm_token: confirmToken } : {}),
    };
    if (action === "add_column") {
      base.column = {
        name: columnName.trim(),
        data_type: columnType.trim() || "text",
        nullable: true,
      };
    }
    return base;
  }

  async function runPreview() {
    if (!tableName.trim() || pending) return;
    pending = true;
    error = null;
    outcome = null;
    try {
      preview = await registerAiSchemaChange(client, connectionId, {
        ...buildBody(true),
        dry_run: true,
      });
    } catch (err) {
      error = classifyAiFailure(err).message;
    } finally {
      pending = false;
    }
  }

  async function register(confirmToken?: string) {
    if (!tableName.trim() || pending) return;
    pending = true;
    error = null;
    try {
      const res = await registerAiSchemaChange(client, connectionId, {
        ...buildBody(false, confirmToken),
        dry_run: false,
      });
      const challenge: Challenge | null = challengeFromSchemaChange({
        dry_run: false,
        warnings: res.warnings,
        risk_level: res.risk_level,
        risk_reasons: res.risk_reasons,
        message: res.message,
      });
      if (challenge) {
        dialog?.ask(challenge);
        return;
      }
      outcome = res;
    } catch (err) {
      error = classifyAiFailure(err).message;
    } finally {
      pending = false;
    }
  }

  const inputKey = $derived(
    `${action}\0${schemaName}\0${tableName}\0${columnName}\0${columnType}\0${baseSchemaEpoch}`
  );
</script>

<div class="grid gap-3" data-slot="ai-schema-change-view">
  <h3 class="text-sm font-semibold">{m.ai_schema_change_title()}</h3>
  <div class="grid gap-2">
    <Label for="ai-sc-action">Action</Label>
    <select
      id="ai-sc-action"
      class="h-9 rounded-md border bg-background px-2 text-sm"
      bind:value={action}
      onchange={() => {
        preview = null;
        outcome = null;
      }}
    >
      <option value="add_column">add_column</option>
      <option value="create_index">create_index</option>
      <option value="add_unique_constraint">add_unique_constraint</option>
      <option value="create_policy">create_policy</option>
    </select>
    <div class="grid grid-cols-2 gap-2">
      <div class="grid gap-1">
        <Label for="ai-sc-schema">Schema</Label>
        <Input id="ai-sc-schema" bind:value={schemaName} />
      </div>
      <div class="grid gap-1">
        <Label for="ai-sc-table">Table</Label>
        <Input id="ai-sc-table" bind:value={tableName} required />
      </div>
    </div>
    {#if action === "add_column"}
      <div class="grid grid-cols-2 gap-2">
        <div class="grid gap-1">
          <Label for="ai-sc-col">Column</Label>
          <Input id="ai-sc-col" bind:value={columnName} />
        </div>
        <div class="grid gap-1">
          <Label for="ai-sc-type">Type</Label>
          <Input id="ai-sc-type" bind:value={columnType} />
        </div>
      </div>
    {/if}
  </div>

  <div class="flex flex-wrap gap-2">
    <Button
      size="sm"
      variant="outline"
      disabled={!tableName.trim() || pending}
      onclick={runPreview}
    >
      {m.ai_schema_change_preview()}
    </Button>
    {#if preview}
      <Button size="sm" disabled={pending} onclick={() => register()}>
        {m.ai_schema_change_register()}
      </Button>
    {/if}
  </div>

  {#if error}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if preview}
    <RiskView level={preview.risk_level} reasons={preview.risk_reasons} sql={preview.sql} />
  {/if}

  {#if outcome}
    <SchemaChangeOutcome result={outcome} {migrationHref} />
  {/if}
</div>

<ConfirmTokenDialog
  bind:this={dialog}
  title={m.ai_schema_change_title()}
  target={tableName}
  consequence={m.schema_change_confirm_consequence()}
  confirmLabel={m.ai_schema_change_register()}
  sql={preview?.sql ?? []}
  {inputKey}
  onConfirm={async (token) => {
    await register(token);
  }}
/>
