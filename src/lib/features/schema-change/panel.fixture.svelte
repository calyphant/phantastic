<script lang="ts">
  import type { Access } from "#lib/domain/access/can.ts";
  import type { Answer } from "#lib/domain/schema-change/machine.ts";
  import { SchemaChangeFlow } from "./flow.svelte.ts";
  import SchemaChangePanel from "./SchemaChangePanel.svelte";

  let {
    send,
    access = { allowed: true },
    applyAccess,
    policy = { review_required_risk_levels: ["security_sensitive"] },
  }: {
    send: (body: Record<string, unknown>, signal: AbortSignal) => Promise<Answer>;
    access?: Access;
    applyAccess?: Access;
    policy?: { review_required_risk_levels: string[] } | null;
  } = $props();

  let name = $state("age");
  // The flow reads its inputs through getters, so the fixture's props stay live.
  const flow = new SchemaChangeFlow<Record<string, unknown>>({
    draft: () => ({ table_name: "users", column: { name, data_type: "integer" } }),
    send: (body, signal) => send(body, signal),
    epoch: () => 4,
    access: () => access,
    applyAccess: () => applyAccess ?? { allowed: true },
    policy: () => policy,
    securityChange: false,
  });
</script>

<SchemaChangePanel
  {flow}
  title="Add column"
  target="public.users"
  fields={["column.name"]}
  migrationHref={(id) => `/migrations/${id}`}
  extensionsHref="/extensions"
>
  <label for="name">Column name</label>
  <input
    id="name"
    value={name}
    oninput={(event) => {
      name = event.currentTarget.value;
      flow.edit();
    }}
  />
</SchemaChangePanel>
