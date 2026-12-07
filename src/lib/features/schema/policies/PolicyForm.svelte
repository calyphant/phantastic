<script lang="ts">
  import type {
    PolicyCapabilities,
    PolicyCommand,
    PolicyDefinition,
    PolicyMode,
  } from "#lib/api/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import type { PolicyProblem } from "#lib/domain/schema/policy-ast.ts";
  import { sidesFor, type PolicyExpression } from "#lib/domain/schema/policy-tree.ts";
  import { m } from "#paraglide/messages.js";
  import RolePicker from "../security/RolePicker.svelte";
  import ExpressionBuilder from "./ExpressionBuilder.svelte";

  // A policy's definition (Phase 5 task 58, D21): name, command, mode, roles and the two sides,
  // each side shown only when the command takes it. Editing an existing policy locks command and
  // mode, since changing either means a new policy. The table page's panel sends it; New table
  // holds it in its draft (D22).

  let {
    value,
    onchange,
    columns,
    capabilities,
    problems,
    workspaceId,
    connectionId,
    locked = false,
    nameError = null,
  }: {
    value: PolicyDefinition;
    onchange: (next: PolicyDefinition) => void;
    columns: readonly string[];
    capabilities: PolicyCapabilities;
    problems: readonly PolicyProblem[];
    workspaceId: string;
    connectionId: string;
    /** Editing a policy: command and mode are shown, not changed. */
    locked?: boolean;
    nameError?: string | null;
  } = $props();

  const id = $props.id();
  const command = $derived<PolicyCommand>(value.command ?? "ALL");
  const mode = $derived<PolicyMode>(value.mode ?? "PERMISSIVE");
  const sides = $derived(sidesFor(command));
  const commands = $derived(capabilities.policy_commands as PolicyCommand[]);
  const modes = $derived(capabilities.policy_modes as PolicyMode[]);

  const COMMAND_HINT: Record<PolicyCommand, () => string> = {
    ALL: m.policy_command_all_hint,
    SELECT: m.policy_command_select_hint,
    INSERT: m.policy_command_insert_hint,
    UPDATE: m.policy_command_update_hint,
    DELETE: m.policy_command_delete_hint,
  };

  function setCommand(next: PolicyCommand) {
    // A side the new command refuses is dropped, so the draft never carries one the server refuses.
    const allowed = sidesFor(next);
    onchange({
      ...value,
      command: next,
      using: allowed.using ? (value.using ?? null) : null,
      with_check: allowed.withCheck ? (value.with_check ?? null) : null,
    });
  }
  function setSide(side: "using" | "with_check", next: PolicyExpression | null) {
    onchange({ ...value, [side]: next });
  }
  // The role picker binds its list; the definition is a plain value, so the binding goes
  // through getter and setter.
  const roles = {
    get value(): string[] {
      return value.roles ?? [];
    },
    set value(next: string[]) {
      onchange({ ...value, roles: next });
    },
  };
</script>

<div class="grid gap-4" data-testid="policy-form">
  <div class="grid gap-1">
    <Label for={`${id}-name`}>{m.policy_name()}</Label>
    <Input
      id={`${id}-name`}
      class="font-mono"
      maxlength={63}
      value={value.name}
      aria-invalid={nameError ? true : undefined}
      oninput={(e) => onchange({ ...value, name: e.currentTarget.value })}
    />
    {#if nameError}<p class="text-xs text-destructive">{nameError}</p>{/if}
  </div>

  <div class="grid gap-1">
    <Label for={`${id}-command`}>{m.policy_command()}</Label>
    {#if locked}
      <p id={`${id}-command`} class="font-mono text-sm">{command}</p>
    {:else}
      <Select.Root
        type="single"
        value={command}
        onValueChange={(next) => setCommand(next as PolicyCommand)}
      >
        <Select.Trigger id={`${id}-command`} class="font-mono" data-testid="policy-command"
          >{command}</Select.Trigger
        >
        <Select.Content>
          {#each commands as option (option)}<Select.Item
              value={option}
              label={option}
              class="font-mono"
            />{/each}
        </Select.Content>
      </Select.Root>
    {/if}
    <span class="text-xs text-text-secondary">{COMMAND_HINT[command]()}</span>
  </div>

  <fieldset class="grid gap-1">
    <legend class="mb-1 text-sm font-medium">{m.policy_mode()}</legend>
    {#if locked}
      <p class="text-sm">
        {mode === "RESTRICTIVE"
          ? m.table_page_policy_restrictive()
          : m.table_page_policy_permissive()}
      </p>
    {:else}
      <RadioGroup.Root
        value={mode}
        onValueChange={(next) => onchange({ ...value, mode: next as PolicyMode })}
        class="grid gap-2"
      >
        {#each modes as option (option)}
          <div class="flex items-start gap-2">
            <RadioGroup.Item value={option} id={`${id}-mode-${option}`} />
            <div class="grid gap-0.5">
              <Label for={`${id}-mode-${option}`}
                >{option === "RESTRICTIVE"
                  ? m.table_page_policy_restrictive()
                  : m.table_page_policy_permissive()}</Label
              >
              <span class="text-xs text-text-secondary"
                >{option === "RESTRICTIVE"
                  ? m.policy_mode_restrictive_hint()
                  : m.policy_mode_permissive_hint()}</span
              >
            </div>
          </div>
        {/each}
      </RadioGroup.Root>
    {/if}
  </fieldset>

  <div class="grid gap-1">
    <Label for={`${id}-roles`}>{m.policy_roles()}</Label>
    <RolePicker id={`${id}-roles`} {workspaceId} {connectionId} multiple bind:value={roles.value} />
  </div>

  {#if sides.using}
    <ExpressionBuilder
      side="using"
      label={m.table_page_policy_using()}
      hint={m.policy_using_hint()}
      value={(value.using as PolicyExpression | null | undefined) ?? null}
      {columns}
      {capabilities}
      {problems}
      onchange={(next) => setSide("using", next)}
    />
  {/if}
  {#if sides.withCheck}
    <ExpressionBuilder
      side="with_check"
      label={m.table_page_policy_with_check()}
      hint={m.policy_with_check_hint()}
      value={(value.with_check as PolicyExpression | null | undefined) ?? null}
      {columns}
      {capabilities}
      {problems}
      onchange={(next) => setSide("with_check", next)}
    />
  {/if}
</div>
