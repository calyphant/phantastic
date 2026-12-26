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
  import WarningView from "#lib/features/schema-change/WarningView.svelte";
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
  let indexName = $state("");
  let indexColumns = $state("");
  let constraintName = $state("");
  let constraintColumns = $state("");
  let preview = $state<SqlPreviewResponse | null>(null);
  let previewKey = $state<string | null>(null);
  let challengeSql = $state<readonly string[] | null>(null);
  let challengeRisk = $state<string | null>(null);
  let outcome = $state<SchemaChangeResult | null>(null);
  let error = $state<string | null>(null);
  let pending = $state(false);
  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  let previewController: AbortController | null = null;
  const fieldId = $props.id();

  $effect(() => () => previewController?.abort());

  const inputKey = $derived(
    `${action}\0${schemaName}\0${tableName}\0${columnName}\0${columnType}\0${indexName}\0${indexColumns}\0${constraintName}\0${constraintColumns}\0${baseSchemaEpoch}`
  );
  const previewCurrent = $derived(preview !== null && previewKey === inputKey);
  const previewBlocked = $derived(
    previewCurrent &&
      (preview?.status === "blocked" ||
        preview?.status === "failed" ||
        Boolean(preview?.error) ||
        Boolean(preview?.conflicts && preview.conflicts.length > 0))
  );
  const expectedConfirmation = $derived(
    challengeRisk === "destructive" ||
      challengeRisk === "security_sensitive" ||
      preview?.risk_level === "destructive" ||
      preview?.risk_level === "security_sensitive"
      ? tableName.trim() || "CONFIRM"
      : undefined
  );

  function parseColumns(raw: string): string[] {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  const formValid = $derived.by(() => {
    if (!tableName.trim()) return false;
    if (action === "add_column") return columnName.trim().length > 0;
    if (action === "create_index") {
      return indexName.trim().length > 0 && parseColumns(indexColumns).length > 0;
    }
    if (action === "add_unique_constraint") {
      return constraintName.trim().length > 0 && parseColumns(constraintColumns).length > 0;
    }
    return false;
  });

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
    } else if (action === "create_index") {
      base.index = {
        name: indexName.trim(),
        columns: parseColumns(indexColumns),
      };
    } else if (action === "add_unique_constraint") {
      base.constraint = {
        name: constraintName.trim(),
        columns: parseColumns(constraintColumns),
      };
    }
    return base;
  }

  function clearPreview() {
    preview = null;
    previewKey = null;
    challengeSql = null;
    challengeRisk = null;
    outcome = null;
  }

  async function runPreview() {
    if (!formValid || pending) return;
    previewController?.abort();
    const ac = new AbortController();
    previewController = ac;
    const key = inputKey;
    pending = true;
    error = null;
    outcome = null;
    try {
      const res = await registerAiSchemaChange(
        client,
        connectionId,
        {
          ...buildBody(true),
          dry_run: true,
        },
        ac.signal
      );
      if (ac.signal.aborted) return;
      preview = res;
      previewKey = key;
    } catch (err) {
      if (ac.signal.aborted) return;
      error = classifyAiFailure(err).message;
    } finally {
      if (previewController === ac) previewController = null;
      pending = false;
    }
  }

  async function register(confirmToken?: string, signal?: AbortSignal) {
    if (!formValid || !previewCurrent || previewBlocked || pending) return;
    pending = true;
    error = null;
    const ac = new AbortController();
    const onExternalAbort = () => ac.abort(signal?.reason);
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    try {
      const res = await registerAiSchemaChange(
        client,
        connectionId,
        {
          ...buildBody(false, confirmToken),
          dry_run: false,
        },
        ac.signal
      );
      if (ac.signal.aborted) return;
      const challenge: Challenge | null = challengeFromSchemaChange({
        dry_run: false,
        warnings: res.warnings,
        risk_level: res.risk_level,
        risk_reasons: res.risk_reasons,
        message: res.message,
      });
      if (challenge) {
        challengeSql = res.sql ?? preview?.sql ?? [];
        challengeRisk = res.risk_level ?? null;
        dialog?.ask(challenge, { reopened: Boolean(confirmToken) });
        if (confirmToken) throw new Error("confirmation asked again");
        return;
      }
      challengeSql = null;
      challengeRisk = null;
      outcome = res;
    } catch (err) {
      if (ac.signal.aborted) return;
      if (err instanceof Error && err.message === "confirmation asked again") {
        throw err;
      }
      error = classifyAiFailure(err).message;
      if (confirmToken) throw err;
    } finally {
      signal?.removeEventListener("abort", onExternalAbort);
      pending = false;
    }
  }
</script>

