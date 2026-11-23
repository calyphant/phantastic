<script lang="ts">
  import type { WorkspaceRole } from "#lib/api/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { roleName } from "#lib/domain/access/can.ts";

  // A choice of roles. The caller passes only what the actor may hand out: `rolesBelow(myRole)`
  // (D4), so no list here can offer the actor's own role or a higher one.

  let {
    value = $bindable(),
    roles,
    id,
    label,
    disabled = false,
  }: {
    value: WorkspaceRole | undefined;
    roles: readonly WorkspaceRole[];
    id: string;
    /** The accessible name, when no visible `<Label for>` names the trigger. */
    label?: string;
    disabled?: boolean;
  } = $props();
</script>

<Select.Root
  type="single"
  bind:value={() => value ?? "", (next) => (value = next ? (next as WorkspaceRole) : undefined)}
  {disabled}
>
  <Select.Trigger {id} class="w-full" aria-label={label}>
    {value ? roleName(value) : ""}
  </Select.Trigger>
  <Select.Content>
    {#each roles as role (role)}
      <Select.Item value={role} label={roleName(role)}>{roleName(role)}</Select.Item>
    {/each}
  </Select.Content>
</Select.Root>
