<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/enums/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy, onMount } from "svelte";
  import {
    createCalyphantApi,
    createSchemaChangeController,
    extractConfirmationToken,
    isConfirmationRequiredSchemaChange,
    isReviewRequiredSchemaChange,
    isStaleSchemaResponse,
    schemaEpochFieldsFromResponse,
    staleSchemaResponseFromFailure,
  } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import {
    addSchemaLifecycleListeners,
    applyLeaseFromLifecycle,
    isApplyLeaseActive,
    lifecycleMatchesConnection,
    removeSchemaLifecycleListeners,
    shouldPollApplyStatusFromLifecycle,
    shouldRefreshSchemaFromLifecycle,
  } from "$lib/utils/schema-lifecycle";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApiFailure,
    ApiResult,
    ApplyLeaseState,
    PendingSchemaChange,
    SchemaEpochsResponse,
    SchemaOperationFields,
    VisualMigrationContractResponse,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const backHref = $derived(`/w/${slug}/connections/${connId}`);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  interface EnumType {
    name: string;
    schema: string;
    values: string[];
  }

  type EnumMutationResult = ApiResult<VisualMigrationContractResponse>;

  let enums = $state<EnumType[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let search = $state("");
  let schemaEpochs = $state<SchemaEpochsResponse | null>(null);
  let lastMutationTitle = $state("");
  let lastMutationResponse = $state<VisualMigrationContractResponse | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);

  // Create enum state
  let showCreate = $state(false);
  let newEnumName = $state("");
  let newEnumValues = $state("");
  let creating = $state(false);

  // Add value state
  let addingTo = $state<string | null>(null);
  let newValue = $state("");
  let newValueBefore = $state("");
  let newValueAfter = $state("");
  let savingValue = $state(false);

  // Drop confirm
  let confirmDrop = $state<string | null>(null);
  let dropping = $state(false);

  // Rename value state
  let renamingValue = $state<{ enumName: string; oldValue: string } | null>(null);
  let renameNewValue = $state("");
  let savingRename = $state(false);

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  function currentEpochFields(): Required<
    Pick<SchemaOperationFields, "base_schema_epoch" | "base_table_epoch">
  > &
    Pick<SchemaOperationFields, "base_object_epochs"> {
    const fields = schemaEpochFieldsFromResponse(schemaEpochs, null, "public");
    return {
      base_schema_epoch: fields.base_schema_epoch ?? null,
      base_table_epoch: fields.base_table_epoch ?? null,
      base_object_epochs: fields.base_object_epochs,
    };
  }

  function mutationOptions(migrationLabel?: string | null): SchemaOperationFields {
    return {
      ...currentEpochFields(),
      apply_mode: "now",
      dry_run: false,
      save_as_migration: false,
      migration_label: migrationLabel?.trim() || null,
    };
  }

  function confirmationRetryFields(token: string | null | undefined): SchemaOperationFields {
    return token
      ? { ...mutationOptions(), confirmed: true, confirm_token: token }
      : { ...mutationOptions(), confirmed: false, confirm_token: null };
  }

  function resetLastMutation() {
    lastMutationTitle = "";
    lastMutationResponse = null;
  }

  function handleStaleSchema(result: ApiFailure): boolean {
    const stale = staleSchemaResponseFromFailure(result);
    if (!stale) return false;
    lastMutationTitle = "Schema refresh needed";
    lastMutationResponse = stale as VisualMigrationContractResponse;
    toast.warning("Schema refresh needed", stale.message ?? "Refresh enum metadata and try again.");
    load();
    return true;
  }

  async function handleEnumMutation(
    title: string,
    result: EnumMutationResult,
    successMessage: string,
    afterApplied?: () => Promise<void> | void
  ): Promise<boolean> {
    if (!result.ok) {
      if (!handleStaleSchema(result)) {
        scopedToast(result.meta.status, title, result.error.error ?? "");
      }
      return false;
    }

    lastMutationTitle = title;
    lastMutationResponse = result.data;
    const controller = createSchemaChangeController(result.data);

    if (isStaleSchemaResponse(result.data) || controller.flags.requires_schema_refresh) {
      toast.warning(
        "Schema refresh needed",
        controller.canonical.message ?? "Refresh enum metadata and try again."
      );
      await load();
      return false;
    }

    if (controller.requires_confirmation) {
      toast.warning(
        "Confirmation required",
        controller.canonical.message ?? "Review the schema change state before applying."
      );
      await loadSchemaEpochs();
      return false;
    }

    if (controller.flags.is_applied || controller.disposition === "applied") {
      toast.success(successMessage);
      await afterApplied?.();
      await loadSchemaEpochs();
      return true;
    }

    if (controller.flags.is_queued_or_applying) {
      toast.info(
        "Schema change is applying",
        controller.canonical.message ?? "The operation was accepted but has not applied yet."
      );
      await loadSchemaEpochs();
      return false;
    }

    if (controller.flags.is_registered || controller.disposition === "registered") {
      toast.info(
        "Migration registered",
        controller.canonical.migration_version
          ? `Migration ${controller.canonical.migration_version} was created.`
          : "The schema change was saved as a migration."
      );
      await loadSchemaEpochs();
      return false;
    }

    if (controller.flags.requires_review || controller.disposition === "needs-review") {
      toast.warning(
        "Review required",
        controller.canonical.message ?? "Review this schema change before applying it."
      );
      await loadSchemaEpochs();
      return false;
    }

    if (
      controller.flags.is_blocked ||
      controller.disposition === "blocked" ||
      controller.disposition === "failed"
    ) {
      toast.error(
        "Schema change blocked",
        controller.canonical.error ??
          controller.canonical.message ??
          "The backend did not apply this change."
      );
      await loadSchemaEpochs();
      return false;
    }

    toast.warning(
      "Schema change status unknown",
      "The backend accepted the request but did not report an applied status. Refresh before making another enum change."
    );
    await loadSchemaEpochs();
    return false;
  }

  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));

  async function loadPendingChanges() {
    if (!connId) return;
    const result = await api.engine.schema.pendingChanges(connId, { schema_name: "public" });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function refreshApplyStatus(): Promise<ApplyLeaseState | null> {
    if (!connId || pollingApplyStatus) return applyStatusState;
    pollingApplyStatus = true;
    try {
      const result = await api.engine.migrations.applyStatus(connId);
      if (result.ok) applyStatusState = result.data;
    } finally {
      pollingApplyStatus = false;
    }
    return applyStatusState;
  }

  function startApplyStatusPolling() {
    if (applyStatusTimer) return;
    applyStatusTimer = setInterval(async () => {
      const state = await refreshApplyStatus();
      if (!creating && !savingValue && !savingRename && !dropping && !isApplyLeaseActive(state))
        stopApplyStatusPolling();
    }, 1500);
  }

  function stopApplyStatusPolling() {
    if (!applyStatusTimer) return;
    clearInterval(applyStatusTimer);
    applyStatusTimer = null;
  }

  async function ensureApplyLeaseAvailable(): Promise<boolean> {
    const state = await refreshApplyStatus();
    if (!isApplyLeaseActive(state)) return true;
    startApplyStatusPolling();
    toast.warning(
      "Schema change in progress",
      "Wait for the active apply lease before changing enum schema."
    );
    return false;
  }

  function handleLifecycleEvent(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lease = applyLeaseFromLifecycle(event);
    if (lease !== undefined) applyStatusState = lease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState))
      startApplyStatusPolling();
    if (shouldRefreshSchemaFromLifecycle(event)) load();
  }

  async function loadSchemaEpochs() {
    if (!connId) return;
    const result = await api.engine.schema.schemaEpochs(connId, { schema_name: "public" });
    if (result.ok) schemaEpochs = result.data;
  }

  async function load() {
    loading = true;
    try {
      const result = await api.engine.schema.listEnums(connId, "public");
      if (result.ok) {
        enums = result.data.enums ?? [];
        total = result.data.total ?? enums.length;
        await Promise.all([loadSchemaEpochs(), loadPendingChanges()]);
      } else {
        scopedToast(result.meta.status, "Couldn't load enums", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error loading enums");
    } finally {
      loading = false;
    }
  }

  async function createEnum() {
    if (!newEnumName.trim() || !(await ensureApplyLeaseAvailable())) return;
    const vals = newEnumValues
      .split(/[\n,]/)
      .map((v) => v.trim())
      .filter(Boolean);
    if (vals.length === 0) {
      toast.error("Add at least one value before creating.");
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(newEnumName.trim())) {
      toast.error("Name must only contain letters, numbers, and underscores.");
      return;
    }
    creating = true;
    startApplyStatusPolling();
    try {
      const enumName = newEnumName.trim();
      const result = await api.engine.schema.createEnum(connId, {
        name: enumName,
        values: vals,
        schema_name: "public",
        ...mutationOptions(),
      });
      await handleEnumMutation(
        `Create enum ${enumName}`,
        result,
        `Enum "${enumName}" created`,
        async () => {
          showCreate = false;
          newEnumName = "";
          newEnumValues = "";
          await load();
        }
      );
    } catch {
      toast.error("Network error");
    } finally {
      creating = false;
      await refreshApplyStatus();
    }
  }

  async function addValue(enumName: string) {
    if (!newValue.trim() || !(await ensureApplyLeaseAvailable())) return;
    const validation = api.engine.schema.validateEnumValuePosition({
      before: newValueBefore.trim() || null,
      after: newValueAfter.trim() || null,
    });
    if (!validation.valid) {
      toast.error(validation.errors[0]);
      return;
    }
    savingValue = true;
    startApplyStatusPolling();
    try {
      const value = newValue.trim();
      const result = await api.engine.schema.addEnumValue(connId, enumName, {
        value,
        schema_name: "public",
        before: newValueBefore.trim() || null,
        after: newValueAfter.trim() || null,
        ...mutationOptions(),
      });
      await handleEnumMutation(
        `Add ${value} to ${enumName}`,
        result,
        `"${value}" added to ${enumName}`,
        async () => {
          addingTo = null;
          newValue = "";
          newValueBefore = "";
          newValueAfter = "";
          await load();
        }
      );
    } catch {
      toast.error("Network error");
    } finally {
      savingValue = false;
      await refreshApplyStatus();
    }
  }

  async function renameValue(enumName: string) {
    if (!renameNewValue.trim() || !renamingValue || !(await ensureApplyLeaseAvailable())) return;
    savingRename = true;
    startApplyStatusPolling();
    try {
      const newValueName = renameNewValue.trim();
      const result = await api.engine.schema.renameEnumValue(connId, enumName, {
        old_value: renamingValue.oldValue,
        new_value: newValueName,
        schema_name: "public",
        ...mutationOptions(),
      });
      await handleEnumMutation(
        `Rename ${renamingValue.oldValue}`,
        result,
        "Value renamed",
        async () => {
          renamingValue = null;
          renameNewValue = "";
          await load();
        }
      );
    } catch {
      toast.error("Network error");
    } finally {
      savingRename = false;
      await refreshApplyStatus();
    }
  }

  async function dropEnum(name: string) {
    if (!(await ensureApplyLeaseAvailable())) return;
    dropping = true;
    startApplyStatusPolling();
    try {
      const initial = await api.engine.schema.dropEnum(connId, name, {
        schema_name: "public",
        confirmed: false,
        confirm_token: null,
        ...mutationOptions(),
      });
      if (!initial.ok) {
        await handleEnumMutation(`Drop enum ${name}`, initial, `Enum "${name}" dropped`);
        return;
      }

      if (
        (isConfirmationRequiredSchemaChange(initial.data) ||
          isReviewRequiredSchemaChange(initial.data)) &&
        extractConfirmationToken(initial.data)
      ) {
        const confirmed = await api.engine.schema.dropEnum(connId, name, {
          schema_name: "public",
          ...confirmationRetryFields(extractConfirmationToken(initial.data)),
        });
        await handleEnumMutation(
          `Drop enum ${name}`,
          confirmed,
          `Enum "${name}" dropped`,
          async () => {
            confirmDrop = null;
            await load();
          }
        );
        return;
      }

      await handleEnumMutation(`Drop enum ${name}`, initial, `Enum "${name}" dropped`, async () => {
        confirmDrop = null;
        await load();
      });
    } catch {
      toast.error("Network error");
    } finally {
      dropping = false;
      await refreshApplyStatus();
    }
  }

  const filtered = $derived(
    search.trim()
      ? enums.filter(
          (e) =>
            e.name.toLowerCase().includes(search.toLowerCase()) ||
            e.values.some((v) => v.toLowerCase().includes(search.toLowerCase()))
        )
      : enums
  );

  onMount(() => {
    resetLastMutation();
    load();
    loadPendingChanges();
    refreshApplyStatus();
    addSchemaLifecycleListeners(handleLifecycleEvent);
  });

  onDestroy(() => {
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
  });
</script>

<svelte:head>
  <title>Enums — {conn?.name ?? "Connection"}</title>
</svelte:head>

<a class="back-link" href={backHref}>
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
    <path
      d="M7.5 2L3 6l4.5 4"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
  Back to connection
</a>

<div class="enums-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Enum pending changes"
    emptyTitle=""
    onrefresh={loadPendingChanges}
  />
  <!-- Header -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-icon">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path
            d="M2 5h14M2 9h9M2 13h6"
            stroke="var(--dv-column)"
            stroke-width="1.4"
            stroke-linecap="round"
          />
          <path
            d="M13 9v6M10 12l3 3 3-3"
            stroke="var(--dv-column)"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <div>
        <h1 class="page-title">Enum Types</h1>
        <p class="page-sub">
          {#if loading}
            Loading enum types…
          {:else}
            {total} enum type{total !== 1 ? "s" : ""} in <span class="schema-chip">public</span>
          {/if}
        </p>
      </div>
    </div>

    <div class="page-header__actions">
      <button class="icon-btn" onclick={load} title="Refresh" disabled={loading}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class:spin={loading}>
          <path
            d="M12 7A5 5 0 1 1 7 2M12 2v3.5H8.5"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      {#if !isReadOnly}
        <button class="btn-add" onclick={() => (showCreate = !showCreate)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M6.5 2v9M2 6.5h9"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          New enum
        </button>
      {/if}
    </div>
  </div>

  <!-- Create panel -->
  {#if showCreate}
    <div class="create-panel">
      <div class="create-panel__head">
        <h2 class="create-panel__title">Create enum type</h2>
        <button
          class="close-btn"
          aria-label="Close"
          onclick={() => {
            showCreate = false;
            newEnumName = "";
            newEnumValues = "";
          }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 2l10 10M12 2L2 12"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
      <div class="create-panel__body">
        <div class="field">
          <label class="field__label" for="enum-name">Type name</label>
          <input
            id="enum-name"
            type="text"
            bind:value={newEnumName}
            class="field__input"
            placeholder="e.g. user_status, order_state"
            pattern="[a-zA-Z0-9_]+"
          />
          <p class="field__hint">Lowercase with underscores. No spaces or special characters.</p>
        </div>
        <div class="field">
          <label class="field__label" for="enum-values">Values</label>
          <textarea
            id="enum-values"
            bind:value={newEnumValues}
            class="field__textarea"
            placeholder="active&#10;pending&#10;archived&#10;&#10;or: active, pending, archived"
            rows="5"
          ></textarea>
          <p class="field__hint">
            One value per line, or comma-separated. Order matters — PostgreSQL preserves it.
          </p>
        </div>
        <div class="create-panel__actions">
          <button
            class="btn-brand"
            onclick={createEnum}
            disabled={creating || connectionApplyLeaseActive || !newEnumName.trim()}
          >
            {creating ? "Creating…" : "Create enum type"}
          </button>
          <button
            class="btn-ghost"
            onclick={() => {
              showCreate = false;
              newEnumName = "";
              newEnumValues = "";
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  {/if}

  <!-- Search bar -->
  {#if !loading && enums.length > 0}
    <div class="search-row">
      <div class="search-wrap">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="search-icon">
          <circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.2" />
          <path
            d="M10 10l2.5 2.5"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        <input
          type="text"
          bind:value={search}
          placeholder="Search enums and values…"
          class="search-input"
        />
        {#if search}
          <button class="search-clear" aria-label="Clear search" onclick={() => (search = "")}>
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <path
                d="M2 2l7 7M9 2L2 9"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        {/if}
      </div>
      <span class="result-count">{filtered.length} of {total}</span>
    </div>
  {/if}

  <!-- Read-only banner -->
  {#if isReadOnly}
    <div class="ro-notice">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <rect x="1" y="6" width="12" height="7" rx="1.5" stroke="currentColor" stroke-width="1.2" />
        <path
          d="M3.5 6V4a3.5 3.5 0 0 1 7 0v2"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      <p>Read-only connection — you can browse enums but can't create, edit, or drop them.</p>
    </div>
  {/if}

  {#if lastMutationResponse}
    <div class="mutation-state-panel">
      <SchemaChangeStatePanel
        response={lastMutationResponse}
        title={lastMutationTitle || "Enum schema change"}
      />
    </div>
  {/if}

  <!-- Loading -->
  {#if loading}
    <div class="enum-list">
      {#each { length: 4 } as _, i (i)}
        <div class="enum-skeleton">
          <div class="skeleton" style="width: 30%; height: 15px; border-radius: 4px;"></div>
          <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px;">
            {#each { length: 3 + (i % 3) } as _, j (j)}
              <div
                class="skeleton"
                style="width: {40 + j * 15}px; height: 22px; border-radius: 999px;"
              ></div>
            {/each}
          </div>
        </div>
      {/each}
    </div>

    <!-- Empty state -->
  {:else if enums.length === 0}
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
          <rect
            x="4"
            y="8"
            width="32"
            height="24"
            rx="4"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
          <path d="M4 15h32M12 15v17M4 22h18" stroke="var(--border-strong)" stroke-width="1.5" />
          <circle
            cx="30"
            cy="28"
            r="6"
            fill="var(--surface)"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
          <path
            d="M28 28h4M30 26v4"
            stroke="var(--border-strong)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <h2 class="empty-title">No enum types yet</h2>
      <p class="empty-sub">
        Enums let you store a fixed list of values — like statuses, states, or categories — directly
        in PostgreSQL. Way more efficient than plain text.
      </p>
      {#if !isReadOnly}
        <button class="btn-brand" onclick={() => (showCreate = true)}>Create your first enum</button
        >
      {/if}
    </div>
  {:else if filtered.length === 0}
    <div class="empty-state">
      <h2 class="empty-title">Nothing matches "{search}"</h2>
      <p class="empty-sub">Try a different search — either the enum name or one of its values.</p>
      <button class="btn-ghost" onclick={() => (search = "")}>Clear search</button>
    </div>
  {:else}
    <div class="enum-list">
      {#each filtered as enumType (enumType.name)}
        <div class="enum-card" class:enum-card--dropping={confirmDrop === enumType.name}>
          {#if confirmDrop === enumType.name}
            <!-- Drop confirm -->
            <div class="drop-confirm">
              <div class="drop-confirm__icon">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M8 2L1.5 13.5h13L8 2z"
                    stroke="var(--error)"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M8 6v4M8 11.5v.5"
                    stroke="var(--error)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </div>
              <div class="drop-confirm__body">
                <p class="drop-confirm__title">Drop <strong>{enumType.name}</strong>?</p>
                <p class="drop-confirm__sub">
                  This permanently removes the enum type. Any columns using it will break. Make sure
                  nothing depends on it first.
                </p>
              </div>
              <div class="drop-confirm__actions">
                <button
                  class="btn-danger-sm"
                  onclick={() => dropEnum(enumType.name)}
                  disabled={dropping || connectionApplyLeaseActive}
                >
                  {dropping ? "Dropping…" : "Drop it"}
                </button>
                <button class="btn-ghost-sm" onclick={() => (confirmDrop = null)}>Cancel</button>
              </div>
            </div>
          {:else}
            <div class="enum-card__header">
              <div class="enum-name-row">
                <div class="enum-type-badge">enum</div>
                <h2 class="enum-name">{enumType.name}</h2>
                <span class="enum-schema-chip">{enumType.schema}</span>
                <span class="enum-count"
                  >{enumType.values.length} value{enumType.values.length !== 1 ? "s" : ""}</span
                >
              </div>
              {#if !isReadOnly}
                <div class="enum-actions">
                  <button
                    class="enum-action-btn"
                    onclick={() => {
                      addingTo = addingTo === enumType.name ? null : enumType.name;
                      newValue = "";
                      newValueBefore = "";
                      newValueAfter = "";
                    }}
                    title="Add value"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M6 2v8M2 6h8"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      />
                    </svg>
                    Add value
                  </button>
                  <button
                    class="enum-action-btn enum-action-btn--danger"
                    onclick={() => (confirmDrop = enumType.name)}
                    title="Drop enum"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M2 3h8l-.8 6.5a1 1 0 0 1-1 .9H3.8a1 1 0 0 1-1-.9L2 3z"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linejoin="round"
                      />
                      <path
                        d="M1 3h10M4.5 3V2h3v1"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linecap="round"
                      />
                    </svg>
                    Drop
                  </button>
                </div>
              {/if}
            </div>

            <!-- Add value form -->
            {#if addingTo === enumType.name}
              <div class="add-value-form">
                <div class="add-value-form__row">
                  <div class="field field--inline">
                    <label class="field__label field__label--sm" for="add-value-input"
                      >New value</label
                    >
                    <input
                      id="add-value-input"
                      type="text"
                      bind:value={newValue}
                      class="field__input field__input--sm"
                      placeholder="e.g. suspended"
                      onkeydown={(e) => {
                        if (e.key === "Enter") addValue(enumType.name);
                        if (e.key === "Escape") {
                          addingTo = null;
                        }
                      }}
                    />
                  </div>
                  <div class="field field--inline">
                    <label class="field__label field__label--sm" for="add-value-before"
                      >Insert before (optional)</label
                    >
                    <input
                      id="add-value-before"
                      type="text"
                      bind:value={newValueBefore}
                      class="field__input field__input--sm"
                      placeholder="existing_value"
                    />
                  </div>
                  <div class="field field--inline">
                    <label class="field__label field__label--sm" for="add-value-after"
                      >Insert after (optional)</label
                    >
                    <input
                      id="add-value-after"
                      type="text"
                      bind:value={newValueAfter}
                      class="field__input field__input--sm"
                      placeholder="existing_value"
                    />
                  </div>
                </div>
                <div class="add-value-form__hint">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1" />
                    <path
                      d="M6 5.5v3M6 4v.5"
                      stroke="currentColor"
                      stroke-width="1.1"
                      stroke-linecap="round"
                    />
                  </svg>
                  PostgreSQL doesn't let you remove enum values or change their order — only add new ones.
                  Plan carefully.
                </div>
                <div class="add-value-form__actions">
                  <button
                    class="btn-brand-sm"
                    onclick={() => addValue(enumType.name)}
                    disabled={savingValue || connectionApplyLeaseActive || !newValue.trim()}
                  >
                    {savingValue ? "Adding…" : "Add value"}
                  </button>
                  <button
                    class="btn-ghost-sm"
                    onclick={() => {
                      addingTo = null;
                      newValue = "";
                    }}>Cancel</button
                  >
                </div>
              </div>
            {/if}

            <!-- Values list -->
            <div class="enum-values">
              {#each enumType.values as val, idx (val)}
                <div class="enum-value">
                  <span class="enum-value__index">{idx + 1}</span>
                  {#if renamingValue?.enumName === enumType.name && renamingValue.oldValue === val}
                    <input
                      type="text"
                      bind:value={renameNewValue}
                      class="rename-input"
                      onkeydown={(e) => {
                        if (e.key === "Enter") renameValue(enumType.name);
                        if (e.key === "Escape") {
                          renamingValue = null;
                          renameNewValue = "";
                        }
                      }}
                    />
                    <button
                      class="btn-brand-xs"
                      onclick={() => renameValue(enumType.name)}
                      disabled={savingRename || connectionApplyLeaseActive}
                    >
                      {savingRename ? "…" : "Save"}
                    </button>
                    <button
                      class="btn-ghost-xs"
                      onclick={() => {
                        renamingValue = null;
                        renameNewValue = "";
                      }}>✕</button
                    >
                  {:else}
                    <span class="enum-value__text">{val}</span>
                    {#if !isReadOnly}
                      <button
                        class="enum-value__edit"
                        onclick={() => {
                          renamingValue = { enumName: enumType.name, oldValue: val };
                          renameNewValue = val;
                        }}
                        title="Rename value"
                      >
                        <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                          <path
                            d="M7.5 1.5L9.5 3.5 3.5 9.5H1.5v-2L7.5 1.5z"
                            stroke="currentColor"
                            stroke-width="1"
                          />
                        </svg>
                      </button>
                    {/if}
                  {/if}
                </div>
              {/each}

              {#if enumType.values.length === 0}
                <div class="enum-values__empty">No values yet. Add one above.</div>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>

    {#if total > 0}
      <p class="footer-note">
        Enum values are ordered — PostgreSQL sorts them in the order you defined them. You can add
        new values but can't reorder or delete existing ones.
      </p>
    {/if}
  {/if}
</div>

<style>
  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    color: var(--text-muted);
    text-decoration: none;
    transition: color 0.15s;
  }
  .back-link:hover {
    color: var(--text-primary);
  }

  .enums-page {
    padding: 1.5rem;
    max-width: 960px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* Header */
  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .page-icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: color-mix(in oklab, var(--dv-column) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--dv-column) 20%, var(--border));
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .schema-chip {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    padding: 0 6px;
    border-radius: 4px;
  }

  .mutation-state-panel {
    display: block;
  }

  .page-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .icon-btn {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      color 0.15s,
      border-color 0.15s;
  }

  .icon-btn:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .icon-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .spin {
    animation: spin 1s linear infinite;
  }

  .btn-add {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 1rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-add:hover {
    background: var(--brand-hover);
  }

  /* Create panel */
  .create-panel {
    background: var(--surface);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    animation: slide-down 0.2s var(--ease-out) both;
  }

  @keyframes slide-down {
    from {
      opacity: 0;
      transform: translateY(-8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .create-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--brand-subtle);
  }

  .create-panel__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .close-btn {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      color 0.12s,
      background 0.12s;
  }
  .close-btn:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .create-panel__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .create-panel__actions {
    display: flex;
    gap: 0.625rem;
  }

  /* Fields */
  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field--inline {
    flex: 1;
    min-width: 120px;
  }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__label--sm {
    font-size: 0.75rem;
  }

  .field__input {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }
  .field__input--sm {
    padding: 0.375rem 0.625rem;
    font-size: 0.8125rem;
  }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field__textarea {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: vertical;
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }
  .field__textarea:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  /* Buttons */
  .btn-brand {
    padding: 0.5rem 1.25rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-brand:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-brand:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .btn-brand-sm {
    padding: 4px 12px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-brand-sm:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .btn-brand-xs {
    padding: 2px 8px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-xs);
    font-size: 0.6875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-brand-xs:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .btn-ghost {
    padding: 0.5rem 1rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-ghost-sm {
    padding: 4px 10px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-ghost-xs {
    padding: 2px 6px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-danger-sm {
    padding: 4px 12px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }
  .btn-danger-sm:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Search */
  .search-row {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .search-wrap {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    max-width: 380px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 0.5rem 2rem 0.5rem 2rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
    font-family: var(--font-sans);
  }
  .search-input:focus {
    border-color: var(--brand);
  }
  .search-input::placeholder {
    color: var(--text-muted);
  }

  .search-clear {
    position: absolute;
    right: 8px;
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px;
    display: flex;
    transition: color 0.12s;
  }
  .search-clear:hover {
    color: var(--text-primary);
  }

  .result-count {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  /* Read-only notice */
  .ro-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    color: var(--warning);
    font-size: 0.8125rem;
  }
  .ro-notice p {
    margin: 0;
    color: var(--text-secondary);
  }

  /* Skeleton */
  .enum-list {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .enum-skeleton {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.125rem 1.25rem;
  }

  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  /* Empty state */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-icon {
    opacity: 0.5;
  }

  .empty-title {
    font-size: 1.0625rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    max-width: 38ch;
    line-height: 1.6;
    margin: 0;
  }

  /* Enum card */
  .enum-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    transition: border-color 0.15s;
  }

  .enum-card--dropping {
    border-color: var(--error-border);
  }

  .enum-card__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
    gap: 1rem;
    flex-wrap: wrap;
  }

  .enum-name-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .enum-type-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 1px 6px;
    border-radius: 3px;
    background: color-mix(in oklab, var(--dv-column) 15%, transparent);
    color: var(--dv-column);
    border: 1px solid color-mix(in oklab, var(--dv-column) 25%, transparent);
    flex-shrink: 0;
  }

  .enum-name {
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .enum-schema-chip {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 4px;
  }

  .enum-count {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .enum-actions {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .enum-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    font-size: 0.75rem;
    font-weight: 500;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .enum-action-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .enum-action-btn--danger:hover {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }

  /* Drop confirm */
  .drop-confirm {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.125rem;
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
    flex-wrap: wrap;
  }

  .drop-confirm__icon {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .drop-confirm__body {
    flex: 1;
    min-width: 0;
  }

  .drop-confirm__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }
  .drop-confirm__title strong {
    font-weight: 700;
  }

  .drop-confirm__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .drop-confirm__actions {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-shrink: 0;
  }

  /* Add value form */
  .add-value-form {
    padding: 0.875rem 1.125rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    animation: slide-down 0.15s var(--ease-out) both;
  }

  .add-value-form__row {
    display: flex;
    gap: 0.625rem;
    flex-wrap: wrap;
  }

  .add-value-form__hint {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--warning);
    line-height: 1.5;
  }

  .add-value-form__hint svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .add-value-form__actions {
    display: flex;
    gap: 6px;
  }

  /* Values list */
  .enum-values {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 0.875rem 1.125rem;
  }

  .enum-value {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.8125rem;
    transition: border-color 0.12s;
  }

  .enum-value:hover {
    border-color: var(--border-strong);
  }

  .enum-value__index {
    font-size: 0.625rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    min-width: 14px;
    text-align: right;
  }

  .enum-value__text {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-weight: 500;
  }

  .enum-value__edit {
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 1px;
    display: flex;
    opacity: 0;
    transition:
      opacity 0.12s,
      color 0.12s;
  }

  .enum-value:hover .enum-value__edit {
    opacity: 1;
  }
  .enum-value__edit:hover {
    color: var(--text-primary);
  }

  .rename-input {
    padding: 1px 6px;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    border: 1px solid var(--brand);
    border-radius: var(--radius-xs);
    background: var(--surface);
    color: var(--text-primary);
    outline: none;
    width: 120px;
  }

  .enum-values__empty {
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
  }

  .footer-note {
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
    margin: 0;
    line-height: 1.5;
  }

  @media (max-width: 640px) {
    .enums-page {
      padding: 1rem;
    }
    .page-header {
      flex-direction: column;
      align-items: flex-start;
    }
    .add-value-form__row {
      flex-direction: column;
    }
  }
</style>