<div class="grid gap-3" data-slot="ai-schema-change-view">
  <h3 class="text-sm font-semibold">{m.ai_schema_change_title()}</h3>
  <div class="grid gap-2">
    <Label for="{fieldId}-action">{m.ai_sc_action_label()}</Label>
    <select
      id="{fieldId}-action"
      class="h-9 rounded-md border bg-background px-2 text-sm"
      bind:value={action}
      onchange={clearPreview}
    >
      <option value="add_column">{m.ai_sc_action_add_column()}</option>
      <option value="create_index">{m.ai_sc_action_create_index()}</option>
      <option value="add_unique_constraint">{m.ai_sc_action_add_unique()}</option>
    </select>
    <div class="grid grid-cols-2 gap-2">
      <div class="grid gap-1">
        <Label for="{fieldId}-schema">{m.ai_sc_schema_label()}</Label>
        <Input id="{fieldId}-schema" bind:value={schemaName} oninput={clearPreview} />
      </div>
      <div class="grid gap-1">
        <Label for="{fieldId}-table">{m.ai_sc_table_label()}</Label>
        <Input id="{fieldId}-table" bind:value={tableName} oninput={clearPreview} required />
      </div>
    </div>
    {#if action === "add_column"}
      <div class="grid grid-cols-2 gap-2">
        <div class="grid gap-1">
          <Label for="{fieldId}-col">{m.ai_sc_column_label()}</Label>
          <Input id="{fieldId}-col" bind:value={columnName} oninput={clearPreview} required />
        </div>
        <div class="grid gap-1">
          <Label for="{fieldId}-type">{m.ai_sc_type_label()}</Label>
          <Input id="{fieldId}-type" bind:value={columnType} oninput={clearPreview} />
        </div>
      </div>
    {:else if action === "create_index"}
      <div class="grid grid-cols-2 gap-2">
        <div class="grid gap-1">
          <Label for="{fieldId}-idx-name">{m.ai_sc_index_name_label()}</Label>
          <Input id="{fieldId}-idx-name" bind:value={indexName} oninput={clearPreview} required />
        </div>
        <div class="grid gap-1">
          <Label for="{fieldId}-idx-cols">{m.ai_sc_columns_label()}</Label>
          <Input
            id="{fieldId}-idx-cols"
            bind:value={indexColumns}
            oninput={clearPreview}
            required
          />
        </div>
      </div>
    {:else if action === "add_unique_constraint"}
      <div class="grid grid-cols-2 gap-2">
        <div class="grid gap-1">
          <Label for="{fieldId}-con-name">{m.ai_sc_constraint_name_label()}</Label>
          <Input
            id="{fieldId}-con-name"
            bind:value={constraintName}
            oninput={clearPreview}
            required
          />
        </div>
        <div class="grid gap-1">
          <Label for="{fieldId}-con-cols">{m.ai_sc_columns_label()}</Label>
          <Input
            id="{fieldId}-con-cols"
            bind:value={constraintColumns}
            oninput={clearPreview}
            required
          />
        </div>
      </div>
    {/if}
  </div>

  <div class="flex flex-wrap gap-2">
    <Button size="sm" variant="outline" disabled={!formValid || pending} onclick={runPreview}>
      {m.ai_schema_change_preview()}
    </Button>
    {#if previewCurrent}
      <Button size="sm" disabled={pending || previewBlocked} onclick={() => register()}>
        {m.ai_schema_change_register()}
      </Button>
    {/if}
  </div>

  {#if error}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if previewCurrent && preview}
    <RiskView level={preview.risk_level} reasons={preview.risk_reasons} sql={preview.sql} />
    {#if preview.error}
      <Alert.Root variant="destructive" role="alert">
        <Alert.Description>{preview.error}</Alert.Description>
      </Alert.Root>
    {/if}
    {#if preview.warnings && preview.warnings.length > 0}
      <div class="grid gap-2" role="status">
        {#each preview.warnings as w, i (i)}
          <WarningView warning={w} />
        {/each}
      </div>
    {/if}
    {#if preview.conflicts && preview.conflicts.length > 0}
      <Alert.Root variant="destructive" role="alert">
        <Alert.Title>{m.schema_change_conflicts()}</Alert.Title>
      </Alert.Root>
    {/if}
    {#if preview.next_actions && preview.next_actions.length > 0}
      <ul class="list-disc pl-4 text-xs text-muted-foreground">
        {#each preview.next_actions as nextAction (nextAction.code)}
          <li>{nextAction.label}</li>
        {/each}
      </ul>
    {/if}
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
  sql={challengeSql ?? preview?.sql ?? []}
  expected={expectedConfirmation}
  {inputKey}
  onConfirm={async (token, signal) => {
    await register(token, signal);
  }}
/>
