<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import { browserClient, workspace } from "#lib/api/index.ts";
  import SqlEditor from "#lib/components/code/SqlEditor.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import AiSqlMigrationForm from "#lib/features/ai/AiSqlMigrationForm.svelte";
  import SqlAssistTab from "#lib/features/ai/SqlAssistTab.svelte";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { LABEL_MAX, NewMigrationForm } from "#lib/features/migrations/new/create.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // A hand-written migration (Phase 6 task 40, D18): a label, up SQL and optional down SQL.
  // Validate dry-runs the SQL on the live database when the person presses it, never on a timer.
  // Create needs a passing validation of the SQL now in the editor; the server still runs its own
  // validation and conflict check, which the console can never skip. An empty down SQL is said
  // before submit, since the migration then cannot be rolled back.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const ai = useAiState();
  const scope = $derived(workspace(data.workspaceId));
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const access = $derived(
    can("migration.create", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    })
  );
  const tabBaseId = $props.id();
  const canRegisterAi = $derived(
    access.allowed &&
      Boolean(ai?.available) &&
      can("ai.register", {
        role: data.role,
        guest: data.access === "guest",
        impersonating: data.impersonating,
        connection: connectionAccess(live.current),
      }).allowed
  );
  let mode = $state<"manual" | "ai">("manual");
  let aiSql = $state("");

  const form = new NewMigrationForm(
    () => browserClient(scope),
    () => data.connection.id
  );
  let controller: AbortController | null = null;
  $effect(() => () => controller?.abort());

  const timelinePath = $derived(
    pathOf("/w/[workspaceId]/c/[connectionId]/migrations", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
    })
  );

  async function validate() {
    controller?.abort();
    controller = new AbortController();
    await form.validate(controller.signal);
  }

  async function create() {
    controller?.abort();
    controller = new AbortController();
    const created = await form.create(controller.signal);
    if (!created) return;
    void queryClient.invalidateQueries({
      queryKey: migrationsKeys.connection(scope, data.connection.id),
    });
    const next = pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
      migrationId: created.id,
    });
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
    await goto(next);
  }

  function handleTabKey(event: KeyboardEvent) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      mode = mode === "manual" ? "ai" : "manual";
      const nextId = mode === "manual" ? `${tabBaseId}-tab-manual` : `${tabBaseId}-tab-ai`;
      document.getElementById(nextId)?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      mode = "manual";
      document.getElementById(`${tabBaseId}-tab-manual`)?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      mode = "ai";
      document.getElementById(`${tabBaseId}-tab-ai`)?.focus();
    }
  }

  const shownMode = $derived(canRegisterAi && ai ? mode : "manual");
  const validation = $derived(form.validation);
  const showLabelProblem = $derived(form.label.length > 0 && form.labelProblem !== null);
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
<a
  href={timelinePath}
  class="mb-3 inline-flex items-center gap-1 text-sm text-text-secondary hover:text-foreground"
  ><ArrowLeftIcon class="size-4" aria-hidden="true" />{m.migrations_back_to_timeline()}</a
>

