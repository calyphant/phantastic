<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    createPromotionRun,
    listConnections,
    listEnvironments,
    listSchemas,
    workspace,
    type MigrationSeriesResponse,
    type PromotionRunResponse,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { scopedKey } from "#lib/features/query/keys.ts";
  import { CONNECTIONS_PAGE } from "#lib/features/connections/list/queries.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { m } from "#paraglide/messages.js";

  // Promote a branch (Phase 6 task 66, D27): the target (an environment, which names its
  // connection, or a connection with no environment), the source schema, and optionally the
  // migrations to include. The source connection itself is never a target. Every migration of
  // the branch is included unless some are unchecked; a strict subset is sent as
  // `migration_ids`, the whole branch sends none. Success hands the run to the caller, which
  // goes to the run page.

  let {
    workspaceId,
    connectionId,
    series,
    onCreated,
  }: {
    workspaceId: string;
    connectionId: string;
    series: MigrationSeriesResponse;
    /** After a successful create, so the caller can open the run page. */
    onCreated?: (run: PromotionRunResponse) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const id = $props.id();
  const migrations = $derived(series.migrations ?? []);

  let open = $state(false);
  let target = $state<string | null>(null);
  let schema = $state("public");
  let included = $state<Set<string>>(new Set());
  let error = $state<string | null>(null);

  // The reads wait for the dialog: the panel shows one per selected branch, and an unopened
  // dialog has nothing to pick from.
  const environments = createQuery(() => ({
    queryKey: migrationsKeys.environments(scope),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listEnvironments(browserClient(scope), signal),
    enabled: open,
  }));
  const connections = createQuery(() => ({
    queryKey: scopedKey(scope, "connections", "list", { limit: CONNECTIONS_PAGE, offset: 0 }),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listConnections(browserClient(scope), { limit: CONNECTIONS_PAGE }, signal),
    enabled: open,
  }));
  const schemas = createQuery(() => ({
    queryKey: tablesKeys.schemas(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listSchemas(browserClient(scope), connectionId, signal),
    enabled: open,
  }));

  const envTargets = $derived(
    (environments.data?.items ?? []).filter((item) => item.connection_id !== connectionId)
  );
  const connTargets = $derived(
    (connections.data?.items ?? []).filter((item) => item.id !== connectionId)
  );
  const connectionName = (connection: string) =>
    connTargets.find((item) => item.id === connection)?.name ?? null;
  const schemaOptions = $derived([...new Set(["public", ...(schemas.data?.schemas ?? [])])].sort());

  /** The target the picker names, or `null` until one is chosen. */
  const chosen = $derived.by(() => {
    if (!target) return null;
    const [kind, chosenId] = target.split(":", 2) as ["env" | "conn", string];
    if (kind === "env") {
      const environment = envTargets.find((item) => item.id === chosenId);
      return environment
        ? { connectionId: environment.connection_id, environmentId: environment.id }
        : null;
    }
    const connection = connTargets.find((item) => item.id === chosenId);
    return connection ? { connectionId: connection.id, environmentId: null } : null;
  });
  const targetLabel = $derived.by(() => {
    if (!target) return "";
    const [kind, chosenId] = target.split(":", 2) as ["env" | "conn", string];
    if (kind === "env") {
      const environment = envTargets.find((item) => item.id === chosenId);
      if (!environment) return "";
      const name = connectionName(environment.connection_id);
      return name ? `${environment.name} · ${name}` : environment.name;
    }
    const connection = connTargets.find((item) => item.id === chosenId);
    return connection ? `${connection.name} (${m.promote_target_no_environment()})` : "";
  });
  const targetsLoading = $derived(environments.isPending || connections.isPending);
  const hasTargets = $derived(envTargets.length > 0 || connTargets.length > 0);

  function reset() {
    target = null;
    schema = "public";
    included = new Set(migrations.map((migration) => migration.id));
    error = null;
  }

  const create = createIntentMutation(
    () =>
      createPromotionRun(browserClient(scope), connectionId, series.id, {
        target_connection_id: chosen!.connectionId,
        ...(chosen!.environmentId ? { target_environment_id: chosen!.environmentId } : {}),
        source_schema: schema,
        ...(included.size < migrations.length ? { migration_ids: [...included] } : {}),
      }),
    {
      idempotent: false,
      onSuccess: (run) => {
        onCreated?.(run);
        open = false;
        reset();
      },
    }
  );

  const canSubmit = $derived(
    chosen !== null && migrations.length > 0 && included.size > 0 && !create.pending
  );

  async function submit() {
    error = null;
    if (!chosen) return;
    try {
      await create.submit(undefined);
    } catch (failure) {
      error =
        errorText(presentError(failure, {}, { operation: "mutation", fields: [] })) ??
        m.promote_failed();
    }
  }
</script>

<Button
  variant="outline"
  size="sm"
  onclick={() => {
    reset();
    open = true;
  }}
  data-testid="branch-panel-promote"
>
  {m.branches_panel_promote()}
</Button>

<Dialog.Root bind:open={() => open, (next) => (open = next)}>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.promote_title({ name: series.name })}</Dialog.Title>
    </Dialog.Header>
    <div class="grid gap-4">
      <div class="grid gap-2">
        <Label for={`${id}-target`}>{m.promote_target()}</Label>
        {#if targetsLoading}
          <p class="text-sm text-text-secondary" role="status">{m.promote_target_loading()}</p>
        {:else if !hasTargets}
          <p class="text-sm text-text-secondary" role="alert">{m.promote_no_targets()}</p>
        {:else}
          <Select.Root
            type="single"
            bind:value={() => target ?? "", (next) => (target = next || null)}
          >
            <Select.Trigger id={`${id}-target`} class="w-full" data-testid="promote-target">
              {target ? targetLabel : m.promote_target_placeholder()}
            </Select.Trigger>
            <Select.Content>
              {#each envTargets as environment (environment.id)}
                {@const name = connectionName(environment.connection_id)}
                <Select.Item
                  value={`env:${environment.id}`}
                  label={name ? `${environment.name} · ${name}` : environment.name}
                >
                  {name ? `${environment.name} · ${name}` : environment.name}
                </Select.Item>
              {/each}
              {#each connTargets as connection (connection.id)}
                <Select.Item
                  value={`conn:${connection.id}`}
                  label={`${connection.name} (${m.promote_target_no_environment()})`}
                >
                  {connection.name} ({m.promote_target_no_environment()})
                </Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
          <p class="text-xs text-text-secondary">{m.promote_target_hint()}</p>
        {/if}
      </div>
      <div class="grid gap-2">
        <Label for={`${id}-schema`}>{m.promote_schema()}</Label>
        <Select.Root type="single" bind:value={() => schema, (next) => (schema = next || "public")}>
          <Select.Trigger id={`${id}-schema`} class="w-full" data-testid="promote-schema">
            {schema}
          </Select.Trigger>
          <Select.Content>
            {#each schemaOptions as name (name)}
              <Select.Item value={name} label={name}>{name}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
        <p class="text-xs text-text-secondary">{m.promote_schema_hint()}</p>
      </div>
      <fieldset class="grid gap-2">
        <legend class="text-sm font-medium">{m.promote_migrations()}</legend>
        {#if migrations.length === 0}
          <p class="text-sm text-text-secondary" role="alert">{m.promote_no_migrations()}</p>
        {:else}
          <p class="text-xs text-text-secondary">{m.promote_migrations_hint()}</p>
          <div class="grid max-h-48 gap-2 overflow-y-auto">
            {#each migrations as migration (migration.id)}
              <div class="flex items-center gap-2">
                <Checkbox
                  id={`${id}-migration-${migration.id}`}
                  checked={included.has(migration.id)}
                  onCheckedChange={(next) => {
                    const nextIncluded = new Set(included);
                    if (next) nextIncluded.add(migration.id);
                    else nextIncluded.delete(migration.id);
                    included = nextIncluded;
                  }}
                  data-testid={`promote-migration-${migration.id}`}
                />
                <Label for={`${id}-migration-${migration.id}`}>
                  {migration.label} · {migration.version}
                </Label>
              </div>
            {/each}
          </div>
        {/if}
      </fieldset>
      {#if error}
        <p class="text-sm text-destructive" role="alert" data-testid="promote-error">{error}</p>
      {/if}
    </div>
    <Dialog.Footer>
      <Button onclick={() => void submit()} disabled={!canSubmit} data-testid="promote-create">
        {m.promote_create()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
