<script lang="ts">
  import { setRls, type RlsAction, type RlsBody } from "#lib/api/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Turn row-level security on or off, or force it for the owner (Phase 5 task 55, D20). Every
  // RLS change is `security_sensitive`, so the flow offers only what the review rules allow
  // (D36); turning it off or stopping forcing it lowers security, and the server asks for the
  // typed confirmation.

  let { editing, table, action }: { editing: SchemaEditing; table: string; action: RlsAction } =
    $props();

  const TITLES: Record<RlsAction, () => string> = {
    enable: m.schema_edit_rls_enable,
    disable: m.schema_edit_rls_disable,
    force: m.schema_edit_rls_force,
    no_force: m.schema_edit_rls_no_force,
  };
  const HINTS: Record<RlsAction, () => string> = {
    enable: m.schema_edit_rls_enable_hint,
    disable: m.schema_edit_rls_disable_hint,
    force: m.schema_edit_rls_force_hint,
    no_force: m.schema_edit_rls_no_force_hint,
  };

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<RlsBody>({
    securityChange: true,
    draft: () => ({ schema_name: editing.input.schema }),
    send: (client, body, signal) =>
      setRls({ client, connectionId: editing.input.connection.id, signal }, action, table, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={TITLES[action]()}
  target={`${editing.input.schema}.${table}`}
  migrationHref={editing.migrationHref}
>
  <p class="text-sm text-text-secondary">{HINTS[action]()}</p>
</SchemaChangePanel>