<section class="grid max-w-4xl gap-5" aria-labelledby="new-migration" data-testid="new-migration">
  <h2 id="new-migration" class="text-lg font-semibold">{m.migrations_new_title()}</h2>

  {#if canRegisterAi && ai}
    <div
      class="flex gap-1.5 border-b pb-2"
      role="tablist"
      aria-label={m.migrations_new_title()}
      onkeydown={handleTabKey}
      tabindex="-1"
    >
      <Button
        id="{tabBaseId}-tab-manual"
        role="tab"
        size="sm"
        variant={shownMode === "manual" ? "default" : "ghost"}
        aria-selected={shownMode === "manual"}
        aria-controls="{tabBaseId}-panel-manual"
        tabindex={shownMode === "manual" ? 0 : -1}
        onclick={() => (mode = "manual")}
      >
        {m.migration_new_tab_manual()}
      </Button>
      <Button
        id="{tabBaseId}-tab-ai"
        role="tab"
        size="sm"
        variant={shownMode === "ai" ? "default" : "ghost"}
        aria-selected={shownMode === "ai"}
        aria-controls="{tabBaseId}-panel-ai"
        tabindex={shownMode === "ai" ? 0 : -1}
        onclick={() => (mode = "ai")}
      >
        {m.migration_new_tab_ai()}
      </Button>
    </div>
  {/if}

  {#if shownMode === "ai" && canRegisterAi && ai}
    <div
      id="{tabBaseId}-panel-ai"
      role="tabpanel"
      aria-labelledby="{tabBaseId}-tab-ai"
      class="grid gap-6"
      data-testid="new-migration-ai-tab"
    >
      <SqlAssistTab
        client={browserClient(scope)}
        connectionId={data.connection.id}
        {ai}
        onOpenInQuery={(sql) => (aiSql = sql)}
      />
      <AiSqlMigrationForm
        client={browserClient(scope)}
        {scope}
        connectionId={data.connection.id}
        bind:sql={aiSql}
        migrationHref={(migrationId) =>
          pathOf("/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]", {
            workspaceId: data.workspaceId,
            connectionId: data.connection.id,
            migrationId,
          })}
      />
    </div>
  {:else}
    <div
      id="{tabBaseId}-panel-manual"
      role={canRegisterAi && ai ? "tabpanel" : undefined}
      aria-labelledby={canRegisterAi && ai ? `${tabBaseId}-tab-manual` : undefined}
      class="grid gap-5"
    >
      {#if !access.allowed}
        <Alert.Root data-testid="new-blocked">
          <ShieldAlertIcon aria-hidden="true" />
          <Alert.Title>{access.blocker.label}</Alert.Title>
          {#if access.blocker.message}<Alert.Description>{access.blocker.message}</Alert.Description
            >{/if}
        </Alert.Root>
      {/if}

      <div class="grid gap-1.5">
        <Label for="migration-label">{m.migrations_new_label()}</Label>
        <Input
          id="migration-label"
          bind:value={form.label}
          maxlength={LABEL_MAX + 1}
          disabled={!access.allowed}
          aria-invalid={showLabelProblem || undefined}
          aria-describedby={showLabelProblem ? "migration-label-problem" : undefined}
          data-testid="new-label"
        />
        {#if showLabelProblem}
          <p id="migration-label-problem" class="text-sm text-destructive">{form.labelProblem}</p>
        {/if}
      </div>

      <div class="grid gap-1.5">
        <span class="text-sm font-medium" id="up-sql-label">{m.migrations_up_sql()}</span>
        <div data-testid="new-up-sql">
          <SqlEditor
            bind:value={form.upSql}
            label={m.migrations_up_sql()}
            disabled={!access.allowed}
            placeholder="ALTER TABLE public.orders ADD COLUMN note text;"
            onSubmit={() => void validate()}
          />
        </div>
        {#if validation}
          {#if validation.valid}
            <p class="flex items-center gap-1.5 text-sm" role="status" data-testid="new-valid">
              <CircleCheckIcon class="size-4 text-success" aria-hidden="true" />
              {m.migrations_new_valid()}
            </p>
          {:else}
            <Alert.Root variant="destructive" data-testid="new-invalid">
              <CircleXIcon aria-hidden="true" />
              <Alert.Title>{m.migrations_new_invalid()}</Alert.Title>
              {#if validation.error}
                <Alert.Description class="font-mono text-xs">{validation.error}</Alert.Description>
              {/if}
            </Alert.Root>
          {/if}
        {:else if form.upSql.trim()}
          <p class="text-sm text-text-secondary">{m.migrations_new_validate_first()}</p>
        {/if}
      </div>

      <div class="grid gap-1.5">
        <span class="text-sm font-medium">{m.migrations_down_sql()}</span>
        <div data-testid="new-down-sql">
          <SqlEditor
            bind:value={form.downSql}
            label={m.migrations_down_sql()}
            disabled={!access.allowed}
            placeholder="ALTER TABLE public.orders DROP COLUMN note;"
          />
        </div>
        {#if form.noDown}
          <p
            class="flex items-center gap-1.5 text-sm text-text-secondary"
            data-testid="new-no-down"
          >
            <TriangleAlertIcon class="size-4 text-warning" aria-hidden="true" />
            {m.migrations_new_no_down()}
          </p>
        {/if}
      </div>

      {#if form.problem}
        <Alert.Root variant="destructive" data-testid="new-problem">
          <ShieldAlertIcon aria-hidden="true" />
          <Alert.Title>{m.migrations_new_refused()}</Alert.Title>
          <Alert.Description>{form.problem}</Alert.Description>
        </Alert.Root>
      {/if}

      <div class="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={!access.allowed || !form.canValidate}
          onclick={() => void validate()}
          data-testid="new-validate"
        >
          {#if form.validating}<LoaderIcon
              class="motion-safe:animate-spin"
              aria-hidden="true"
            />{/if}
          {m.migrations_new_validate()}
        </Button>
        <Button
          disabled={!access.allowed || !form.canCreate}
          onclick={() => void create()}
          data-testid="new-create"
        >
          {#if form.creating}<LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />{/if}
          {m.migrations_new_create()}
        </Button>
      </div>
    </div>
  {/if}
</section>
