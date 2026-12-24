<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    browserClient,
    createEnvironment,
    isApiError,
    migrationRefusal,
    updateEnvironment,
    workspace,
    type ConnectionResponse,
    type MigrationEnvironmentResponse,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { invalidateEnvironments } from "./environments.svelte.ts";

  // One environment, created or edited (Phase 6 task 64, D28): a connection, a name (1 to 80,
  // unique in the workspace), a kind, a promotion order (0 to 10000), and the two governance
  // flags. An edit sends only the fields that changed, since the route is a partial update; the
  // connection of an environment never changes. A duplicate name is refused by the server with
  // `PROMOTION_ENVIRONMENT_CONFLICT`, shown on the name field.

  type Kind = NonNullable<MigrationEnvironmentResponse["kind"]>;
  const KINDS: Kind[] = ["development", "staging", "production", "custom"];

  let {
    workspaceId,
    connections,
    environment = null,
    onSaved,
  }: {
    workspaceId: string;
    connections: Pick<ConnectionResponse, "id" | "name">[];
    /** `null` creates; a row edits. */
    environment?: MigrationEnvironmentResponse | null;
    /** After a successful save, so the page can say so. */
    onSaved?: (saved: MigrationEnvironmentResponse) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const id = $props.id();
  const editing = $derived(environment !== null);

  let open = $state(false);
  let connectionId = $state("");
  let name = $state("");
  let kind = $state<Kind>("custom");
  let order = $state("0");
  let requiresApproval = $state(true);
  let requiresBackup = $state(false);
  let nameError = $state<string | null>(null);
  let error = $state<string | null>(null);
  let touched = $state(false);

  const kindLabel = (value: Kind) =>
    value === "development"
      ? m.environments_kind_development()
      : value === "staging"
        ? m.environments_kind_staging()
        : value === "production"
          ? m.environments_kind_production()
          : m.environments_kind_custom();
  const nameValid = $derived(name.trim().length >= 1 && name.trim().length <= 80);
  const orderNumber = $derived(order.trim() === "" ? null : Number(order));
  const orderValid = $derived(
    orderNumber !== null &&
      Number.isInteger(orderNumber) &&
      orderNumber >= 0 &&
      orderNumber <= 10000
  );
  const changed = $derived.by(() => {
    const current = environment;
    if (current === null) return true;
    return (
      name.trim() !== current.name ||
      kind !== current.kind ||
      orderNumber !== current.promotion_order ||
      requiresApproval !== current.requires_approval ||
      requiresBackup !== current.requires_backup
    );
  });

  function reset() {
    connectionId = environment?.connection_id ?? connections[0]?.id ?? "";
    name = environment?.name ?? "";
    kind = environment?.kind ?? "custom";
    order = String(environment?.promotion_order ?? 0);
    requiresApproval = environment?.requires_approval ?? true;
    requiresBackup = environment?.requires_backup ?? false;
    nameError = null;
    error = null;
    touched = false;
  }

  const save = createIntentMutation(
    () => {
      const current = environment;
      if (current !== null) {
        return updateEnvironment(browserClient(scope), current.id, {
          ...(name.trim() !== current.name ? { name: name.trim() } : {}),
          ...(kind !== current.kind ? { kind } : {}),
          ...(orderNumber !== current.promotion_order ? { promotion_order: orderNumber ?? 0 } : {}),
          ...(requiresApproval !== current.requires_approval
            ? { requires_approval: requiresApproval }
            : {}),
          ...(requiresBackup !== current.requires_backup
            ? { requires_backup: requiresBackup }
            : {}),
        });
      }
      return createEnvironment(browserClient(scope), {
        connection_id: connectionId,
        name: name.trim(),
        kind,
        promotion_order: orderNumber ?? 0,
        requires_approval: requiresApproval,
        requires_backup: requiresBackup,
      });
    },
    {
      idempotent: false,
      onSuccess: (saved) => {
        void invalidateEnvironments(queryClient, scope);
        onSaved?.(saved);
        open = false;
        reset();
      },
    }
  );

  async function submit() {
    touched = true;
    nameError = null;
    error = null;
    if (!nameValid || !orderValid || (!editing && !connectionId)) return;
    try {
      await save.submit(undefined);
    } catch (failure) {
      if (isApiError(failure) && failure.status === 409) {
        nameError = migrationRefusal(failure)?.message ?? m.environments_name_conflict();
      } else {
        error =
          migrationRefusal(failure)?.message ??
          errorText(presentError(failure, {}, { operation: "mutation", fields: [] }));
      }
    }
  }
</script>

<Button
  size="sm"
  variant={editing ? "outline" : "default"}
  disabled={!editing && connections.length === 0}
  onclick={() => {
    reset();
    open = true;
  }}
  data-testid={environment ? `environment-edit-${environment.id}` : "environments-add"}
>
  {editing ? m.environments_edit_title() : m.environments_add()}
</Button>

<Dialog.Root bind:open={() => open, (next) => (open = next)}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>
        {editing ? m.environments_edit_title() : m.environments_create_title()}
      </Dialog.Title>
    </Dialog.Header>
    <div class="grid gap-4">
      {#if !editing}
        <div class="grid gap-2">
          <Label for={`${id}-connection`}>{m.environments_connection()}</Label>
          <Select.Root
            type="single"
            bind:value={() => connectionId, (next) => (connectionId = next)}
          >
            <Select.Trigger
              id={`${id}-connection`}
              class="w-full"
              data-testid="environment-connection"
            >
              {connections.find((item) => item.id === connectionId)?.name ?? ""}
            </Select.Trigger>
            <Select.Content>
              {#each connections as connection (connection.id)}
                <Select.Item value={connection.id} label={connection.name}>
                  {connection.name}
                </Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
          <p class="text-xs text-text-secondary">{m.environments_connection_hint()}</p>
        </div>
      {/if}
      <div class="grid gap-2">
        <Label for={`${id}-name`}>{m.environments_name()}</Label>
        <Input
          id={`${id}-name`}
          bind:value={() => name, (next) => (name = next)}
          aria-invalid={nameError !== null || (touched && !nameValid) ? true : undefined}
          aria-describedby={`${id}-name-hint`}
          maxlength={80}
          data-testid="environment-name"
        />
        <p id={`${id}-name-hint`} class="text-xs text-text-secondary">
          {m.environments_name_hint()}
        </p>
        {#if nameError}
          <p class="text-sm text-destructive" role="alert" data-testid="environment-name-error">
            {nameError}
          </p>
        {/if}
      </div>
      <div class="grid gap-2">
        <Label for={`${id}-kind`}>{m.environments_kind()}</Label>
        <Select.Root type="single" bind:value={() => kind, (next) => (kind = next as Kind)}>
          <Select.Trigger id={`${id}-kind`} class="w-full" data-testid="environment-kind">
            {kindLabel(kind)}
          </Select.Trigger>
          <Select.Content>
            {#each KINDS as option (option)}
              <Select.Item value={option} label={kindLabel(option)}>
                {kindLabel(option)}
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
      <div class="grid gap-2">
        <Label for={`${id}-order`}>{m.environments_order()}</Label>
        <Input
          id={`${id}-order`}
          inputmode="numeric"
          bind:value={() => order, (next) => (order = next)}
          aria-invalid={touched && !orderValid ? true : undefined}
          aria-describedby={`${id}-order-hint`}
          data-testid="environment-order"
        />
        <p id={`${id}-order-hint`} class="text-xs text-text-secondary">
          {m.environments_order_hint()}
        </p>
      </div>
      <div class="flex items-center justify-between gap-2">
        <div class="grid gap-1">
          <Label for={`${id}-approval`}>{m.environments_requires_approval()}</Label>
          <p class="text-xs text-text-secondary">{m.environments_requires_approval_hint()}</p>
        </div>
        <Switch
          id={`${id}-approval`}
          checked={requiresApproval}
          onCheckedChange={(next) => (requiresApproval = next)}
          data-testid="environment-requires-approval"
        />
      </div>
      <div class="flex items-center justify-between gap-2">
        <div class="grid gap-1">
          <Label for={`${id}-backup`}>{m.environments_requires_backup()}</Label>
          <p class="text-xs text-text-secondary">{m.environments_requires_backup_hint()}</p>
        </div>
        <Switch
          id={`${id}-backup`}
          checked={requiresBackup}
          onCheckedChange={(next) => (requiresBackup = next)}
          data-testid="environment-requires-backup"
        />
      </div>
      {#if error}
        <p class="text-sm text-destructive" role="alert" data-testid="environment-error">
          {error}
        </p>
      {/if}
    </div>
    <Dialog.Footer>
      <Button
        onclick={() => void submit()}
        disabled={save.pending || (touched && (!nameValid || !orderValid)) || !changed}
        data-testid="environment-save"
      >
        {m.environments_save()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
