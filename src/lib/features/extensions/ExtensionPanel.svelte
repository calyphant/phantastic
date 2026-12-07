<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    disableExtension,
    enableExtension,
    type DisableRequest,
    type EnableRequest,
    type ExtensionDetail,
    workspace,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import type { SchemaEditing } from "#lib/features/schema/editing.svelte.ts";
  import { extensionsKeys } from "#lib/features/schema/keys.ts";
  import { m } from "#paraglide/messages.js";

  // Enable or remove an extension (Phase 5 task 83, D30). Every extension change needs
  // confirmation, so it is always preview, submit and the confirmed submit. The preview and
  // "Save for later" need only `extensions.change`; applying needs `schema.apply` (D12). A real
  // install the database refuses answers `blocked` `INSUFFICIENT_PRIVILEGES`: the migration stays
  // recorded, and the panel says it can be applied later from a role allowed to install it.

  let {
    editing,
    extension,
    mode,
    schema,
  }: {
    editing: SchemaEditing;
    extension: ExtensionDetail;
    mode: "enable" | "remove";
    /** Where it installs: the workspace's default schema, else `public`. */
    schema: string;
  } = $props();

  /** One body type for both routes: enable reads `name`, remove reads `cascade`. */
  type Body = Partial<Pick<EnableRequest, "name" | "schema_name">> &
    Pick<DisableRequest, "cascade">;

  const id = $props.id();
  const queryClient = useQueryClient();
  let cascade = $state(false);

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<Body>({
    securityChange: false,
    changeAccess: "extensions.change",
    draft: () => (mode === "enable" ? { name: extension.name, schema_name: schema } : { cascade }),
    send: (client, body, signal) =>
      (mode === "enable"
        ? enableExtension(
            client,
            editing.input.connection.id,
            { ...(body as EnableRequest), schema_name: schema },
            signal
          )
        : disableExtension(
            client,
            editing.input.connection.id,
            extension.name,
            // The previewed `cascade`, never the checkbox as it is now: the person confirms the
            // preview they saw, and a tick made while the submit ran must not turn it into a
            // cascading drop (C17).
            { ...(body as DisableRequest), cascade: body.cascade === true },
            signal
          )) as never,
    onSettled: () => {
      const scope = workspace(editing.input.workspaceId);
      void queryClient.invalidateQueries({
        queryKey: extensionsKeys.list(scope, editing.input.connection.id),
      });
    },
  });

  const refusedPrivileges = $derived(
    flow.state.status === "blocked" &&
      flow.state.blocked.kind === "refused" &&
      flow.state.blocked.code === "INSUFFICIENT_PRIVILEGES"
  );
</script>

<SchemaChangePanel
  {flow}
  title={mode === "enable"
    ? m.extensions_enable({ name: extension.display_name })
    : m.extensions_remove({ name: extension.display_name })}
  target={extension.name}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-3" data-testid="extension-form">
    {#if extension.description}<p class="text-sm">{extension.description}</p>{/if}
    <div class="grid text-xs text-text-secondary">
      {#if extension.installed_version}
        <p>{m.extensions_installed_version({ version: extension.installed_version })}</p>
      {/if}
      {#if extension.default_version}
        <p>{m.extensions_default_version({ version: extension.default_version })}</p>
      {/if}
    </div>
    {#if extension.docs_url}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external link -->
      <a
        href={extension.docs_url}
        target="_blank"
        rel="noopener noreferrer"
        class="text-sm text-primary underline">{m.extensions_docs()}</a
      >
    {/if}
    {#if mode === "enable"}
      <p class="text-xs text-text-secondary">{m.extensions_schema({ schema })}</p>
    {:else}
      <div class="flex items-start gap-2">
        <Checkbox
          id={`${id}-cascade`}
          bind:checked={() => cascade, (next) => ((cascade = next), flow.edit())}
          disabled={flow.busy}
        />
        <div class="grid gap-0.5">
          <Label for={`${id}-cascade`}>{m.extensions_cascade()}</Label>
          <span class="text-xs text-destructive">{m.extensions_cascade_hint()}</span>
        </div>
      </div>
    {/if}
    {#if refusedPrivileges}
      <Alert.Root data-testid="extension-privileges">
        <Alert.Description>{m.extensions_privileges_answer()}</Alert.Description>
      </Alert.Root>
    {/if}
  </div>
</SchemaChangePanel>
