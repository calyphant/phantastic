<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    activateSeries,
    browserClient,
    isApiError,
    migrationRefusal,
    newIdempotencyKey,
    workspace,
    type GovernancePolicyResponse,
    type MigrationSeriesActivateResponse,
    type MigrationSeriesResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { canActivateSeries } from "#lib/domain/migrations/roles.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { createBranchTree, invalidateBranchTree } from "./tree.svelte.ts";

  // The branch switcher (Phase 6 task 57, D23): one tree read, in the server's order, with the
  // active branch always visible beside it. Inactive branches are dimmed in the list. Make active
  // is offered only when `canActivateSeries` allows it, and only after a confirm dialog that says
  // everyone's new migrations will join the branch; the answer's `pending_count` and `warnings`
  // are shown after, and the tree is re-read so the switcher and the pages agree.

  let {
    workspaceId,
    connectionId,
    role,
    policy,
    onActivated,
    onSelect,
  }: {
    workspaceId: string;
    connectionId: string;
    role: WorkspaceRole | null;
    /** `undefined` while the policy is still loading: Make active stays hidden until known. */
    policy: GovernancePolicyResponse | null | undefined;
    /** After a successful activation, so the page re-reads what the switch changed. */
    onActivated?: (answer: MigrationSeriesActivateResponse) => void;
    /** When a branch is picked, for a page that views that branch (the Schema section). */
    onSelect?: (seriesId: string) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const tree = createBranchTree(() => ({ workspaceId, connectionId }));

  const items = $derived(tree.data?.items ?? []);
  const active = $derived(items.find((item) => item.id === tree.data?.active_series_id) ?? null);
  let pickedId = $state<string | null>(null);
  const selectedId = $derived(pickedId ?? active?.id ?? null);
  const selected = $derived(items.find((item) => item.id === selectedId) ?? null);
  const canActivate = $derived(canActivateSeries(role, policy));
  const showMakeActive = $derived(
    selected !== null && active !== null && selected.id !== active.id && canActivate === true
  );

  let confirming = $state(false);
  let error = $state<string | null>(null);
  let result = $state<MigrationSeriesActivateResponse | null>(null);

  const activate = createIntentMutation(
    (vars: { seriesId: string }, intent) =>
      activateSeries(
        browserClient(scope),
        connectionId,
        vars.seriesId,
        intent.idempotencyKey ?? newIdempotencyKey()
      ),
    {
      idempotent: true,
      onSuccess: (answer) => {
        result = answer;
        void invalidateBranchTree(queryClient, scope, connectionId);
      },
    }
  );

  const statusLabel = (series: MigrationSeriesResponse): string =>
    series.status === "archived"
      ? m.branches_status_archived()
      : series.status === "merged"
        ? m.branches_status_merged()
        : series.status === "abandoned"
          ? m.branches_status_abandoned()
          : m.branches_status_active();

  function pick(next: string) {
    pickedId = next;
    onSelect?.(next);
  }

  // The dialog's own open-change: closing with a saved activation reports it, so the page
  // re-reads what the switch changed; closing mid-flight is refused.
  function onOpenChange(next: boolean) {
    if (!next && activate.pending) return;
    confirming = next;
    if (!next) {
      error = null;
      const answer = result;
      result = null;
      if (answer) onActivated?.(answer);
    }
  }

  async function confirm() {
    if (!selected || activate.pending) return;
    error = null;
    try {
      await activate.submit({ seriesId: selected.id });
    } catch (failure) {
      // A 409 is another schema operation running; anything else is worded by its code.
      if (isApiError(failure) && failure.status === 409) {
        error = m.branches_switcher_busy();
      } else {
        const refusal = migrationRefusal(failure);
        error =
          refusal?.message ??
          errorText(presentError(failure, {}, { operation: "mutation", fields: [] }));
      }
    }
  }
</script>

<div class="flex flex-wrap items-center gap-2" data-testid="branch-switcher">
  {#if tree.status === "error"}
    <p class="text-sm text-destructive" data-testid="branch-switcher-error">
      {m.branches_switcher_failed()}
    </p>
  {:else}
    <Select.Root
      type="single"
      value={selectedId ?? undefined}
      onValueChange={pick}
      disabled={tree.status !== "success"}
    >
      <Select.Trigger
        class="w-56"
        aria-label={m.branches_switcher_label()}
        data-testid="branch-switcher-select"
      >
        {selected?.name ?? m.branches_switcher_label()}
      </Select.Trigger>
      <Select.Content>
        {#each items as item (item.id)}
          <Select.Item
            value={item.id}
            label={item.name}
            class={item.status !== "active" ? "opacity-50" : undefined}
            data-testid="branch-switcher-option-{item.id}"
          >
            <span class="flex items-center gap-2">
              <span>{item.name}</span>
              <span class="text-xs text-text-secondary">
                {item.id === active?.id ? m.branches_status_active() : statusLabel(item)}
              </span>
            </span>
          </Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
    {#if active}
      <span class="text-sm text-text-secondary" data-testid="branch-switcher-active">
        {m.branches_switcher_active({ name: active.name })}
      </span>
    {/if}
    {#if showMakeActive && selected}
      <Button
        variant="outline"
        size="sm"
        onclick={() => (confirming = true)}
        data-testid="branch-switcher-make-active"
      >
        {m.branches_switcher_make_active()}
      </Button>
    {/if}
  {/if}
</div>

<Dialog.Root bind:open={() => confirming, onOpenChange}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>
        {selected ? m.branches_switcher_confirm_title({ name: selected.name }) : ""}
      </Dialog.Title>
      <Dialog.Description>
        {selected ? m.branches_switcher_confirm_text({ name: selected.name }) : ""}
      </Dialog.Description>
    </Dialog.Header>
    {#if result && selected}
      <div class="grid gap-2" data-testid="branch-switcher-result">
        <p class="text-sm">{m.branches_switcher_activated({ name: result.new_series.name })}</p>
        <p class="text-sm text-text-secondary">
          {m.branches_switcher_pending({
            name: result.new_series.name,
            count: result.pending_count,
          })}
        </p>
        {#if result.warnings?.length}
          <div>
            <p class="text-sm font-medium">{m.branches_switcher_warnings()}</p>
            <ul class="list-disc pl-5 text-sm text-text-secondary">
              {#each result.warnings as warning (warning)}
                <li>{warning}</li>
              {/each}
            </ul>
          </div>
        {/if}
        <Dialog.Footer>
          <Button onclick={() => onOpenChange(false)} data-testid="branch-switcher-done">
            {m.branches_switcher_done()}
          </Button>
        </Dialog.Footer>
      </div>
    {:else}
      {#if error}
        <Alert.Root variant="destructive" data-testid="branch-switcher-activate-error">
          <Alert.Title>{m.branches_switcher_failed()}</Alert.Title>
          <Alert.Description>{error}</Alert.Description>
        </Alert.Root>
      {/if}
      {#if activate.pending}
        <p role="status" class="text-sm text-text-secondary" data-testid="branch-switcher-locked">
          {m.confirm_cannot_stop()}
        </p>
      {/if}
      <Dialog.Footer>
        <Button
          onclick={confirm}
          disabled={activate.pending}
          aria-busy={activate.pending}
          data-testid="branch-switcher-confirm"
        >
          {m.branches_switcher_make_active()}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
