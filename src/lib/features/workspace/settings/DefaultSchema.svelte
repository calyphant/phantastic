<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    setDefaultSchema,
    workspace,
    zUpdateWorkspaceDefaultSchemaRequest,
    type WorkspaceDefaultSchemaResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import type { Seed } from "#lib/features/account/queries.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText, workspaceMessages } from "../messages.ts";
  import { defaultSchemaQuery } from "./queries.ts";

  // The default schema (task 38): everyone reads it; the owner sets it (1 to 63 of
  // `[a-zA-Z0-9_]`) or clears it back to PostgreSQL's `public`.

  let {
    workspaceId,
    canEdit,
    seed,
  }: { workspaceId: string; canEdit: boolean; seed?: Seed<WorkspaceDefaultSchemaResponse> } =
    $props();

  const queryClient = useQueryClient();
  const id = $props.id();
  const current = createQuery(() => defaultSchemaQuery(workspaceId, seed));
  let value = $state("");
  let touched = $state(false);
  let fieldError = $state<string | null>(null);
  let formError = $state<string | null>(null);

  $effect(() => {
    // The field follows the stored value until the person edits it.
    const stored = current.data?.default_schema ?? "";
    if (!touched) value = stored;
  });

  const save = createIntentMutation(
    (next: string | null) =>
      setDefaultSchema(browserClient(workspace(workspaceId)), workspaceId, next),
    {
      idempotent: false,
      onSuccess: (answer) =>
        queryClient.setQueryData(workspaceKeys.defaultSchema(workspaceId), answer),
    }
  );

  async function send(next: string | null) {
    if (save.pending) return;
    formError = null;
    if (
      next !== null &&
      !zUpdateWorkspaceDefaultSchemaRequest.safeParse({ default_schema: next }).success
    ) {
      fieldError = m.schema_invalid();
      return;
    }
    fieldError = null;
    try {
      await save.submit(next);
      touched = false;
      toast.success(next === null ? m.schema_cleared() : m.schema_saved());
    } catch (error) {
      formError = workspaceErrorText(error, { operation: "mutation", fields: ["default_schema"] });
    }
  }
</script>

<Section title={m.schema_title()} description={m.schema_lead()}>
  <AsyncView query={current} messages={workspaceMessages}>
    {#snippet success(data)}
      {#if canEdit}
        <form
          id="{id}-form"
          class="flex flex-col gap-2"
          onsubmit={(event) => {
            event.preventDefault();
            void send(value.trim());
          }}
          novalidate
        >
          <Label for="{id}-schema">{m.schema_value()}</Label>
          <Input
            id="{id}-schema"
            bind:value
            oninput={() => (touched = true)}
            maxlength={63}
            placeholder="public"
            autocomplete="off"
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${id}-error` : undefined}
          />
          {#if fieldError}<p id="{id}-error" class="text-xs text-destructive">{fieldError}</p>{/if}
          {#if formError}<p role="alert" class="text-sm text-destructive">{formError}</p>{/if}
        </form>
      {:else}
        <p class="text-sm" data-testid="default-schema">
          {data.default_schema ?? m.schema_public_default()}
        </p>
      {/if}
    {/snippet}
  </AsyncView>
  {#snippet footer()}
    {#if canEdit && current.data}
      {#if current.data.default_schema !== null}
        <Button variant="outline" disabled={save.pending} onclick={() => void send(null)}>
          {m.schema_clear()}
        </Button>
      {/if}
      <Button type="submit" form="{id}-form" disabled={save.pending} aria-busy={save.pending}>
        {m.schema_save()}
      </Button>
    {/if}
  {/snippet}
</Section>
