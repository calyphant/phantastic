<script lang="ts">
  import {
    grantPrivilege,
    revokePrivilege,
    schemaRefusal,
    type GrantPrivilegeBody,
    type RevokePrivilegeBody,
  } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import RolePicker from "./RolePicker.svelte";

  // Grant or revoke a table privilege (Phase 5 task 59, D20). The grantee comes from the role
  // picker; `MAINTAIN` is offered and may be refused below PostgreSQL 17, which no read tells in
  // advance. `400 GRANTEE_ROLE_NOT_FOUND` lands on the grantee and reads the roles again;
  // `400 PRIVILEGE_NOT_SUPPORTED` lands on the privilege.

  type Privilege = GrantPrivilegeBody["privilege"];
  const PRIVILEGES: readonly Privilege[] = [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
    "MAINTAIN",
    "ALL",
  ];

  let {
    editing,
    table,
    revoke = null,
  }: {
    editing: SchemaEditing;
    table: string;
    /** The listed grant to revoke; `null` grants a new privilege. */
    revoke?: { grantee: string; privilege: Privilege } | null;
  } = $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let grantee = $state<string[]>(revoke ? [revoke.grantee] : []);
  // svelte-ignore state_referenced_locally
  let privilege = $state<Privilege>(revoke?.privilege ?? "SELECT");
  let grantOption = $state(false);
  let picker = $state<RolePicker>();

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<GrantPrivilegeBody | RevokePrivilegeBody>({
    // A grant to a data-API role is `security_sensitive`; the server's risk rules the offer.
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      table,
      grantee: grantee[0] ?? "",
      privilege,
      ...(revoke ? {} : { with_grant_option: grantOption }),
    }),
    send: (client, body, signal) => {
      const call = { client, connectionId: editing.input.connection.id, signal };
      const sent = { ...body, schema_name: editing.input.schema };
      return revoke ? revokePrivilege(call, sent) : grantPrivilege(call, sent);
    },
  });

  const refusal = $derived(
    flow.state.status === "failed" && flow.state.failure.kind === "error"
      ? schemaRefusal(flow.state.failure.error)
      : null
  );
  const granteeError = $derived(refusal?.kind === "grantee_not_found" ? refusal.message : null);
  const privilegeError = $derived(
    refusal?.kind === "privilege_not_supported" ? refusal.message : null
  );
  $effect(() => {
    if (granteeError) picker?.refresh();
  });
</script>

<SchemaChangePanel
  {flow}
  title={revoke
    ? m.schema_edit_revoke({ privilege: revoke.privilege, grantee: revoke.grantee })
    : m.schema_edit_grant()}
  target={`${editing.input.schema}.${table}`}
  fields={["grantee", "privilege"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-3" data-testid="grant-form">
    {#if revoke}
      <p class="font-mono text-sm">{revoke.privilege} → {revoke.grantee}</p>
    {:else}
      <RolePicker
        bind:this={picker}
        id={`${id}-grantee`}
        workspaceId={editing.input.workspaceId}
        connectionId={editing.input.connection.id}
        bind:value={grantee}
        onchange={() => flow.edit()}
        error={granteeError}
      />
      <div class="grid gap-1">
        <Label for={`${id}-privilege`}>{m.schema_edit_grant_privilege()}</Label>
        <Select.Root
          type="single"
          value={privilege}
          onValueChange={(next) => ((privilege = next as Privilege), flow.edit())}
        >
          <Select.Trigger id={`${id}-privilege`} class="font-mono" data-testid="grant-privilege"
            >{privilege}</Select.Trigger
          >
          <Select.Content>
            {#each PRIVILEGES as option (option)}<Select.Item
                value={option}
                label={option}
              />{/each}
          </Select.Content>
        </Select.Root>
        {#if privilege === "MAINTAIN"}
          <span class="text-xs text-text-secondary">{m.schema_edit_grant_maintain_note()}</span>
        {/if}
        {#if privilegeError}
          <p class="text-xs text-destructive" data-testid="privilege-error">{privilegeError}</p>
        {/if}
      </div>
      <div class="flex items-center gap-2">
        <Checkbox
          id={`${id}-option`}
          bind:checked={() => grantOption, (next) => ((grantOption = next), flow.edit())}
        />
        <Label for={`${id}-option`}>{m.schema_edit_grant_option()}</Label>
      </div>
    {/if}
    {#if revoke && privilegeError}
      <p class="text-xs text-destructive" data-testid="privilege-error">{privilegeError}</p>
    {/if}
  </div>
</SchemaChangePanel>
