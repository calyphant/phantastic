<script lang="ts">
  import { untrack } from "svelte";
  import { useQueryClient } from "@tanstack/svelte-query";
  import {
    activateSeries,
    archiveSeries,
    browserClient,
    deleteSeries,
    isApiError,
    migrationRefusal,
    newIdempotencyKey,
    restoreSeries,
    simulateSeries,
    updateSeries,
    workspace,
    type GovernancePolicyResponse,
    type MigrationSeriesActivateResponse,
    type MigrationSeriesResponse,
    type MigrationSeriesTreeResponse,
    type SeriesSimulationResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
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
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { invalidateBranchTree } from "./tree.svelte.ts";

  // One branch's panel (Phase 6 task 59, D26): fork point, counts, conflict and approval
  // summaries, Simulate, Compare with…, Promote…, Make active, rename and description, retention
  // hold, Archive or Restore, Delete. Simulate reads `projection_confidence` as the server sends
  // it and never claims more than the answer allows. Promote… is an entry point only: the
  // promotion flow itself is task 66, and the dialog says so instead of pretending to run.
  // Delete is disabled for the active branch and one with applied migrations; the server answers
  // the rest, such as `SERIES_HAS_CHILD_BRANCHES`.

  const COMPARE_ROUTE = "/w/[workspaceId]/c/[connectionId]/migrations/branches/compare";

  let {
    workspaceId,
    connectionId,
    series,
    tree,
    role,
    policy,
    onChanged,
    onDeleted,
    onClose,
  }: {
    workspaceId: string;
    connectionId: string;
    series: MigrationSeriesResponse;
    tree: MigrationSeriesTreeResponse;
    role: WorkspaceRole | null;
    /** `undefined` while the policy is still loading: Make active stays hidden until known. */
    policy: GovernancePolicyResponse | null | undefined;
    /** After a mutation changed the branch, so the page re-reads the tree. */
    onChanged?: (updated: MigrationSeriesResponse) => void;
    /** After a successful delete, so the page clears the selection. */
    onDeleted?: () => void;
    /** Close the panel. */
    onClose?: () => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const id = $props.id();
  const isAdmin = $derived(role === "owner" || role === "admin");
  const canActivate = $derived(canActivateSeries(role, policy));
  const canDelete = $derived(!series.is_active && (series.applied_count ?? 0) === 0);
  const others = $derived(tree.items.filter((item) => item.id !== series.id));

  const fork = $derived(
    series.base_migration_id
      ? (tree.items
          .flatMap((item) => item.migrations ?? [])
          .find((migration) => migration.id === series.base_migration_id) ?? null)
      : null
  );

  // svelte-ignore state_referenced_locally
  let name = $state(series.name);
  // svelte-ignore state_referenced_locally
  let description = $state(series.description ?? "");
  // svelte-ignore state_referenced_locally
  let hold = $state(series.retention_hold);
  // A fresh read reseeds the draft without dropping the person's edits (D20, PolicyForm's
  // shape): the reseed is untracked, so writing the draft back cannot re-trigger this effect.
  // svelte-ignore state_referenced_locally
  let seededFrom = $state(series);
  $effect(() => {
    const next = series;
    untrack(() => {
      if (
        next !== seededFrom &&
        name === seededFrom.name &&
        description === (seededFrom.description ?? "") &&
        hold === seededFrom.retention_hold
      ) {
        name = next.name;
        description = next.description ?? "";
        hold = next.retention_hold;
      }
      seededFrom = next;
    });
  });
  const nameValid = $derived(name.trim().length >= 1 && name.trim().length <= 120);
  const renameChanged = $derived(
    name.trim() !== series.name || description.trim() !== (series.description ?? "")
  );

  // svelte-ignore state_referenced_locally
  let targetId = $state<string | null>(others[0]?.id ?? null);
  const compareHref = $derived(
    targetId
      ? `${pathOf(COMPARE_ROUTE, { workspaceId, connectionId })}?source=${encodeURIComponent(series.id)}&target=${encodeURIComponent(targetId)}`
      : null
  );

  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let simulation = $state<SeriesSimulationResponse | null>(null);
  let activation = $state<MigrationSeriesActivateResponse | null>(null);
  let confirmingDelete = $state(false);
  let confirmingActivate = $state(false);
  let promoting = $state(false);

  const fail = (failure: unknown): string => {
    if (isApiError(failure) && failure.status === 409) {
      return migrationRefusal(failure)?.message ?? m.branches_panel_failed();
    }
    const refusal = migrationRefusal(failure);
    return (
      refusal?.message ??
      errorText(presentError(failure, {}, { operation: "mutation", fields: [] }))
    );
  };

  const afterChange = (updated: MigrationSeriesResponse) => {
    void invalidateBranchTree(queryClient, scope, connectionId);
    onChanged?.(updated);
  };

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
        activation = answer;
        void invalidateBranchTree(queryClient, scope, connectionId);
        afterChange(answer.new_series);
      },
    }
  );

  const update = createIntentMutation(
    (vars: { name?: string; description?: string; retention_hold?: boolean }, intent) =>
      updateSeries(browserClient(scope), connectionId, series.id, {
        ...vars,
        idempotency_key: intent.idempotencyKey ?? newIdempotencyKey(),
      }),
    {
      idempotent: true,
      onSuccess: (updated) => {
        notice = m.branches_panel_saved();
        afterChange(updated);
      },
    }
  );

  const archive = createIntentMutation(
    (_vars: void, intent) =>
      archiveSeries(
        browserClient(scope),
        connectionId,
        series.id,
        intent.idempotencyKey ?? newIdempotencyKey()
      ),
    {
      idempotent: true,
      onSuccess: (updated) => {
        notice = m.branches_panel_archived();
        afterChange(updated);
      },
    }
  );

  const restore = createIntentMutation(
    (_vars: void, intent) =>
      restoreSeries(
        browserClient(scope),
        connectionId,
        series.id,
        intent.idempotencyKey ?? newIdempotencyKey()
      ),
    {
      idempotent: true,
      onSuccess: (updated) => {
        notice = m.branches_panel_restored();
        afterChange(updated);
      },
    }
  );

  const remove = createIntentMutation(
    () => deleteSeries(browserClient(scope), connectionId, series.id),
    {
      idempotent: false,
      onSuccess: () => {
        notice = m.branches_panel_deleted();
        void invalidateBranchTree(queryClient, scope, connectionId);
        onDeleted?.();
      },
    }
  );

  const simulate = createIntentMutation(
    () => simulateSeries(browserClient(scope), connectionId, series.id, {}),
    {
      idempotent: false,
      onSuccess: (answer) => {
        simulation = answer;
      },
    }
  );

  // One submission at a time per mutation (C49): the intent mutation already guards the flight;
  // this only clears the last outcome and words the failure.
  async function run(submit: () => Promise<unknown>) {
    error = null;
    notice = null;
    try {
      await submit();
    } catch (failure) {
      error = fail(failure);
    }
  }

  // The retention toggle flips at once and flips back when the save fails, so it never shows a
  // hold the server refused.
  function toggleRetention(next: boolean) {
    const previous = hold;
    hold = next;
    error = null;
    update
      .submit({ retention_hold: next })
      .then(() => {
        notice = m.branches_panel_saved();
      })
      .catch((failure: unknown) => {
        hold = previous;
        error = fail(failure);
      });
  }

  const confidenceText = $derived(
    simulation === null
      ? null
      : simulation.projection_confidence === "complete"
        ? m.branches_panel_confidence_complete()
        : simulation.projection_confidence === "partial"
          ? m.branches_panel_confidence_partial()
          : m.branches_panel_confidence_unsupported()
  );
