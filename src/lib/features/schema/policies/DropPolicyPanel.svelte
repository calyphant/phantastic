<script lang="ts">
  import { dropPolicy, type DropPolicyBody, type PolicyDefinition } from "#lib/api/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Drop a policy (Phase 5 task 58, D21). Dropping a policy lowers security, so the server asks
  // for the typed confirmation; a policy built visually sends its tree in `current_policy_ast`,
  // so the migration keeps what was removed.

  let {
    editing,
    table,
    policy,
    current = null,
  }: {
    editing: SchemaEditing;
    table: string;
    policy: string;
    current?: PolicyDefinition | null;
  } = $props();

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<DropPolicyBody>({
    securityChange: true,
    draft: () => ({
      schema_name: editing.input.schema,
      ...(current ? { current_policy_ast: current } : {}),
    }),
    send: (client, body, signal) =>
      dropPolicy({ client, connectionId: editing.input.connection.id, signal }, table, policy, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.policy_drop({ name: policy })}
  target={`${editing.input.schema}.${table}.${policy}`}
  migrationHref={editing.migrationHref}
>
  <p class="text-sm text-text-secondary">{m.policy_drop_hint()}</p>
</SchemaChangePanel>
