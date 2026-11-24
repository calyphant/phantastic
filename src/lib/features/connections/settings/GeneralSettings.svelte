<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    updateConnection,
    workspace,
    type ConnectionResponse,
    type UpdateConnectionRequest,
  } from "#lib/api/index.ts";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { connectionCode, connectionErrorText } from "../messages.ts";
  import { storeConnection } from "./store.ts";

  // Name and default schema (task 31, D19). Only the fields that changed are sent; a default
  // schema cannot be cleared (`null` is refused), so the field always holds one.

  let { connection, canEdit }: { connection: ConnectionResponse; canEdit: boolean } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const wait = createWait();
  const SCHEMA = /^[a-zA-Z0-9_]{1,63}$/;
  // svelte-ignore state_referenced_locally
  let name = $state(connection.name);
  // svelte-ignore state_referenced_locally
  let schema = $state(connection.default_schema);
  let nameError = $state<string | null>(null);
  let schemaError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  $effect(() => () => wait.dispose());

  const update = createIntentMutation(
    (body: UpdateConnectionRequest) =>
      updateConnection(browserClient(workspace(connection.workspace_id)), connection.id, body),
    { idempotent: false }
  );

  const changes = $derived.by(() => {
    const body: UpdateConnectionRequest = {};
    if (name.trim() !== connection.name) body.name = name.trim();
    if (schema !== connection.default_schema) body.default_schema = schema;
    return body;
  });
  const dirty = $derived(Object.keys(changes).length > 0);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!canEdit || update.pending || wait.waiting || !dirty) return;
    const trimmed = name.trim();
    nameError = !trimmed
      ? m.conn_name_required()
      : trimmed.length > 120
        ? m.conn_name_long()
        : null;
    schemaError = SCHEMA.test(schema) ? null : m.conn_schema_invalid();
    formError = null;
    if (nameError || schemaError) return;
    try {
      const next = await update.submit(changes);
      name = next.name;
      schema = next.default_schema;
      await storeConnection(queryClient, next);
      toast.success(m.conn_settings_saved());
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      const text = connectionErrorText(error);
      if (connectionCode(error) === "CONNECTION_CONFLICT") nameError = text;
      else formError = text;
    }
  }
</script>

<Section title={m.conn_settings_general()} description={m.conn_settings_general_lead()}>
  <form id="{id}-form" class="flex flex-col gap-4" onsubmit={submit} novalidate>
    <div class="flex flex-col gap-1.5">
      <Label for="{id}-name">{m.conn_name()}</Label>
      <Input
        id="{id}-name"
        bind:value={name}
        maxlength={120}
        autocomplete="off"
        readonly={!canEdit}
        aria-invalid={nameError ? true : undefined}
        aria-describedby={nameError ? `${id}-name-error` : undefined}
        data-testid="settings-name"
      />
      {#if nameError}
        <p
          id="{id}-name-error"
          role="alert"
          class="text-xs text-destructive"
          data-testid="settings-name-error"
        >
          {nameError}
        </p>
      {/if}
    </div>
    <div class="flex flex-col gap-1.5">
      <Label for="{id}-schema">{m.conn_default_schema()}</Label>
      <Input
        id="{id}-schema"
        bind:value={schema}
        maxlength={63}
        autocomplete="off"
        spellcheck="false"
        readonly={!canEdit}
        class="font-mono text-xs sm:w-64"
        aria-invalid={schemaError ? true : undefined}
        aria-describedby={schemaError ? `${id}-schema-error` : undefined}
        data-testid="settings-schema"
      />
      {#if schemaError}
        <p id="{id}-schema-error" role="alert" class="text-xs text-destructive">{schemaError}</p>
      {/if}
    </div>
    {#if formError}
      <p role="alert" class="text-sm text-destructive" data-testid="settings-general-error">
        {formError}
        {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
      </p>
    {/if}
  </form>
  {#snippet footer()}
    {#if canEdit}
      <Button
        type="submit"
        form="{id}-form"
        disabled={!dirty || update.pending || wait.waiting}
        aria-busy={update.pending}
        data-testid="settings-general-save"
      >
        {update.pending ? m.conn_saving() : m.conn_settings_save()}
      </Button>
    {/if}
  {/snippet}
</Section>