</script>

<article class="grid gap-4 rounded-md border bg-surface p-4" data-testid="branch-panel">
  <div class="flex items-start justify-between gap-2">
    <div class="grid gap-1">
      <h2 class="text-base font-semibold">{series.name}</h2>
      <Badge variant={series.is_active ? "default" : "secondary"}>
        {series.status === "archived"
          ? m.branches_status_archived()
          : series.status === "merged"
            ? m.branches_status_merged()
            : series.status === "abandoned"
              ? m.branches_status_abandoned()
              : m.branches_status_active()}
      </Badge>
    </div>
    {#if onClose}
      <Button variant="ghost" size="sm" onclick={onClose} data-testid="branch-panel-close">
        {m.branches_panel_close()}
      </Button>
    {/if}
  </div>

  {#if series.description}
    <p class="text-sm text-text-secondary">{series.description}</p>
  {/if}

  <dl class="grid gap-1 text-sm" data-testid="branch-panel-facts">
    <div class="flex justify-between gap-2">
      <dt class="text-text-secondary">{m.branches_panel_fork_label()}</dt>
      <dd>
        {#if fork}
          {m.branches_panel_fork({ label: `${fork.label} · ${fork.version}` })}
        {:else}
          {m.branches_panel_fork_none()}
        {/if}
      </dd>
    </div>
    <div class="flex justify-between gap-2">
      <dt class="text-text-secondary">{m.branches_panel_counts_label()}</dt>
      <dd>
        {m.branches_count_pending({ count: series.pending_count ?? 0 })}, {m.branches_count_applied(
          { count: series.applied_count ?? 0 }
        )}, {m.branches_count_failed({ count: series.failed_count ?? 0 })}
      </dd>
    </div>
    <div class="flex justify-between gap-2">
      <dt class="text-text-secondary">{m.branches_panel_conflicts_label()}</dt>
      <dd>
        {#if series.conflict_summary.has_conflicts}
          {m.branches_panel_conflicts({ count: series.conflict_summary.count })}: {series.conflict_summary.codes.join(
            ", "
          )}
        {:else}
          {m.branches_panel_conflicts_none()}
        {/if}
      </dd>
    </div>
    <div class="flex justify-between gap-2">
      <dt class="text-text-secondary">{m.branches_panel_approvals_label()}</dt>
      <dd>
        {#if series.approval_summary.pending_count > 0}
          {m.branches_panel_approvals({ count: series.approval_summary.pending_count })}
        {:else}
          {m.branches_panel_approvals_none()}
        {/if}
      </dd>
    </div>
  </dl>

  {#if error}
    <Alert.Root variant="destructive" data-testid="branch-panel-error">
      <Alert.Title>{m.branches_panel_failed()}</Alert.Title>
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}
  {#if notice}
    <p class="text-sm text-text-secondary" role="status" data-testid="branch-panel-notice">
      {notice}
    </p>
  {/if}

  <section class="grid gap-2" aria-label={m.branches_panel_simulate()}>
    <Button
      variant="outline"
      size="sm"
      onclick={() => void run(() => simulate.submit(undefined))}
      disabled={simulate.pending}
      data-testid="branch-panel-simulate"
    >
      {m.branches_panel_simulate()}
    </Button>
    {#if simulation}
      <div class="grid gap-1 text-sm" data-testid="branch-panel-simulation">
        <p class="font-medium">{m.branches_panel_simulation_title()}</p>
        <p>{confidenceText}</p>
        {#if simulation.unsupported_sql_fragments.length > 0}
          <p class="font-medium">{m.branches_panel_unsupported_fragments()}</p>
          <ul class="list-disc pl-5 text-text-secondary">
            {#each simulation.unsupported_sql_fragments as fragment (fragment.migration_id)}
              <li>{fragment.reason}: {fragment.redacted_sql_snippet}</li>
            {/each}
          </ul>
        {/if}
        {#if simulation.simulation_errors.length > 0}
          <p class="font-medium">{m.branches_panel_simulation_errors()}</p>
          <ul class="list-disc pl-5 text-text-secondary">
            {#each simulation.simulation_errors as issue (issue.code)}
              <li>{issue.message}</li>
            {/each}
          </ul>
        {/if}
        {#if simulation.warnings.length > 0}
          <p class="font-medium">{m.branches_panel_warnings()}</p>
          <ul class="list-disc pl-5 text-text-secondary">
            {#each simulation.warnings as warning (warning.code)}
              <li>{warning.message}</li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
  </section>

  <section class="grid gap-2" aria-label={m.branches_panel_compare_target()}>
    <Label for={`${id}-compare`}>{m.branches_panel_compare_target()}</Label>
    <Select.Root
      type="single"
      bind:value={() => targetId ?? "", (next) => (targetId = next || null)}
    >
      <Select.Trigger id={`${id}-compare`} class="w-full" data-testid="branch-panel-compare-target">
        {others.find((item) => item.id === targetId)?.name ?? ""}
      </Select.Trigger>
      <Select.Content>
        {#each others as item (item.id)}
          <Select.Item value={item.id} label={item.name}>{item.name}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
    {#if compareHref}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
      <a
        href={compareHref}
        class="inline-flex h-8 items-center justify-center rounded-md border px-3 text-sm font-medium"
        data-testid="branch-panel-compare"
      >
        {m.branches_panel_compare()}
      </a>
    {/if}
  </section>

  {#if isAdmin}
    <section class="grid gap-2">
      <Button
        variant="outline"
        size="sm"
        onclick={() => (promoting = true)}
        data-testid="branch-panel-promote"
      >
        {m.branches_panel_promote()}
      </Button>
    </section>
  {/if}

  {#if canActivate === true && !series.is_active}
    <section class="grid gap-2">
      <Button
        variant="outline"
        size="sm"
        onclick={() => (confirmingActivate = true)}
        data-testid="branch-panel-make-active"
      >
        {m.branches_panel_make_active()}
      </Button>
    </section>
  {/if}

  {#if isAdmin}
    <section class="grid gap-3 border-t pt-3">
      <div class="grid gap-2">
        <Label for={`${id}-name`}>{m.branches_panel_name()}</Label>
        <Input
          id={`${id}-name`}
          bind:value={name}
          maxlength={120}
          data-testid="branch-panel-name"
        />
        <p class="text-xs text-text-secondary">{m.branches_panel_name_hint()}</p>
      </div>
      <div class="grid gap-2">
        <Label for={`${id}-description`}>{m.branches_panel_description()}</Label>
        <Textarea
          id={`${id}-description`}
          bind:value={description}
          maxlength={4000}
          rows={2}
          data-testid="branch-panel-description"
        />
      </div>
      <div>
        <Button
          size="sm"
          onclick={() =>
            void run(() =>
              update.submit({
                ...(name.trim() !== series.name ? { name: name.trim() } : {}),
                ...(description.trim() !== (series.description ?? "")
                  ? { description: description.trim() }
                  : {}),
              })
            )}
          disabled={update.pending || !nameValid || !renameChanged}
          data-testid="branch-panel-save"
        >
          {m.branches_panel_save()}
        </Button>
      </div>
      <div class="flex items-center gap-2">
        <Switch
          id={`${id}-retention`}
          checked={hold}
          onCheckedChange={toggleRetention}
          disabled={update.pending}
          data-testid="branch-panel-retention"
        />
        <Label for={`${id}-retention`}>{m.branches_panel_retention()}</Label>
      </div>
      <p class="text-xs text-text-secondary">{m.branches_panel_retention_hint()}</p>
      <div class="flex flex-wrap gap-2">
        {#if series.status === "archived"}
          <Button
            variant="outline"
            size="sm"
            onclick={() => void run(() => restore.submit(undefined))}
            disabled={restore.pending}
            data-testid="branch-panel-restore"
          >
            {m.branches_panel_restore()}
          </Button>
        {:else}
          <Button
            variant="outline"
            size="sm"
            onclick={() => void run(() => archive.submit(undefined))}
            disabled={archive.pending}
            data-testid="branch-panel-archive"
          >
            {m.branches_panel_archive()}
          </Button>
        {/if}
        <Button
          variant="destructive"
          size="sm"
          onclick={() => (confirmingDelete = true)}
          disabled={!canDelete || remove.pending}
          data-testid="branch-panel-delete"
        >
          {m.branches_panel_delete()}
        </Button>
      </div>
      {#if !canDelete}
        <p class="text-xs text-text-secondary" data-testid="branch-panel-delete-why">
          {series.is_active ? m.branches_panel_delete_active() : m.branches_panel_delete_applied()}
        </p>
      {/if}
    </section>
  {/if}
</article>

<Dialog.Root
  bind:open={
    () => confirmingActivate,
    (next) => {
      confirmingActivate = next;
      if (!next) activation = null;
    }
  }
>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.branches_switcher_confirm_title({ name: series.name })}</Dialog.Title>
      <Dialog.Description
        >{m.branches_switcher_confirm_text({ name: series.name })}</Dialog.Description
      >
    </Dialog.Header>
    {#if activation}
      <div class="grid gap-2" data-testid="branch-panel-activation">
        <p class="text-sm">{m.branches_switcher_activated({ name: activation.new_series.name })}</p>
        <p class="text-sm text-text-secondary">
          {m.branches_switcher_pending({
            name: activation.new_series.name,
            count: activation.pending_count,
          })}
        </p>
        {#if activation.warnings?.length}
          <ul class="list-disc pl-5 text-sm text-text-secondary">
            {#each activation.warnings as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        {/if}
        <Dialog.Footer>
          <Button
            onclick={() => (confirmingActivate = false)}
            data-testid="branch-panel-activation-done"
          >
            {m.branches_panel_done()}
          </Button>
        </Dialog.Footer>
      </div>
    {:else}
      <Dialog.Footer>
        <Button
          onclick={() => void run(() => activate.submit({ seriesId: series.id }))}
          disabled={activate.pending}
          data-testid="branch-panel-activate-confirm"
        >
          {m.branches_panel_make_active()}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={() => confirmingDelete, (next) => (confirmingDelete = next)}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.branches_panel_delete_confirm_title({ name: series.name })}</Dialog.Title>
      <Dialog.Description>{m.branches_panel_delete_confirm_text()}</Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button
        variant="destructive"
        onclick={() => {
          confirmingDelete = false;
          void run(() => remove.submit(undefined));
        }}
        disabled={remove.pending}
        data-testid="branch-panel-delete-confirm"
      >
        {m.branches_panel_delete()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={() => promoting, (next) => (promoting = next)}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.branches_panel_promote_title()}</Dialog.Title>
      <Dialog.Description>{m.branches_panel_promote_text()}</Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button onclick={() => (promoting = false)} data-testid="branch-panel-promote-done">
        {m.branches_panel_done()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
