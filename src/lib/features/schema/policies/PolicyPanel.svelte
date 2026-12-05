<script lang="ts">
  import {
    alterPolicy,
    createPolicy,
    workspace,
    type AlterPolicyBody,
    type CreatePolicyBody,
    type PolicyDefinition,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import { checkPolicy } from "#lib/domain/schema/policy-ast.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { policyCapabilities } from "./capabilities.svelte.ts";
  import PolicyForm from "./PolicyForm.svelte";

  // Create or edit a row-level security policy (Phase 5 task 58, D21). The editor is built from
  // `policy-capabilities`; `checkPolicy` holds the preview back while the draft breaks a rule the
  // server would refuse. Editing sends only what `AlterPolicyBody` allows (`new_name`, `roles`,
  // `using`, `with_check`) with the policy as it was in `current_policy_ast`. Every policy change
  // is security-sensitive, so the review rules decide what is offered (D36).

  let {
    editing,
    detail,
    current = null,
  }: {
    editing: SchemaEditing;
    detail: TableDetailResponse;
    /** The policy being edited, as built; `null` creates one. */
    current?: PolicyDefinition | null;
  } = $props();

  const scope = $derived(workspace(editing.input.workspaceId));
  const capabilities = policyCapabilities(() => scope);
  const columns = $derived((detail.columns ?? []).map((c) => c.name));

  // svelte-ignore state_referenced_locally
  let draft = $state<PolicyDefinition>(
    current
      ? structuredClone($state.snapshot(current))
      : {
          name: "",
          command: "SELECT",
          mode: "PERMISSIVE",
          roles: [],
          using: null,
          with_check: null,
        }
  );
  const problems = $derived(capabilities.data ? checkPolicy(draft, capabilities.data) : []);
  const nameMissing = $derived(draft.name.trim() === "");

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<CreatePolicyBody | AlterPolicyBody>({
    securityChange: true,
    draft: () => {
      const policy = $state.snapshot(draft) as PolicyDefinition;
      if (!current) return { schema_name: editing.input.schema, policy };
      return {
        schema_name: editing.input.schema,
        ...(policy.name !== current.name ? { new_name: policy.name } : {}),
        roles: policy.roles ?? [],
        using: policy.using ?? null,
        with_check: policy.with_check ?? null,
        current_policy_ast: $state.snapshot(current) as PolicyDefinition,
      };
    },
    send: (client, body, signal) => {
      const call = { client, connectionId: editing.input.connection.id, signal };
      const sent = { ...body, schema_name: editing.input.schema };
      return current
        ? alterPolicy(call, detail.name, current.name, sent as AlterPolicyBody & typeof sent)
        : createPolicy(call, detail.name, sent as CreatePolicyBody & typeof sent);
    },
  });

  function change(next: PolicyDefinition) {
    draft = next;
    flow.edit();
  }
</script>

<SchemaChangePanel
  {flow}
  title={current ? m.policy_edit({ name: current.name }) : m.policy_create()}
  target={`${editing.input.schema}.${detail.name}`}
  fields={["policy.name", "new_name", "policy.using", "policy.with_check", "using", "with_check"]}
  migrationHref={editing.migrationHref}
  incomplete={nameMissing || problems.length > 0 || !capabilities.data}
>
  <AsyncView query={capabilities}>
    {#snippet success(data)}
      <PolicyForm
        value={draft}
        onchange={change}
        {columns}
        capabilities={data}
        {problems}
        workspaceId={editing.input.workspaceId}
        connectionId={editing.input.connection.id}
        locked={current !== null}
      />
    {/snippet}
  </AsyncView>
</SchemaChangePanel>
