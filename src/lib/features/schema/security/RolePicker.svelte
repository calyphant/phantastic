<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import XIcon from "@lucide/svelte/icons/x";
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, listRoles, workspace, type RoleInfo } from "#lib/api/index.ts";
  import Combobox, { type ComboboxItem } from "#lib/components/combobox/Combobox.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";

  // Pick database roles (Phase 5 task 57, D20, D21), from `GET /schema/{id}/roles` read when the
  // picker mounts. Each role says what it is in text: the connection's own role, Login, Superuser,
  // Bypasses RLS. A data-API role (`anon`, `authenticated`) warns that the table is exposed
  // through the public API. In multiple mode an empty choice means everyone (PUBLIC).

  let {
    workspaceId,
    connectionId,
    value = $bindable(),
    multiple = false,
    onchange,
    id,
    error,
  }: {
    workspaceId: string;
    connectionId: string;
    value: string[];
    multiple?: boolean;
    onchange?: () => void;
    id: string;
    /** A refusal that names this field, such as a role dropped since the list was read. */
    error?: string | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.roles(scope, connectionId),
    queryFn: ({ signal }) => listRoles(browserClient(scope), connectionId, signal),
  }));
  const byName = $derived(new Map((query.data?.roles ?? []).map((r) => [r.name, r])));

  const describe = (role: RoleInfo): string => {
    const parts: string[] = [];
    if (role.is_current) parts.push(m.schema_edit_role_current());
    if (role.can_login) parts.push(m.schema_edit_role_login());
    if (role.is_superuser) parts.push(m.schema_edit_role_superuser());
    if (role.bypasses_rls) parts.push(m.schema_edit_role_bypasses_rls());
    if (role.is_data_api_role) parts.push(m.schema_edit_role_data_api());
    return parts.join(" · ");
  };

  const items = $derived<ComboboxItem[]>(
    (query.data?.roles ?? [])
      .filter((role) => !multiple || !value.includes(role.name))
      .map((role) => {
        const hint = describe(role);
        return hint
          ? { value: role.name, label: role.name, hint }
          : { value: role.name, label: role.name };
      })
  );
  const exposed = $derived(value.filter((name) => byName.get(name)?.is_data_api_role));
  // Without the roles, whether a chosen one is a data-API role is unknown, not "no" (C43).
  const exposureUnknown = $derived(!query.data && value.length > 0);

  function choose(name: string) {
    value = multiple ? [...value, name] : [name];
    onchange?.();
  }
  function remove(name: string) {
    value = value.filter((v) => v !== name);
    onchange?.();
  }

  /** Read the roles again, as when the server says a chosen one no longer exists. */
  export function refresh() {
    void query.refetch();
  }
</script>

<div class="grid gap-2">
  <Combobox
    {items}
    {id}
    value={multiple ? undefined : (value[0] ?? undefined)}
    label={multiple ? m.schema_edit_roles_label() : m.schema_edit_role_label()}
    placeholder={m.schema_edit_role_placeholder()}
    onValueChange={choose}
  />
  {#if multiple}
    <ul
      class="flex flex-wrap gap-1"
      aria-label={m.schema_edit_roles_label()}
      data-testid="roles-chosen"
    >
      {#if value.length === 0}
        <li class="text-xs text-text-secondary">{m.schema_edit_role_everyone()}</li>
      {/if}
      {#each value as name (name)}
        <li>
          <Badge variant="outline" class="gap-1 font-mono">
            {name}
            <button
              type="button"
              class="rounded hover:bg-muted"
              aria-label={m.schema_edit_role_remove({ role: name })}
              onclick={() => remove(name)}><XIcon class="size-3" aria-hidden="true" /></button
            >
          </Badge>
        </li>
      {/each}
    </ul>
  {/if}
  <ReadStatus {query} what={m.schema_read_roles()} testid="roles-read" />
  {#if exposureUnknown}
    <p class="text-xs text-text-secondary" data-testid="data-api-unknown">
      {m.schema_edit_role_data_api_unknown()}
    </p>
  {/if}
  {#if exposed.length > 0}
    <p class="flex items-start gap-1 text-xs text-warning" data-testid="data-api-warning">
      <TriangleAlertIcon class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span class="text-foreground">{exposed.join(", ")}: {m.schema_edit_role_data_api()}</span>
    </p>
  {/if}
  {#if error}<p class="text-xs text-destructive" data-testid="role-error">{error}</p>{/if}
</div>
