<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    browserClient,
    createSeries,
    isApiError,
    migrationRefusal,
    newIdempotencyKey,
    workspace,
    type GovernancePolicyResponse,
    type MigrationSeriesResponse,
    type MigrationSeriesTreeResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { canActivateSeries } from "#lib/domain/migrations/roles.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { invalidateBranchTree } from "./tree.svelte.ts";

  // New branch (Phase 6 task 60): name, description, fork point defaulting to the active
  // head, Copy pending changes, Make active now. The same policy list that decides whether an
  // editor may make a branch active decides whether one may create a branch, so the two paths
  // always agree (migrations doc, activate route). A duplicate name is refused by the server
  // with `SERIES_NAME_NOT_UNIQUE`, shown on the name field.

  let {
    workspaceId,
    connectionId,
    tree,
    role,
    policy,
    onCreated,
  }: {
    workspaceId: string;
    connectionId: string;
    /** `null` while the tree is still loading: the trigger stays disabled until it is read. */
    tree: MigrationSeriesTreeResponse | null;
    role: WorkspaceRole | null;
    /** `undefined` while the policy is still loading: the trigger stays hidden until known. */
    policy: GovernancePolicyResponse | null | undefined;
    /** After a successful create, so the page can open the new branch. */
    onCreated?: (created: MigrationSeriesResponse) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const id = $props.id();
  const canCreate = $derived(canActivateSeries(role, policy));
  const active = $derived(
    tree
      ? (tree.items.find((item) => item.id === tree.active_series_id) ?? tree.items[0] ?? null)
      : null
  );
  const forkOptions = $derived(active?.migrations ?? []);
  /** The active head, or the active branch's last migration when it has no head. */
  const defaultFork = $derived(active?.head_migration?.id ?? forkOptions.at(-1)?.id ?? null);

  let open = $state(false);
  let name = $state("");
  let description = $state("");
  let forkId = $state<string | null>(null);
  let copyPending = $state(false);
  let makeActive = $state(false);
  let nameError = $state<string | null>(null);
  let error = $state<string | null>(null);
  let touched = $state(false);

  const nameValid = $derived(name.trim().length >= 1 && name.trim().length <= 120);
  const forkLabel = $derived.by(() => {
    const chosen = forkOptions.find((migration) => migration.id === forkId);
    return chosen ? `${chosen.label} · ${chosen.version}` : "";
  });

  function reset() {
    name = "";
    description = "";
    forkId = defaultFork;
    copyPending = false;
    makeActive = false;
    nameError = null;
    error = null;
    touched = false;
  }

  const create = createIntentMutation(
    (_vars: void, intent) =>
      createSeries(browserClient(scope), connectionId, {
        name: name.trim(),
        description: description.trim() || undefined,
        base_migration_id: forkId ?? undefined,
        copy_pending_changes: copyPending,
        activate: makeActive,
        idempotency_key: intent.idempotencyKey ?? newIdempotencyKey(),
      }),
    {
      idempotent: true,
      onSuccess: (created) => {
        void invalidateBranchTree(queryClient, scope, connectionId);
        onCreated?.(created);
        open = false;
        reset();
      },
    }
  );

  async function submit() {
    touched = true;
    nameError = null;
    error = null;
    if (!nameValid) {
      nameError = m.branches_new_name_invalid();
      return;
    }
    try {
      await create.submit(undefined);
    } catch (failure) {
      if (isApiError(failure) && failure.status === 409) {
        nameError = migrationRefusal(failure)?.message ?? m.branches_new_failed();
      } else {
        error =
          migrationRefusal(failure)?.message ??
          errorText(presentError(failure, {}, { operation: "mutation", fields: [] }));
      }
    }
  }
</script>

{#if canCreate}
  <Button
    size="sm"
    disabled={!tree}
    onclick={() => {
      reset();
      open = true;
    }}
    data-testid="branches-new"
  >
    {m.branches_new()}
  </Button>
{/if}

<Dialog.Root bind:open={() => open, (next) => (open = next)}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.branches_new_title()}</Dialog.Title>
    </Dialog.Header>
    <div class="grid gap-4">
      <div class="grid gap-2">
        <Label for={`${id}-name`}>{m.branches_panel_name()}</Label>
        <Input
          id={`${id}-name`}
          bind:value={() => name, (next) => (name = next)}
          aria-invalid={nameError !== null || (touched && !nameValid) ? true : undefined}
          aria-describedby={`${id}-name-hint`}
          maxlength={120}
          data-testid="new-branch-name"
        />
        <p id={`${id}-name-hint`} class="text-xs text-text-secondary">
          {m.branches_panel_name_hint()}
        </p>
        {#if nameError}
          <p class="text-sm text-destructive" role="alert" data-testid="new-branch-name-error">
            {nameError}
          </p>
        {/if}
      </div>
      <div class="grid gap-2">
        <Label for={`${id}-description`}>{m.branches_panel_description()}</Label>
        <Textarea
          id={`${id}-description`}
          bind:value={() => description, (next) => (description = next)}
          maxlength={4000}
          data-testid="new-branch-description"
        />
      </div>
      <div class="grid gap-2">
        <Label for={`${id}-fork`}>{m.branches_new_fork()}</Label>
        <Select.Root
          type="single"
          bind:value={() => forkId ?? "", (next) => (forkId = next || null)}
        >
          <Select.Trigger
            id={`${id}-fork`}
            class="w-full"
            disabled={forkOptions.length === 0}
            data-testid="new-branch-fork"
          >
            {forkOptions.length === 0 ? m.branches_new_fork_none() : forkLabel}
          </Select.Trigger>
          <Select.Content>
            {#each forkOptions as migration (migration.id)}
              <Select.Item value={migration.id} label={migration.label}>
                {migration.label} · {migration.version}
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
      <div class="flex items-center justify-between gap-2">
        <div class="grid gap-1">
          <Label for={`${id}-copy`}>{m.branches_new_copy()}</Label>
          <p class="text-xs text-text-secondary">{m.branches_new_copy_hint()}</p>
        </div>
        <Switch
          id={`${id}-copy`}
          checked={copyPending}
          onCheckedChange={(next) => (copyPending = next)}
          data-testid="new-branch-copy"
        />
      </div>
      <div class="flex items-center justify-between gap-2">
        <div class="grid gap-1">
          <Label for={`${id}-activate`}>{m.branches_new_activate()}</Label>
          <p class="text-xs text-text-secondary">{m.branches_new_activate_hint()}</p>
        </div>
        <Switch
          id={`${id}-activate`}
          checked={makeActive}
          onCheckedChange={(next) => (makeActive = next)}
          data-testid="new-branch-activate"
        />
      </div>
      {#if error}
        <p class="text-sm text-destructive" role="alert" data-testid="new-branch-error">{error}</p>
      {/if}
    </div>
    <Dialog.Footer>
      <Button
        onclick={() => void submit()}
        disabled={create.pending || (touched && !nameValid)}
        data-testid="new-branch-create"
      >
        {m.branches_new_create()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
