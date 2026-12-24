<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    browserClient,
    deleteEnvironment,
    workspace,
    type ConnectionResponse,
    type MigrationEnvironmentListResponse,
    type MigrationEnvironmentResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import EnvironmentEditor from "./EnvironmentEditor.svelte";
  import { invalidateEnvironments } from "./environments.svelte.ts";

  // The environments list (Phase 6 task 64, D28): the workspace's environments in the order
  // returned (promotion order, then name — never re-sorted here), with the kind as a word, the
  // connection it promotes to, and the two governance flags as words, never colour alone (C29).
  // Admins create, rename and delete; viewers read. Delete is immediate and hard, so its dialog
  // says promotion runs keep the id for audit only.

  type Kind = NonNullable<MigrationEnvironmentResponse["kind"]>;

  let {
    workspaceId,
    role,
    environments,
    connections,
  }: {
    workspaceId: string;
    role: WorkspaceRole | null;
    environments: MigrationEnvironmentListResponse;
    connections: Pick<ConnectionResponse, "id" | "name">[];
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const isAdmin = $derived(role === "owner" || role === "admin");
  const connectionName = (id: string) =>
    connections.find((item) => item.id === id)?.name ?? m.environments_unknown_connection();
  const kindLabel = (value: Kind) =>
    value === "development"
      ? m.environments_kind_development()
      : value === "staging"
        ? m.environments_kind_staging()
        : value === "production"
          ? m.environments_kind_production()
          : m.environments_kind_custom();

  let notice = $state<string | null>(null);
  let error = $state<string | null>(null);
  let deleting = $state<MigrationEnvironmentResponse | null>(null);

  const remove = createIntentMutation(() => deleteEnvironment(browserClient(scope), deleting!.id), {
    idempotent: false,
    onSuccess: () => {
      notice = m.environments_deleted();
      void invalidateEnvironments(queryClient, scope);
      deleting = null;
    },
  });

  async function confirmDelete() {
    error = null;
    try {
      await remove.submit(undefined);
    } catch (failure) {
      error =
        errorText(presentError(failure, {}, { operation: "mutation", fields: [] })) ||
        m.environments_delete_failed();
    }
  }
</script>

<div class="grid gap-4" data-testid="environments-page">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div>
      <h2 class="text-lg font-semibold">{m.environments_title()}</h2>
      <p class="text-sm text-text-secondary">{m.environments_lead()}</p>
    </div>
    {#if isAdmin}
      <EnvironmentEditor
        {workspaceId}
        {connections}
        onSaved={(saved) => {
          notice = environments.items.some((item) => item.id === saved.id)
            ? m.environments_saved()
            : m.environments_created();
        }}
      />
    {/if}
  </div>

  {#if notice}
    <p class="text-sm text-text-secondary" role="status" data-testid="environments-notice">
      {notice}
    </p>
  {/if}
  {#if error}
    <Alert.Root variant="destructive" data-testid="environments-error">
      <Alert.Title>{m.environments_delete_failed()}</Alert.Title>
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if environments.items.length === 0}
    <div class="grid gap-1 rounded-md border bg-surface p-4" data-testid="environments-empty">
      <p class="text-sm font-medium">{m.environments_empty()}</p>
      <p class="text-sm text-text-secondary">{m.environments_empty_hint()}</p>
    </div>
  {:else}
    <ul class="grid gap-3" data-testid="environments-list">
      {#each environments.items as environment (environment.id)}
        <li
          class="grid gap-2 rounded-md border bg-surface p-4"
          data-testid={`environment-${environment.id}`}
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="grid gap-1">
              <p class="font-medium">{environment.name}</p>
              <p class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-text-secondary">
                <span>{kindLabel(environment.kind)}</span>
                <span>{connectionName(environment.connection_id)}</span>
              </p>
            </div>
            <Badge variant="secondary"
              >{m.environments_order()}: {environment.promotion_order}</Badge
            >
          </div>
          <p class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-text-secondary">
            <span>
              {environment.requires_approval
                ? m.environments_approval_required()
                : m.environments_approval_not_required()}
            </span>
            <span>
              {environment.requires_backup
                ? m.environments_backup_required()
                : m.environments_backup_not_required()}
            </span>
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              href={`/w/${workspaceId}/c/${environment.connection_id}/migrations/governance?environment_id=${environment.id}`}
              variant="outline"
              size="sm"
            >
              {m.environments_policy()}
            </Button>
            {#if isAdmin}
              <EnvironmentEditor
                {workspaceId}
                {connections}
                {environment}
                onSaved={() => {
                  notice = m.environments_saved();
                }}
              />
              <Button
                variant="destructive"
                size="sm"
                onclick={() => (deleting = environment)}
                data-testid={`environment-delete-${environment.id}`}
              >
                {m.environments_delete()}
              </Button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<Dialog.Root
  bind:open={
    () => deleting !== null,
    (next) => {
      if (!next) deleting = null;
    }
  }
>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.environments_delete_title()}</Dialog.Title>
      <Dialog.Description>
        {deleting ? m.environments_delete_text({ name: deleting.name }) : ""}
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button
        variant="destructive"
        onclick={() => void confirmDelete()}
        disabled={remove.pending}
        data-testid="environment-delete-confirm"
      >
        {m.environments_delete()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
