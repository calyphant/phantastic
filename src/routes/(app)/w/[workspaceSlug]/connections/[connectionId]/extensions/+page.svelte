<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/extensions/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy, onMount } from "svelte";
  import {
    createCalyphantApi,
    createSchemaChangeController,
    extractConfirmationToken,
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
    ExtensionDisableMutationResponse,
    ExtensionInfo,
    ExtensionMutationResponse,
    PendingSchemaChange,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });
  const conn = $derived($page.data?.connection);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);

  type ExtensionOperation = "enable" | "disable";
  type ExtensionMutationResult = ApiResult<
    ExtensionMutationResponse | ExtensionDisableMutationResponse
  >;
  type ExtensionOperationState = {
    label: string;
    variant: "pending" | "queued" | "review" | "blocked" | "applied";
    disablesAction: boolean;
  };
  type ExtensionRecord = ExtensionInfo & Record<string, unknown>;

  // ── State ──
  let extensions = $state<ExtensionInfo[]>([]);
  let loading = $state(true);
  let error = $state("");
  let totalAvailable = $state(0);
  let extensionState = $state<Record<string, unknown> | null>(null);
  let extensionStateTarget = $state<ExtensionInfo | null>(null);
  let extensionStateOperation = $state<ExtensionOperation | null>(null);
  let search = $state("");
  let filterCategory = $state<string>("all");
  let filterStatus = $state<"all" | "installed" | "available">("all");
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);

  // ── Enable dialog ──
  let enableTarget = $state<ExtensionInfo | null>(null);
  let enableSchema = $state("public");
  let enabling = $state(false);

  // ── Disable dialog ──
  let disableTarget = $state<ExtensionInfo | null>(null);
  let disableCascade = $state(false);
  let disabling = $state(false);

  // ── Detail panel ──
  let detailExt = $state<ExtensionInfo | null>(null);

  // ── Superuser warning ──
  let superuserWarning = $state<ExtensionInfo | null>(null);

  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const extensionController = $derived(createSchemaChangeController(extensionState));
  const extensionCanonical = $derived(extensionController.canonical);
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));

  const categories = [
    { value: "all", label: "All" },
    { value: "ai", label: "AI" },
    { value: "data_types", label: "Data Types" },
    { value: "geospatial", label: "Geospatial" },
    { value: "monitoring", label: "Monitoring" },
    { value: "performance", label: "Performance" },
    { value: "search", label: "Search" },
    { value: "security", label: "Security" },
    { value: "time_series", label: "Time Series" },
    { value: "utility", label: "Utility" },
    { value: "other", label: "Other" },
  ];

  function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  function asText(value: unknown): string | null {
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return null;
  }

  function asBool(value: unknown): boolean {
    return value === true;
  }

  function compactStrings(value: unknown): string[] {
    if (typeof value === "string" && value.length > 0) return [value];
    if (!Array.isArray(value)) return [];
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        const record = asRecord(item);
        return asText(record.name) ?? asText(record.extension) ?? asText(record.extension_name);
      })
      .filter((item): item is string => Boolean(item));
  }

  function extensionContract(
    data: unknown,
    operation: ExtensionOperation,
    extension: ExtensionInfo
  ): Record<string, unknown> {
    const record = asRecord(data);
    return {
      ...record,
      source_domain: record.source_domain ?? "extension",
      source_action: record.source_action ?? operation,
      extension_name: record.extension_name ?? extension.name,
      extension_display_name: record.extension_display_name ?? extension.display_name,
      privileged: record.privileged ?? extensionPrivileged(extension),
      security_sensitive: record.security_sensitive ?? extensionSecuritySensitive(extension),
      dependencies: record.dependencies ?? extensionDependencies(extension),
      affected_objects: record.affected_objects ?? [
        { type: "extension", name: extension.name, operation },
      ],
    };
  }

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  function failureContract(
    failure: ApiFailure,
    operation: ExtensionOperation,
    extension: ExtensionInfo
  ): Record<string, unknown> {
    const detail = asRecord(failure.error.detail);
    const errorCode = failure.error.code?.toUpperCase();
    const status =
      asText(detail.status) ??
      (errorCode === "DEPENDENCY_MISSING" ? "dependency-missing" : null) ??
      (errorCode === "CONFIRMATION_REQUIRED" ? "blocked" : null) ??
      (errorCode === "REVIEW_REQUIRED" ? "needs-review" : null) ??
      "blocked";
    const requiresConfirmation =
      detail.requires_confirmation === true || errorCode === "CONFIRMATION_REQUIRED";

    return extensionContract(
      {
        ...detail,
        status,
        code: detail.code ?? failure.error.code,
        error: detail.error ?? failure.error.error,
        message: detail.message ?? failure.error.error,
        http_status: failure.meta.status,
        request_id: failure.meta.requestId,
        requires_confirmation: requiresConfirmation ? true : undefined,
        confirm_token: detail.confirm_token ?? detail.confirmation_token,
      },
      operation,
      extension
    );
  }

  function setExtensionState(
    data: unknown,
    operation: ExtensionOperation,
    extension: ExtensionInfo
  ): ReturnType<typeof createSchemaChangeController> {
    extensionState = extensionContract(data, operation, extension);
    extensionStateTarget = extension;
    extensionStateOperation = operation;
    return createSchemaChangeController(extensionState);
  }

  const categoryColors: Record<string, string> = {
    ai: "#a855f7",
    data_types: "#3b82f6",
    geospatial: "#14b8a6",
    monitoring: "#f59e0b",
    performance: "#22c55e",
    search: "#0ea5e9",
    security: "#ef4444",
    time_series: "#f97316",
    utility: "#6366f1",
    language: "#8b5cf6",
    other: "#6b7280",
  };

  function extensionPrivileged(ext: ExtensionInfo): boolean {
    const record = ext as ExtensionRecord;
    return (
      ext.requires_superuser ||
      asBool(record.privileged) ||
      asBool(record.requires_privileged_role) ||
      asBool(record.requires_superuser_role) ||
      record.trusted === false
    );
  }

  function extensionSecuritySensitive(ext: ExtensionInfo): boolean {
    const record = ext as ExtensionRecord;
    return (
      ext.category === "security" ||
      asBool(record.security_sensitive) ||
      asBool(record.security_decreasing) ||
      asBool(record.requires_confirmation)
    );
  }

  function extensionDependencies(ext: ExtensionInfo): string[] {
    const record = ext as ExtensionRecord;
    return [
      ...compactStrings(record.dependencies),
      ...compactStrings(record.depends_on),
      ...compactStrings(record.required_extensions),
      ...compactStrings(record.extension_dependencies),
    ].filter((item, index, all) => all.indexOf(item) === index);
  }

  function stateDependencies(): string[] {
    const record = extensionState ?? {};
    return [
      ...compactStrings(record.dependencies),
      ...compactStrings(record.dependency_chain),
      ...compactStrings(record.required_dependencies),
      ...compactStrings(record.missing_dependencies),
      ...compactStrings(record.extensions_required),
    ].filter((item, index, all) => all.indexOf(item) === index);
  }

  function stateMissingDependencies(): string[] {
    const record = extensionState ?? {};
    return [
      ...compactStrings(record.missing_dependencies),
      ...compactStrings(record.extensions_required),
    ].filter((item, index, all) => all.indexOf(item) === index);
  }

  function statePrivileged(): boolean {
    return asBool(extensionState?.privileged) || asBool(extensionState?.requires_superuser);
  }

  function stateSecuritySensitive(): boolean {
    return (
      asBool(extensionState?.security_sensitive) || asBool(extensionState?.requires_confirmation)
    );
  }

  function stateDependencyMissing(): boolean {
    const status = `${extensionCanonical.status ?? ""}`.toLowerCase();
    const code = `${extensionCanonical.code ?? ""}`.toLowerCase();
    const message =
      `${extensionCanonical.message ?? ""} ${extensionCanonical.error ?? ""}`.toLowerCase();
    return (
      status.includes("dependency") ||
      code.includes("dependency") ||
      message.includes("missing dependency") ||
      stateMissingDependencies().length > 0
    );
  }

  function currentConfirmToken(): string | null {
    return extractConfirmationToken(extensionState);
  }

  function closeOperationModal(operation: ExtensionOperation) {
    if (operation === "enable") enableTarget = null;
    else disableTarget = null;
  }

  function resetExtensionState() {
    extensionState = null;
    extensionStateTarget = null;
    extensionStateOperation = null;
  }

  function extensionOperationState(ext: ExtensionInfo): ExtensionOperationState | null {
    if (extensionStateTarget?.name !== ext.name || !extensionStateOperation || !extensionState) {
      return null;
    }

    if (extensionController.flags.requires_review) {
      return { label: "Needs review", variant: "review", disablesAction: true };
    }

    if (extensionController.flags.is_blocked || stateDependencyMissing()) {
      return { label: "Blocked", variant: "blocked", disablesAction: false };
    }

    if (extensionController.flags.is_applied) {
      return { label: "Refresh pending", variant: "applied", disablesAction: true };
    }

    if (extensionController.flags.is_queued_or_applying) {
      return {
        label: extensionController.status === "applying" ? "Applying" : "Queued",
        variant: "queued",
        disablesAction: true,
      };
    }

    if (extensionController.status === "pending" || extensionController.flags.is_registered) {
      return { label: "Pending migration", variant: "pending", disablesAction: true };
    }

    return null;
  }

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
      if (!enabling && !disabling && !isApplyLeaseActive(state)) stopApplyStatusPolling();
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
      "Extension change in progress",
      "Wait for the active apply lease before changing extensions."
    );
    return false;
  }

  function handleLifecycleEvent(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lease = applyLeaseFromLifecycle(event);
    if (lease !== undefined) applyStatusState = lease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState))
      startApplyStatusPolling();
    if (shouldRefreshSchemaFromLifecycle(event)) {
      load();
      loadPendingChanges();
    }
  }

  async function load() {
    loading = true;
    error = "";
    const [r] = await Promise.all([api.engine.extensions.list(connId), loadPendingChanges()]);
    if (r.ok) {
      extensions = r.data.extensions;
      totalAvailable = r.data.total_available;
    } else {
      const detail =
        typeof r.error.detail === "string"
          ? r.error.detail
          : r.error.detail != null
            ? JSON.stringify(r.error.detail)
            : "";
      error = detail || r.error.error || "Failed to load extensions.";
    }
    loading = false;
  }

  const filtered = $derived(() => {
    let list = extensions;

    if (filterStatus === "installed") list = list.filter((e) => e.installed);
    if (filterStatus === "available") list = list.filter((e) => !e.installed);
    if (filterCategory !== "all") list = list.filter((e) => e.category === filterCategory);

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.display_name.toLowerCase().includes(q) ||
          (e.description ?? "").toLowerCase().includes(q)
      );
    }

    return list;
  });

  const installedCount = $derived(extensions.filter((e) => e.installed).length);
  const availableCount = $derived(Math.max(totalAvailable - installedCount, 0));

  function openEnable(ext: ExtensionInfo) {
    resetExtensionState();
    if (ext.requires_superuser) {
      superuserWarning = ext;
      return;
    }
    enableTarget = ext;
    enableSchema = "public";
  }

  function proceedEnable(ext: ExtensionInfo) {
    resetExtensionState();
    superuserWarning = null;
    enableTarget = ext;
    enableSchema = "public";
  }

  async function handleExtensionMutation(
    operation: ExtensionOperation,
    extension: ExtensionInfo,
    result: ExtensionMutationResult
  ) {
    if (!result.ok) {
      extensionState = failureContract(result, operation, extension);
      extensionStateTarget = extension;
      extensionStateOperation = operation;
      const controller = createSchemaChangeController(extensionState);

      if (controller.requires_confirmation) {
        toast.warning(
          "Confirmation required",
          controller.canonical.message ??
            "Review the backend-issued confirmation token and retry this extension change."
        );
        return;
      }

      if (controller.flags.requires_review) {
        toast.warning(
          "Review required",
          controller.canonical.message ?? "This extension change must be reviewed before applying."
        );
        return;
      }

      if (stateDependencyMissing()) {
        toast.error("Dependency missing", "Install the required dependency chain before retrying.");
        return;
      }

      const kind = api.engine.extensions.classifyFailure(result);
      if (kind === "dependent_objects") {
        toast.error(
          "Has dependents",
          "Objects depend on this extension. Try disabling with cascade."
        );
        disableCascade = true;
      } else if (kind === "requires_superuser") {
        toast.error(
          "Superuser required",
          operation === "enable"
            ? "Your role can't install this extension."
            : "Your role can't remove this extension."
        );
      } else if (kind === "not_available") {
        toast.error("Not available", "This extension isn't available on your Postgres instance.");
      } else {
        scopedToast(
          result.meta.status,
          operation === "enable" ? "Enable failed" : "Disable failed",
          result.error.error ?? ""
        );
      }
      return;
    }

    const controller = setExtensionState(result.data, operation, extension);

    if (controller.flags.is_applied) {
      toast.success(
        operation === "enable"
          ? `${extension.display_name} enabled`
          : `${extension.display_name} disabled`,
        operation === "enable" ? "Extension is now active." : "Extension removed."
      );
      closeOperationModal(operation);
      await load();
      return;
    }

    if (controller.requires_confirmation) {
      toast.warning(
        "Confirmation required",
        controller.canonical.message ?? "Review the backend-issued confirmation before retrying."
      );
      return;
    }

    if (controller.flags.requires_review) {
      toast.warning(
        "Review required",
        controller.canonical.message ?? "This extension change must be reviewed before applying."
      );
      closeOperationModal(operation);
      return;
    }

    if (controller.status === "pending") {
      toast.info(
        "Extension change pending",
        controller.canonical.message ??
          "The backend registered this change, but it is pending and has not applied yet."
      );
      closeOperationModal(operation);
      return;
    }

    if (controller.flags.is_queued_or_applying) {
      toast.info(
        controller.status === "applying" ? "Extension change applying" : "Extension change queued",
        controller.canonical.message ??
          "The backend accepted this change but has not applied it yet."
      );
      closeOperationModal(operation);
      return;
    }

    if (stateDependencyMissing()) {
      toast.error("Dependency missing", "Resolve the missing dependency chain before retrying.");
      return;
    }

    if (controller.flags.is_registered) {
      toast.info(
        "Extension migration registered",
        controller.canonical.migration_version
          ? `Migration ${controller.canonical.migration_version} is ready for review.`
          : "Open migrations to review or apply it."
      );
      closeOperationModal(operation);
      return;
    }

    if (controller.flags.is_blocked) {
      toast.error(
        "Extension change blocked",
        controller.canonical.error ??
          controller.canonical.message ??
          "Resolve blockers before retrying."
      );
      return;
    }

    toast.info(
      "Extension response received",
      "The backend did not report this extension change as applied yet."
    );
  }

  async function confirmEnable(confirmToken?: string | null) {
    if (enabling || !enableTarget || !(await ensureApplyLeaseAvailable())) return;
    enabling = true;
    startApplyStatusPolling();

    const v = api.engine.extensions.validateEnableInput({
      name: enableTarget.name,
      schema_name: enableSchema || undefined,
      confirmed: Boolean(confirmToken),
      confirm_token: confirmToken ?? null,
    });
    if (!v.valid) {
      toast.error("Invalid input", v.errors.join(", "));
      enabling = false;
      return;
    }

    const r = await api.engine.extensions.enable(connId, {
      name: enableTarget.name,
      schema_name: enableSchema || undefined,
      apply_mode: "now",
      confirmed: Boolean(confirmToken),
      confirm_token: confirmToken ?? null,
      migration_label: `Enable extension ${enableTarget.name}`,
    });

    await handleExtensionMutation("enable", enableTarget, r);
    enabling = false;
    await refreshApplyStatus();
  }

  function openDisable(ext: ExtensionInfo) {
    resetExtensionState();
    disableTarget = ext;
    disableCascade = false;
  }

  async function confirmDisable(confirmToken?: string | null) {
    if (disabling || !disableTarget || !(await ensureApplyLeaseAvailable())) return;
    disabling = true;
    startApplyStatusPolling();

    const disableInput = {
      cascade: disableCascade,
      apply_mode: "now" as const,
      confirmed: Boolean(confirmToken),
      confirm_token: confirmToken ?? null,
      migration_label: `Disable extension ${disableTarget.name}`,
    };
    const v = api.engine.extensions.validateDisableInput(disableTarget.name, disableInput);
    if (!v.valid) {
      toast.error("Invalid input", v.errors.join(", "));
      disabling = false;
      return;
    }

    const r = await api.engine.extensions.disable(connId, disableTarget.name, disableInput);

    await handleExtensionMutation("disable", disableTarget, r);
    disabling = false;
    await refreshApplyStatus();
  }

  function retryWithConfirmation() {
    const token = currentConfirmToken();
    if (!token || !extensionStateOperation) return;
    if (extensionStateOperation === "enable") confirmEnable(token);
    else confirmDisable(token);
  }

  function handleCapabilitiesChanged(event: Event) {
    if (event instanceof CustomEvent && event.detail?.connection_id !== connId) return;
    load();
  }

  onMount(() => {
    load();
    refreshApplyStatus();
    addSchemaLifecycleListeners(handleLifecycleEvent);
    window.addEventListener("calyphant:connection_capabilities_changed", handleCapabilitiesChanged);
  });

  onDestroy(() => {
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
    window.removeEventListener(
      "calyphant:connection_capabilities_changed",
      handleCapabilitiesChanged
    );
  });
