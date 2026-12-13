<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    importRun,
    listEnvironments,
    migrationRefusal,
    workspace,
    type PromotionRunResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";

  // The import step (Phase 6 task 68, D27): the run's environment, or a choice of the target's
  // environments when the run has none. A run with an environment sends that environment
  // unchanged; a run without one sends the chosen environment, or none, in which case every
  // environment of the target governs together. The target schema rides in from `?schema=`.

  let {
    workspaceId,
    run,
    targetSchema,
    role,
    onChanged,
  }: {
    workspaceId: string;
    run: PromotionRunResponse;
    /** The schema from `?schema=`, chosen at the drift check. */
    targetSchema: string | null;
    /** Who is reading: the import needs an admin (C12). */
    role: WorkspaceRole | null;
    /** After the import, so the page re-reads the run. */
    onChanged: () => Promise<unknown>;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const isAdmin = $derived(role === "owner" || role === "admin");
  const items = $derived(run.items ?? []);

  const environments = createQuery(() => ({
    queryKey: migrationsKeys.environments(scope),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listEnvironments(browserClient(scope), signal),
  }));
  const targetEnvironments = $derived(
    (environments.data?.items ?? []).filter(
      (item) => item.connection_id === run.target_connection_id
    )
  );
  /** The run's environment, or `undefined` while the list is still loading. */
  const runEnvironment = $derived(
    run.target_environment_id
      ? targetEnvironments.find((item) => item.id === run.target_environment_id)
      : null
  );
  const runEnvironmentDeleted = $derived(
    run.target_environment_id !== null && !environments.isPending && runEnvironment === undefined
  );

  // The "none" choice is a sentinel, not an environment id: it must differ from the
  // empty value the select holds before any choice, or picking it would not register.
  const NONE = "none";
  let chosen = $state<string | null>(null);
  let error = $state<string | null>(null);

  const hasEnvironment = $derived(run.target_environment_id !== null);
  const chosenLabel = $derived.by(() => {
    if (chosen === null) return "";
    if (chosen === NONE) return m.promote_import_environment_none();
    return targetEnvironments.find((item) => item.id === chosen)?.name ?? "";
  });

  const importing = createIntentMutation(
    () =>
      importRun(browserClient(scope), run.id, {
        ...(hasEnvironment
          ? { target_environment_id: run.target_environment_id }
          : { target_environment_id: chosen === NONE ? null : chosen }),
        ...(targetSchema ? { target_schema: targetSchema } : {}),
      }),
    {
      idempotent: false,
      onSuccess: async () => {
        await onChanged();
      },
    }
  );

  const canImport = $derived(
    !importing.pending &&
      items.length > 0 &&
      (hasEnvironment ? !runEnvironmentDeleted : chosen !== null)
  );

  async function runImport() {
    error = null;
    try {
      await importing.submit(undefined);
    } catch (failure) {
      const refusal = migrationRefusal(failure);
      error =
        refusal?.code === "PROMOTION_ENVIRONMENT_CONFLICT"
          ? m.promote_import_environment_conflict()
          : refusal?.code === "PROMOTION_ENVIRONMENT_NOT_FOUND"
            ? m.promote_import_environment_not_found()
            : (errorText(presentError(failure, {}, { operation: "mutation", fields: [] })) ??
              m.promote_import_failed());
    }
  }
</script>

<section
  aria-labelledby="promotion-import-heading"
  class="grid gap-4"
  data-testid="promotion-import"
>
  <h3 id="promotion-import-heading" class="text-base font-semibold">
    {m.promote_run_step_import()}
  </h3>

  {#if items.length === 0}
    <p class="text-sm text-text-secondary">{m.promote_run_no_items()}</p>
  {:else}
    <p class="text-sm">{m.promote_run_items({ count: items.length })}</p>

    {#if hasEnvironment}
      <div class="grid gap-1">
        <p class="text-sm">
          <span class="text-text-secondary">{m.promote_import_environment()}:</span>
          {#if runEnvironment}
            {runEnvironment.name}
          {:else if runEnvironmentDeleted}
            <span class="text-destructive" role="alert">
              {m.promote_import_environment_deleted()}
            </span>
          {:else}
            <span class="text-text-secondary" role="status">…</span>
          {/if}
        </p>
        <p class="text-xs text-text-secondary">{m.promote_import_environment_hint()}</p>
      </div>
    {:else}
      <div class="grid gap-2">
        <Label for="promotion-import-environment">{m.promote_import_environment()}</Label>
        <Select.Root type="single" bind:value={() => chosen ?? "", (next) => (chosen = next)}>
          <Select.Trigger
            id="promotion-import-environment"
            class="w-full"
            data-testid="promotion-import-environment"
          >
            {chosen === null ? m.promote_import_choose() : chosenLabel}
          </Select.Trigger>
          <Select.Content>
            {#each targetEnvironments as environment (environment.id)}
              <Select.Item value={environment.id} label={environment.name}>
                {environment.name}
              </Select.Item>
            {/each}
            <Select.Item value={NONE} label={m.promote_import_environment_none()}>
              {m.promote_import_environment_none()}
            </Select.Item>
          </Select.Content>
        </Select.Root>
        <p class="text-xs text-text-secondary">{m.promote_import_environment_hint()}</p>
      </div>
    {/if}

    <div>
      {#if isAdmin}
        <Button
          onclick={() => void runImport()}
          disabled={!canImport}
          data-testid="promotion-import-run"
        >
          {importing.pending ? m.promote_import_running() : m.promote_import_run()}
        </Button>
      {/if}
    </div>

    {#if error}
      <p class="text-sm text-destructive" role="alert" data-testid="promotion-import-error">
        {error}
      </p>
    {/if}
  {/if}
</section>