</script>

<svelte:head>
  <title>Extensions — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="ext-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Extension pending changes"
    emptyTitle=""
    onrefresh={loadPendingChanges}
  />
  <!-- ── Header ── -->
  <div class="ext-header">
    <div class="ext-header__left">
      <div class="ext-header__icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path
            d="M10 1.5L17.5 5.5v9L10 18.5 2.5 14.5v-9L10 1.5z"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
          <circle cx="10" cy="10" r="2.5" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </div>
      <div>
        <h1 class="ext-header__title">Extensions</h1>
        <p class="ext-header__sub">
          Add capabilities to your database — vector search, geospatial, full-text, and more.
        </p>
      </div>
    </div>
    <div class="ext-stats">
      <div class="ext-stat">
        <span class="ext-stat__n">{installedCount}</span>
        <span class="ext-stat__l">installed</span>
      </div>
      <div class="ext-stat__div"></div>
      <div class="ext-stat">
        <span class="ext-stat__n">{availableCount}</span>
        <span class="ext-stat__l">available</span>
      </div>
    </div>
  </div>

  {#if extensionState}
    <div class="extension-contract-wrap">
      <SchemaChangeStatePanel response={extensionState} title="Extension schema contract" />
      <div class="extension-contract-meta">
        <div class="contract-chip-row">
          {#if statePrivileged()}
            <span class="contract-chip contract-chip--privileged">Privileged operation</span>
          {/if}
          {#if stateSecuritySensitive()}
            <span class="contract-chip contract-chip--security">Security-sensitive</span>
          {/if}
          {#if stateDependencyMissing()}
            <span class="contract-chip contract-chip--dependency">Dependency missing</span>
          {/if}
          {#if extensionCanonical.parent_id}
            <span class="contract-chip">Parent <code>{extensionCanonical.parent_id}</code></span>
          {/if}
          {#if extensionCanonical.series_id}
            <span class="contract-chip">Series <code>{extensionCanonical.series_id}</code></span>
          {/if}
        </div>
        {#if stateDependencies().length}
          <div class="dependency-chain" aria-label="Extension dependency chain">
            <span class="dependency-chain__label">Dependency chain</span>
            {#each stateDependencies() as dependency, index (dependency)}
              {#if index > 0}<span class="dependency-chain__arrow">→</span>{/if}
              <code>{dependency}</code>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if isReadOnly}
    <div class="ro-notice">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <rect
          x="0.5"
          y="6"
          width="13"
          height="7.5"
          rx="1.5"
          stroke="currentColor"
          stroke-width="1.1"
        />
        <path
          d="M3 6V4a4 4 0 0 1 8 0v2"
          stroke="currentColor"
          stroke-width="1.1"
          stroke-linecap="round"
        />
      </svg>
      Read-only connection — you can view extensions but can't install or remove them.
    </div>
  {/if}

  <!-- ── Filters ── -->
  <div class="ext-filters">
    <div class="search-wrap">
      <svg class="search-icon" width="14" height="14" viewBox="0 0 14 14" fill="none">
        <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.2" />
        <path d="M10 10l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      </svg>
      <input
        type="text"
        bind:value={search}
        placeholder="Search extensions…"
        class="search-input"
      />
      {#if search}
        <button
          class="search-clear"
          onclick={() => (search = "")}
          aria-label="Clear search"
          type="button"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 2l8 8M10 2l-8 8"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </button>
      {/if}
    </div>

    <div class="filter-tabs">
      {#each [{ v: "all", l: "All" }, { v: "installed", l: "Installed" }, { v: "available", l: "Available" }] as tab (tab.v)}
        <button
          class="filter-tab {filterStatus === tab.v ? 'filter-tab--active' : ''}"
          onclick={() => (filterStatus = tab.v as typeof filterStatus)}
          type="button">{tab.l}</button
        >
      {/each}
    </div>

    <div class="cat-chips">
      {#each categories as cat (cat.value)}
        <button
          class="cat-chip {filterCategory === cat.value ? 'cat-chip--active' : ''}"
          onclick={() => (filterCategory = cat.value)}
          type="button"
          style={filterCategory === cat.value && cat.value !== "all"
            ? `--cc: ${categoryColors[cat.value] ?? "#6b7280"}`
            : ""}>{cat.label}</button
        >
      {/each}
    </div>
  </div>

  <!-- ── Content ── -->
  {#if loading}
    <div class="ext-grid">
      {#each Array(12) as _, i (i)}
        <div class="ext-card ext-card--skeleton">
          <div
            class="skeleton"
            style="width: 40px; height: 40px; border-radius: 10px; margin-bottom: 12px;"
          ></div>
          <div
            class="skeleton"
            style="width: 60%; height: 14px; margin-bottom: 8px; border-radius: 4px;"
          ></div>
          <div
            class="skeleton"
            style="width: 90%; height: 10px; margin-bottom: 6px; border-radius: 4px;"
          ></div>
          <div class="skeleton" style="width: 75%; height: 10px; border-radius: 4px;"></div>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="empty-state">
      <div class="empty-state__icon">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="13" stroke="var(--error)" stroke-width="1.4" />
          <path
            d="M16 10v6M16 20v1"
            stroke="var(--error)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <p class="empty-state__title">Couldn't load extensions</p>
      <p class="empty-state__sub">{error}</p>
      <button class="btn-retry" onclick={load} type="button">Try again</button>
    </div>
  {:else if filtered().length === 0}
    <div class="empty-state">
      <div class="empty-state__icon">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <path
            d="M16 3L29 10v12L16 29 3 22V10L16 3z"
            stroke="var(--border-strong)"
            stroke-width="1.4"
            stroke-linejoin="round"
          />
          <circle cx="16" cy="16" r="4" stroke="var(--border-strong)" stroke-width="1.4" />
        </svg>
      </div>
      <p class="empty-state__title">No extensions found</p>
      <p class="empty-state__sub">Try a different search or filter.</p>
    </div>
  {:else}
    <div class="ext-grid">
      {#each filtered() as ext (ext.name)}
        {@const color = categoryColors[ext.category] ?? "#6b7280"}
        {@const opState = extensionOperationState(ext)}
        <div
          class="ext-card"
          class:ext-card--installed={ext.installed}
          role="button"
          tabindex="0"
          onclick={() => (detailExt = ext)}
          onkeydown={(e) => e.key === "Enter" && (detailExt = ext)}
        >
          <!-- Top row: icon + status -->
          <div class="ext-card__top">
            <div class="ext-icon" style="--ec: {color}">
              {#if ext.name === "vector" || ext.name === "pgvector"}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path
                    d="M2 9h3l2-4 3 8 2-5 2 3h2"
                    stroke="var(--ec)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              {:else if ext.name === "postgis" || ext.category === "geospatial"}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <circle cx="9" cy="8" r="4.5" stroke="var(--ec)" stroke-width="1.3" />
                  <path
                    d="M9 13.5v2M6 15.5l3-2 3 2"
                    stroke="var(--ec)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
              {:else if ext.category === "security"}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path
                    d="M9 1.5L15 4v5c0 4-6 7.5-6 7.5S3 13 3 9V4L9 1.5z"
                    stroke="var(--ec)"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  />
                </svg>
              {:else if ext.category === "monitoring"}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path
                    d="M2 12l3.5-5 3 3 3-6 3.5 4"
                    stroke="var(--ec)"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <path d="M2 15h14" stroke="var(--ec)" stroke-width="1.2" stroke-linecap="round" />
                </svg>
              {:else if ext.category === "search"}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <circle cx="8" cy="8" r="5" stroke="var(--ec)" stroke-width="1.3" />
                  <path
                    d="M12.5 12.5L15.5 15.5"
                    stroke="var(--ec)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              {:else}
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <path
                    d="M9 1.5L16.5 5.5v7L9 16.5 1.5 12.5v-7L9 1.5z"
                    stroke="var(--ec)"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  />
                  <circle cx="9" cy="9" r="2.5" stroke="var(--ec)" stroke-width="1.3" />
                </svg>
              {/if}
            </div>
            <div class="ext-card__badges">
              {#if opState}
                <span class="badge-migration badge-migration--{opState.variant}"
                  >{opState.label}</span
                >
              {/if}
              {#if ext.installed}
                <span class="badge-installed">
                  <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                    <path
                      d="M1.5 4.5l2 2 4-4"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  Installed
                </span>
              {/if}
              {#if extensionPrivileged(ext)}
                <span class="badge-super">privileged</span>
              {/if}
              {#if extensionSecuritySensitive(ext)}
                <span class="badge-security">security-sensitive</span>
              {/if}
              {#if extensionDependencies(ext).length}
                <span class="badge-dependency">deps {extensionDependencies(ext).length}</span>
              {/if}
              {#if !ext.is_curated}
                <span class="badge-uncurated">community</span>
              {/if}
            </div>
          </div>

          <!-- Info -->
          <div class="ext-card__body">
            <div class="ext-card__name-row">
              <h3 class="ext-card__name">{ext.display_name}</h3>
              <code class="ext-card__slug">{ext.name}</code>
            </div>
            <p class="ext-card__desc">{ext.description}</p>
          </div>

          <!-- Meta -->
          <div class="ext-card__meta">
            <span class="cat-label" style="--cc: {color}">{ext.category.replace("_", " ")}</span>
            {#if ext.installed_version}
              <span class="version-tag">v{ext.installed_version}</span>
            {:else if ext.default_version}
              <span class="version-tag version-tag--dim">v{ext.default_version}</span>
            {/if}
          </div>

          <!-- Actions -->
          <div class="ext-card__actions" role="presentation" onclick={(e) => e.stopPropagation()}>
            {#if ext.docs_url}
              <a
                href={ext.docs_url}
                target="_blank"
                rel="noopener"
                class="btn-docs"
                onclick={(e) => e.stopPropagation()}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path
                    d="M2 2h8M2 5h8M2 8h5"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
                Docs
              </a>
            {/if}
            {#if ext.installed}
              <button
                class="btn-disable"
                onclick={() => openDisable(ext)}
                disabled={isReadOnly || opState?.disablesAction}
                type="button"
              >
                {opState?.disablesAction ? opState.label : "Remove"}
              </button>
            {:else}
              <button
                class="btn-enable"
                onclick={() => openEnable(ext)}
                disabled={isReadOnly || opState?.disablesAction}
                type="button"
              >
                {#if !opState?.disablesAction}
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path
                      d="M6 1v10M1 6h10"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                    />
                  </svg>
                {/if}
                {opState?.disablesAction ? opState.label : "Install"}
              </button>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}

  <!-- ── Detail slide-in panel (desktop only) ── -->
  {#if detailExt}
    <!-- Glassmorphism backdrop -->
    <div class="detail-backdrop" role="presentation" onclick={() => (detailExt = null)}></div>

    <aside class="detail-panel" aria-label="Extension details">
      <button
        class="detail-close"
        onclick={() => (detailExt = null)}
        aria-label="Close"
        type="button"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M2 2l10 10M12 2L2 12"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </svg>
      </button>

      {#if detailExt}
        {@const color = categoryColors[detailExt.category] ?? "#6b7280"}

        <div class="dp-icon" style="--ec: {color}">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path
              d="M11 1.5L20 6v10L11 20.5 2 16V6L11 1.5z"
              stroke="var(--ec)"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
            <circle cx="11" cy="11" r="3" stroke="var(--ec)" stroke-width="1.4" />
          </svg>
        </div>

        <div class="dp-head">
          <h2 class="dp-title">{detailExt.display_name}</h2>
          <code class="dp-slug">{detailExt.name}</code>
        </div>

        <div class="dp-badges">
          {#if detailExt.installed}
            <span class="badge-installed">
              <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                <path
                  d="M1.5 4.5l2 2 4-4"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Installed
            </span>
          {/if}
          <span class="cat-label" style="--cc: {color}">{detailExt.category.replace("_", " ")}</span
          >
          {#if detailExt.requires_superuser}
            <span class="badge-super">superuser</span>
          {/if}
          {#if !detailExt.is_curated}
            <span class="badge-uncurated">community</span>
          {/if}
        </div>

        {#if detailExt.description}
          <p class="dp-desc">{detailExt.description}</p>
        {/if}

        <div class="dp-rows">
          <div class="dp-row">
            <span class="dp-row__label">Default version</span>
            <span class="dp-row__val">{detailExt.default_version ?? "—"}</span>
          </div>
          {#if detailExt.installed_version}
            <div class="dp-row">
              <span class="dp-row__label">Installed version</span>
              <span class="dp-row__val">{detailExt.installed_version}</span>
            </div>
          {/if}
          <div class="dp-row">
            <span class="dp-row__label">Superuser required</span>
            <span class="dp-row__val">
              <span
                class="bool-chip"
                class:bool-chip--yes={!detailExt.requires_superuser}
                class:bool-chip--no={detailExt.requires_superuser}
              >
                {detailExt.requires_superuser ? "Yes" : "No"}
              </span>
            </span>
          </div>
          <div class="dp-row">
            <span class="dp-row__label">Curated metadata</span>
            <span class="dp-row__val">
              <span
                class="bool-chip"
                class:bool-chip--yes={detailExt.is_curated}
                class:bool-chip--no={!detailExt.is_curated}
              >
                {detailExt.is_curated ? "Yes" : "Community"}
              </span>
            </span>
          </div>
          <div class="dp-row">
            <span class="dp-row__label">Security-sensitive</span>
            <span class="dp-row__val">
              <span
                class="bool-chip"
                class:bool-chip--no={extensionSecuritySensitive(detailExt)}
                class:bool-chip--yes={!extensionSecuritySensitive(detailExt)}
              >
                {extensionSecuritySensitive(detailExt) ? "Yes" : "No"}
              </span>
            </span>
          </div>
        </div>

        {#if extensionDependencies(detailExt).length}
          <div class="dp-dependencies">
            <h3>Dependency chain</h3>
            <div class="dependency-chain">
              {#each extensionDependencies(detailExt) as dependency, index (dependency)}
                {#if index > 0}<span class="dependency-chain__arrow">→</span>{/if}
                <code>{dependency}</code>
              {/each}
            </div>
          </div>
        {/if}

        {#if detailExt.docs_url}
          <a href={detailExt.docs_url} target="_blank" rel="noopener" class="dp-docs-btn">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M2 2h10M2 5.5h10M2 9h6"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
              />
            </svg>
            View documentation
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style="margin-left:auto">
              <path
                d="M3 9l6-6M9 3H5M9 3v4"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </a>
        {/if}

        <div class="dp-actions">
          {#if detailExt.installed}
            <button
              class="btn-disable"
              style="width: 100%; justify-content: center;"
              onclick={() => {
                openDisable(detailExt!);
                detailExt = null;
              }}
              disabled={isReadOnly}
              type="button"
            >
              Remove extension
            </button>
          {:else}
            <button
              class="btn-enable"
              style="width: 100%; justify-content: center;"
              onclick={() => {
                openEnable(detailExt!);
                detailExt = null;
              }}
              disabled={isReadOnly}
              type="button"
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path
                  d="M6.5 1v10M2 6.5l4.5 4.5 4.5-4.5"
                  stroke="currentColor"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Install extension
            </button>
          {/if}
        </div>
      {/if}
    </aside>
  {/if}
</div>

<!-- ── Superuser warning modal ── -->
{#if superuserWarning}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(e) => e.currentTarget === e.target && (superuserWarning = null)}
  >
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal__icon modal__icon--warning">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2L21 19H3L12 2z"
            stroke="var(--warning)"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
          <path
            d="M12 9v5M12 16.5v.5"
            stroke="var(--warning)"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <h2 class="modal__title">Superuser may be required</h2>
      <p class="modal__body">
        <strong>{superuserWarning.display_name}</strong> might need superuser privileges to install.
        Your current role is
        <code>{conn?.capabilities?.privileges?.current_role ?? "unknown"}</code>. If install fails,
        you'll need to reconnect as a superuser or ask your DBA.
      </p>
      <div class="modal__actions">
        <button class="btn-outline-sm" onclick={() => (superuserWarning = null)} type="button"
          >Cancel</button
        >
        <button class="btn-warning" onclick={() => proceedEnable(superuserWarning!)} type="button">
          Try anyway
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Enable modal ── -->
{#if enableTarget}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(e) => e.currentTarget === e.target && (enableTarget = null)}
  >
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal__head">
        <div class="modal__icon modal__icon--brand">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path
              d="M11 1.5L20 6v10L11 20.5 2 16V6L11 1.5z"
              stroke="var(--brand)"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
            <circle cx="11" cy="11" r="3" stroke="var(--brand)" stroke-width="1.4" />
          </svg>
        </div>
        <h2 class="modal__title">Install {enableTarget.display_name}</h2>
      </div>
      <p class="modal__body">
        This will run <code>CREATE EXTENSION {enableTarget.name}</code> in your database. Choose the schema
        where the extension objects will live.
      </p>
      <div class="modal__field">
        <label class="modal__label" for="ext-schema">Schema</label>
        <input
          id="ext-schema"
          type="text"
          bind:value={enableSchema}
          class="modal__input"
          placeholder="public"
        />
        <p class="modal__hint">
          Usually <code>public</code>. Check the extension docs if you're unsure.
        </p>
      </div>
      {#if enableTarget.requires_superuser}
        <div class="modal__warn">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M6.5 1.5L12 11H1L6.5 1.5z"
              stroke="var(--warning)"
              stroke-width="1.1"
              stroke-linejoin="round"
            />
            <path
              d="M6.5 5.5v2.5M6.5 9.5v.3"
              stroke="var(--warning)"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          This extension typically requires superuser. It may fail with your current role.
        </div>
      {/if}
      {#if extensionStateOperation === "enable" && extensionStateTarget?.name === enableTarget.name && extensionState}
        <div class="modal-contract">
          <SchemaChangeStatePanel
            response={extensionState}
            title="Install confirmation"
            tone="compact"
          />
        </div>
      {/if}
      <div class="modal__actions">
        <button class="btn-outline-sm" onclick={() => (enableTarget = null)} type="button"
          >Cancel</button
        >
        {#if extensionStateOperation === "enable" && currentConfirmToken()}
          <button
            class="btn-warning"
            onclick={retryWithConfirmation}
            disabled={enabling || connectionApplyLeaseActive}
            type="button"
          >
            {enabling ? "Confirming…" : "Confirm with token"}
          </button>
        {/if}
        <button
          class="btn-brand"
          onclick={() => confirmEnable()}
          disabled={enabling || connectionApplyLeaseActive}
          type="button"
        >
          {#if enabling}
            <span class="spinner-xs"></span> Installing…
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path
                d="M6.5 1v10M2 6.5l4.5 4.5 4.5-4.5"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Install extension
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Disable modal ── -->
{#if disableTarget}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(e) => e.currentTarget === e.target && (disableTarget = null)}
  >
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1">
      <div class="modal__icon modal__icon--error">
        <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
          <circle cx="11" cy="11" r="9" stroke="var(--error)" stroke-width="1.4" />
          <path
            d="M7 7l8 8M15 7l-8 8"
            stroke="var(--error)"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <h2 class="modal__title">Remove {disableTarget.display_name}?</h2>
      <p class="modal__body">
        This runs <code>DROP EXTENSION {disableTarget.name}</code>. Any objects that depend on it —
        like columns with a custom type or functions — might break.
      </p>
      <label class="cascade-label">
        <input type="checkbox" bind:checked={disableCascade} class="cascade-check" />
        <span>Also remove dependent objects (CASCADE)</span>
      </label>
      {#if disableCascade}
        <div class="modal__danger-note">
          Cascade will drop everything that depends on this extension. This can't be undone without
          a backup.
        </div>
      {/if}
      {#if extensionStateOperation === "disable" && extensionStateTarget?.name === disableTarget.name && extensionState}
        <div class="modal-contract">
          <SchemaChangeStatePanel
            response={extensionState}
            title="Remove confirmation"
            tone="compact"
          />
        </div>
      {/if}
      <div class="modal__actions">
        <button class="btn-outline-sm" onclick={() => (disableTarget = null)} type="button"
          >Cancel</button
        >
        {#if extensionStateOperation === "disable" && currentConfirmToken()}
          <button
            class="btn-warning"
            onclick={retryWithConfirmation}
            disabled={disabling || connectionApplyLeaseActive}
            type="button"
          >
            {disabling ? "Confirming…" : "Confirm with token"}
          </button>
        {/if}
        <button
          class="btn-danger"
          onclick={() => confirmDisable()}
          disabled={disabling || connectionApplyLeaseActive}
          type="button"
        >
          {#if disabling}
            <span class="spinner-xs"></span> Removing…
          {:else}
            Remove{disableCascade ? " with cascade" : ""}
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .ext-page {
    padding: 1.5rem;
    max-width: 1280px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Header ── */
  .ext-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .ext-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .ext-header__icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: color-mix(in oklab, #6366f1 12%, var(--surface));
    border: 1px solid color-mix(in oklab, #6366f1 30%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #6366f1;
    flex-shrink: 0;
  }

  .ext-header__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }

  .ext-header__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .ext-stats {
    display: flex;
    align-items: center;
    gap: 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.625rem 1.25rem;
  }

  .ext-stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }

  .ext-stat__n {
    font-family: var(--font-mono);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    line-height: 1;
  }

  .ext-stat__l {
    font-size: 0.6875rem;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .ext-stat__div {
    width: 1px;
    height: 32px;
    background: var(--border);
  }

  /* ── RO notice ── */
  .ro-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  /* ── Filters ── */
  .ext-filters {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .search-wrap {
    position: relative;
    max-width: 360px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 0.5rem 2rem 0.5rem 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-primary);
    outline: none;
    font-family: var(--font-sans);
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }

  .search-input::placeholder {
    color: var(--text-muted);
  }

  .search-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--brand-subtle);
  }

  .search-clear {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px;
    display: flex;
    border-radius: 3px;
    transition: color 0.12s;
  }

  .search-clear:hover {
    color: var(--text-primary);
  }

  .filter-tabs {
    display: flex;
    gap: 4px;
  }

  .filter-tab {
    padding: 5px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .filter-tab:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .filter-tab--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .cat-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .cat-chip {
    padding: 3px 10px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .cat-chip:hover {
    color: var(--text-secondary);
    border-color: var(--border-strong);
  }

  .cat-chip--active {
    background: color-mix(in oklab, var(--cc, var(--brand)) 12%, transparent);
    border-color: color-mix(in oklab, var(--cc, var(--brand)) 35%, transparent);
    color: var(--cc, var(--brand));
  }

  .extension-contract-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .extension-contract-meta {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .contract-chip-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .contract-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .contract-chip code {
    text-transform: none;
    letter-spacing: 0;
  }

  .contract-chip--privileged {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .contract-chip--security {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .contract-chip--dependency {
    background: color-mix(in oklab, var(--brand) 10%, transparent);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .dependency-chain {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .dependency-chain__label {
    font-weight: 700;
    color: var(--text-primary);
  }

  .dependency-chain code {
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-primary);
  }

  .dependency-chain__arrow {
    color: var(--text-muted);
  }

  /* ── Grid ── */
  .ext-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 1rem;
  }

  .ext-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.25rem;
    display: flex;
    cursor: pointer;
    flex-direction: column;
    gap: 0.75rem;
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }

  .ext-card:hover {
    border-color: var(--border-strong);
    box-shadow: var(--shadow-sm);
  }

  .ext-card--installed {
    border-color: color-mix(in oklab, var(--success) 25%, var(--border));
    background: color-mix(in oklab, var(--success) 3%, var(--surface));
  }

  .ext-card--skeleton {
    pointer-events: none;
  }

  .ext-card__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .ext-icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: color-mix(in oklab, var(--ec) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--ec) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ext-card__badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    justify-content: flex-end;
  }

  .badge-installed {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    font-size: 0.625rem;
    font-weight: 700;
    color: var(--success);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .badge-migration {
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .badge-migration--pending {
    background: color-mix(in oklab, var(--brand) 12%, transparent);
    border: 1px solid var(--brand-border);
    color: var(--brand);
  }

  .badge-migration--queued {
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    color: var(--warning);
  }

  .badge-migration--review {
    background: color-mix(in oklab, var(--brand) 16%, var(--warning-subtle));
    border: 1px solid color-mix(in oklab, var(--brand) 45%, var(--warning-border));
    color: color-mix(in oklab, var(--brand) 70%, var(--warning));
  }

  .badge-migration--blocked {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    color: var(--error);
  }

  .badge-migration--applied {
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    color: var(--success);
  }

  .badge-super {
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    font-size: 0.625rem;
    font-weight: 700;
    color: var(--warning);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .badge-security,
  .badge-dependency {
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .badge-security {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    color: var(--error);
  }

  .badge-dependency {
    background: color-mix(in oklab, var(--brand) 10%, transparent);
    border: 1px solid var(--brand-border);
    color: var(--brand);
  }

  .badge-uncurated {
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ext-card__body {
    flex: 1;
  }

  .ext-card__name-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin-bottom: 5px;
    flex-wrap: wrap;
  }

  .ext-card__name {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    line-height: 1.2;
  }

  .ext-card__slug {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    padding: 1px 5px;
    border-radius: 3px;
    border: 1px solid var(--border);
  }

  .ext-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
    line-clamp: 2;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .ext-card__meta {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .cat-label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--cc) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--cc) 25%, transparent);
    color: var(--cc);
    letter-spacing: 0.02em;
  }

  .version-tag {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 3px;
  }

  .version-tag--dim {
    color: var(--text-muted);
  }

  .ext-card__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-top: 0.25rem;
    border-top: 1px solid var(--border);
  }

  .btn-docs {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    transition: all 0.12s;
  }

  .btn-docs:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-enable {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 12px;
    background: var(--brand);
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    color: #fff;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.12s;
    margin-left: auto;
  }

  .btn-enable:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-enable:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .btn-disable {
    padding: 5px 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    margin-left: auto;
    transition: all 0.12s;
  }

  .btn-disable:hover:not(:disabled) {
    border-color: var(--error-border);
    color: var(--error);
    background: var(--error-subtle);
  }

  .btn-disable:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* ── Empty states ── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-state__icon {
    opacity: 0.6;
  }

  .empty-state__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-state__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .btn-retry {
    padding: 6px 18px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.12s;
  }

  .btn-retry:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  /* ── Modals ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    animation: fade-in 0.15s ease;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 1.75rem;
    width: 100%;
    max-width: 420px;
    box-shadow: var(--shadow-xl);
    display: flex;
    flex-direction: column;
    gap: 1rem;
    animation: modal-in 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes modal-in {
    from {
      opacity: 0;
      transform: scale(0.96) translateY(8px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }

  .modal__head {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .modal__icon {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    border: 1px solid;
  }

  .modal__icon--brand {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
  }

  .modal__icon--warning {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
  }

  .modal__icon--error {
    background: var(--error-subtle);
    border-color: var(--error-border);
  }

  .modal__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
  }

  .modal__body {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }

  .modal__body code,
  .modal__body strong {
    color: var(--text-primary);
  }

  .modal__field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .modal__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .modal__input {
    padding: 7px 11px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-family: var(--font-mono);
    color: var(--text-primary);
    outline: none;
    transition: border-color 0.15s;
  }

  .modal__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--brand-subtle);
  }

  .modal__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .modal__warn {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 0.625rem 0.875rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .modal__warn svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .modal__danger-note {
    padding: 0.625rem 0.875rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    color: var(--error);
    line-height: 1.5;
  }

  .modal-contract {
    max-height: 18rem;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .modal__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding-top: 0.25rem;
    border-top: 1px solid var(--border);
  }

  .cascade-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .cascade-check {
    cursor: pointer;
  }

  .btn-outline-sm {
    padding: 6px 14px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .btn-outline-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-brand {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 16px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.12s;
  }

  .btn-brand:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-brand:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-warning {
    padding: 7px 16px;
    background: var(--warning);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.12s;
  }

  .btn-warning:hover {
    opacity: 0.88;
  }

  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 16px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.12s;
  }

  .btn-danger:hover:not(:disabled) {
    opacity: 0.88;
  }
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .spinner-xs {
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
    flex-shrink: 0;
  }

  /* ── Detail panel ── */
  .detail-backdrop {
    display: none;
  }

  .detail-panel {
    display: none;
  }

  @media (min-width: 769px) {
    .detail-backdrop {
      display: block;
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(6px) saturate(1.1);
      -webkit-backdrop-filter: blur(6px) saturate(1.1);
      z-index: 40;
      animation: fade-in 0.18s ease both;
    }

    .detail-panel {
      display: flex;
      flex-direction: column;
      gap: 1.125rem;
      position: fixed;
      top: 0;
      right: 0;
      height: 100dvh;
      width: 320px;
      background: var(--surface);
      border-left: 1px solid var(--border);
      box-shadow: var(--shadow-xl);
      z-index: 41;
      padding: 1.5rem 1.25rem;
      overflow-y: auto;
      animation: panel-slide-in 0.22s cubic-bezier(0.16, 1, 0.3, 1) both;
    }

    @keyframes panel-slide-in {
      from {
        transform: translateX(100%);
        opacity: 0;
      }
      to {
        transform: translateX(0);
        opacity: 1;
      }
    }
  }

  .detail-close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      color 0.12s,
      border-color 0.12s;
  }

  .detail-close:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .dp-icon {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    background: color-mix(in oklab, var(--ec) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--ec) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .dp-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .dp-title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
    letter-spacing: -0.02em;
  }

  .dp-slug {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 2px 6px;
    width: fit-content;
  }

  .dp-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .dp-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }

  .dp-rows {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }

  .dp-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--border);
    gap: 0.5rem;
  }

  .dp-row:last-child {
    border-bottom: none;
  }

  .dp-row__label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
    white-space: nowrap;
  }

  .dp-row__val {
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-family: var(--font-mono);
  }

  .dp-dependencies {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }

  .dp-dependencies h3 {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .dp-docs-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    transition:
      border-color 0.12s,
      color 0.12s;
  }

  .dp-docs-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .dp-actions {
    margin-top: auto;
    padding-top: 1rem;
    border-top: 1px solid var(--border);
  }

  .bool-chip {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 1px 8px;
    border-radius: 999px;
    border: 1px solid;
  }

  .bool-chip--yes {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  .bool-chip--no {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 640px) {
    .ext-page {
      padding: 1rem;
    }
    .ext-grid {
      grid-template-columns: 1fr;
    }
    .ext-header {
      flex-direction: column;
      align-items: flex-start;
    }
    .ext-stats {
      align-self: stretch;
      justify-content: center;
    }
  }
</style>
