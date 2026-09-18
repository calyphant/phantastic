<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, getContext } from "svelte";
  import { goto, invalidate } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { ConnectionResponse } from "$lib/api";
  import type { TeamsWorkspaceSecurityPolicyResponse } from "$lib/api/types";
  import { connectionStatusColor, connectionStatusLabel, WORKSPACE_SECURITY_POLICY_CONTEXT_KEY } from "./shared";

  const workspaceSecurityPolicyCtx = getContext<{ current: TeamsWorkspaceSecurityPolicyResponse | null } | undefined>(
    WORKSPACE_SECURITY_POLICY_CONTEXT_KEY
  );

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection as ConnectionResponse);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);

  // UI state
  let refreshing = $state(false);
  let pinging = $state(false);
  let pingResult = $state<{ success: boolean; message: string } | null>(null);
  let confirmDelete = $state(false);
  let deleting = $state(false);
  let editingName = $state(false);
  let nameInput = $state("");
  let savingName = $state(false);
  let keepAlive = $state(false);
  let savingKeepAlive = $state(false);

  // Default schema (PATCH /{id})
  let editingSchema = $state(false);
  let schemaInput = $state("");
  let savingSchema = $state(false);

  // SSL mode switch (POST /{id}/ssl-mode)
  let switchingSslMode = $state(false);

  // CA bundle (POST/DELETE /{id}/ca-bundle)
  let uploadingCaBundle = $state(false);
  let removingCaBundle = $state(false);
  let confirmRemoveCaBundle = $state(false);
  let caBundleFileInput: HTMLInputElement | undefined = $state();

  $effect(() => {
    if (conn) {
      if (!editingName) nameInput = conn.name;
      if (!editingSchema) schemaInput = conn.default_schema;
      keepAlive = conn.keep_alive_enabled;
    }
  });

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // Derived helpers
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const canManageExtensions = $derived(conn?.capabilities?.privileges?.can_manage_extensions !== false);
  const canCreateSchema = $derived(conn?.capabilities?.privileges?.can_create_schema !== false);
  const currentRole = $derived(conn?.capabilities?.privileges?.current_role ?? "unknown");
  const missingRoles = $derived(conn?.capabilities?.privileges?.missing_roles ?? []);
  const privilegeWarnings = $derived(conn?.capabilities?.privileges?.privilege_warnings ?? []);
  const sslAdvisory = $derived(conn?.capabilities?.ssl_advisory ?? null);

  const workspaceSecurityPolicy = $derived(workspaceSecurityPolicyCtx?.current ?? null);

  // Per the ConnectionResponse Shape Reference in connections.md — layers are additive
  // (system → EXTRA_CA_BUNDLE_PATH → shipped provider bundle → workspace bundle →
  // per-connection bundle), so the display always leads with "system".
  const trustChainLabel = $derived((): string | null => {
    const workspaceFp = workspaceSecurityPolicy?.ca_bundle_fingerprint;
    const connectionFp = conn?.ca_bundle_fingerprint;
    if (!workspaceSecurityPolicy) return null; // couldn't fetch (not owner) — fall back to the simpler display below
    const parts = ["system"];
    if (workspaceFp) parts.push(`workspace sha256:${workspaceFp.slice(0, 8)}…`);
    if (connectionFp) parts.push(`connection sha256:${connectionFp.slice(0, 8)}…`);
    if (parts.length === 1) parts.push("provider");
    return parts.join(" + ");
  });

  async function ping() {
    pinging = true;
    pingResult = null;
    try {
      const result = await api.engine.connections.ping(connId);
      if (result.ok) {
        pingResult = result.data;
        if (result.data.success) {
          toast.success("Database is alive", result.data.message);
        } else {
          toast.error("Ping failed", result.data.message);
        }
      } else {
        pingResult = { success: false, message: result.error.error ?? "Ping failed" };
        scopedToast(result.meta.status, "Ping failed", result.error.error ?? "Couldn't reach the database.");
      }
    } catch {
      pingResult = { success: false, message: "Network error" };
    } finally {
      pinging = false;
    }
  }

  async function refresh() {
    refreshing = true;
    try {
      const result = await api.engine.connections.refresh(connId);
      if (result.ok) {
        toast.success("Connection refreshed", "Capabilities and status updated.");
        await invalidate("app:connection");
      } else {
        scopedToast(result.meta.status, "Refresh failed", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error during refresh");
    } finally {
      refreshing = false;
    }
  }

  async function saveName() {
    if (!nameInput.trim() || nameInput === conn?.name) {
      editingName = false;
      nameInput = conn?.name ?? "";
      return;
    }
    savingName = true;
    try {
      const result = await api.engine.connections.update(connId, { name: nameInput.trim() });
      if (result.ok) {
        toast.success("Name updated");
        editingName = false;
        await invalidate("app:connection");
      } else {
        scopedToast(result.meta.status, "Couldn't save name", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingName = false;
    }
  }

  async function saveSchema() {
    const next = schemaInput.trim();
    if (!next || next === conn?.default_schema) {
      editingSchema = false;
      schemaInput = conn?.default_schema ?? "";
      return;
    }
    if (!/^[a-zA-Z0-9_]{1,63}$/.test(next)) {
      toast.error("Invalid schema", "Use 1-63 letters, digits, or underscores.");
      return;
    }
    savingSchema = true;
    try {
      const result = await api.engine.connections.update(connId, { default_schema: next });
      if (result.ok) {
        toast.success("Default schema updated");
        editingSchema = false;
        await invalidate("app:connection");
      } else {
        scopedToast(result.meta.status, "Couldn't save schema", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingSchema = false;
    }
  }

  async function switchSslMode(mode: "verify-full" | "verify-ca" | "require") {
    switchingSslMode = true;
    try {
      const result = await api.engine.connections.switchSslMode(connId, { sslmode: mode });
      if (result.ok) {
        toast.success("SSL mode updated", `Switched to sslmode=${mode}.`);
        await invalidate("app:connection");
      } else {
        const cls = api.engine.connections.classifySslModeFailure(result);
        if (cls === "workspace_policy_verify_full_required") {
          toast.error("Workspace policy", "This workspace requires sslmode=verify-full.");
        } else if (cls === "workspace_policy_ca_bundle_pinning_required") {
          toast.error(
            "Pinned CA required",
            "This workspace requires a pinned CA before switching to verify-full. Upload a CA bundle first."
          );
        } else if (cls === "connection_test_failed") {
          toast.error("SSL mode switch failed", result.error.error ?? "The new mode couldn't connect.");
        } else if (cls === "invariant_violation") {
          toast.error("Something went wrong", "This looks like a bug — please report it.");
        } else {
          scopedToast(result.meta.status, "Couldn't switch SSL mode", result.error.error ?? "Try again.");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      switchingSslMode = false;
    }
  }

  function pickCaBundleFile() {
    caBundleFileInput?.click();
  }

  async function onCaBundleFileSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    uploadingCaBundle = true;
    try {
      const pem = await file.text();
      const result = await api.engine.connections.uploadCaBundle(connId, { pem });
      if (result.ok) {
        toast.success("CA bundle uploaded", "This connection now pins that CA for verify-full/verify-ca.");
        await invalidate("app:connection");
      } else {
        const cls = api.engine.connections.classifyCaBundleUploadFailure(result);
        if (cls === "ca_bundle_invalid_pem") {
          toast.error("Invalid CA bundle", "That file didn't parse as a PEM-encoded certificate.");
        } else if (cls === "ca_bundle_too_large") {
          toast.error("CA bundle too large", "PEM must be 32 KiB or smaller.");
        } else if (cls === "connection_test_failed") {
          toast.error("CA bundle rejected", result.error.error ?? "The connection failed to verify against this CA.");
        } else {
          scopedToast(result.meta.status, "Couldn't upload CA bundle", result.error.error ?? "Try again.");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      uploadingCaBundle = false;
    }
  }

  async function removeCaBundle() {
    removingCaBundle = true;
    try {
      const result = await api.engine.connections.deleteCaBundle(connId);
      if (result.ok) {
        toast.success("Pinned CA removed", "Trust now falls back to the system + provider bundle.");
        confirmRemoveCaBundle = false;
        await invalidate("app:connection");
      } else {
        const cls = api.engine.connections.classifyCaBundleDeleteFailure(result);
        if (cls === "workspace_policy_ca_bundle_pinning_required") {
          toast.error(
            "Workspace policy",
            "This workspace requires a pinned CA on verify-full connections — change the policy first."
          );
        } else {
          scopedToast(result.meta.status, "Couldn't remove CA bundle", result.error.error ?? "Try again.");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      removingCaBundle = false;
    }
  }

  async function toggleKeepAlive() {
    const newVal = !keepAlive;
    savingKeepAlive = true;
    try {
      const result = await api.engine.connections.update(connId, {
        keep_alive_enabled: newVal,
        keep_alive_interval_seconds: newVal ? 300 : undefined,
      });
      if (result.ok) {
        keepAlive = newVal;
        toast.success(
          newVal ? "Keep-alive enabled" : "Keep-alive disabled",
          newVal ? "Database will be pinged every 5 minutes." : "Pings stopped."
        );
      } else {
        scopedToast(result.meta.status, "Couldn't update keep-alive", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingKeepAlive = false;
    }
  }

  async function deleteConnection() {
    deleting = true;
    try {
      const result = await api.engine.connections.delete(connId);
      if (result.ok) {
        toast.success("Connection removed");
        goto(`/w/${slug}/connections`);
      } else {
        scopedToast(result.meta.status, "Couldn't remove connection", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      deleting = false;
    }
  }

  function cloudProviderLabel(p: string) {
    const labels: Record<string, string> = {
      neon: "Neon Serverless",
      supabase: "Supabase",
      railway: "Railway",
      render: "Render",
      aws_rds: "AWS RDS",
      google_cloud_sql: "Google Cloud SQL",
      azure: "Azure Database",
      aiven: "Aiven",
      local: "Local / Self-hosted",
      unknown: "Managed / Custom PostgreSQL",
    };
    return labels[p] ?? "Managed / Custom PostgreSQL";
  }

  function pgMajor(version: string): string {
    const m = /(\d+)/.exec(version);
    return m ? m[1] : version;
  }

  // Extensions installed
  const installedExtensions = $derived(conn?.capabilities?.extensions ?? []);

  onMount(() => {
    nameInput = conn?.name ?? "";
    keepAlive = conn?.keep_alive_enabled ?? false;
  });

  function handleNameKey(e: KeyboardEvent) {
    if (e.key === "Enter") saveName();
    if (e.key === "Escape") { editingName = false; nameInput = conn?.name ?? ""; }
  }

  function focus(node: HTMLInputElement) {
    node.focus();
  }
</script>

<div class="overview-page">
  <!-- ── Top area: quick stats + actions ── -->
  <div class="overview-top">
    <div class="overview-top__left">
      <!-- Big status indicator -->
      <div class="status-hero" style="--sc: {connectionStatusColor(conn?.status)}">
        <div class="status-hero__ring">
          <div class="status-hero__dot" class:pulse-anim={conn?.status === 'active'}></div>
        </div>
        <div class="status-hero__text">
          <span class="status-hero__state">{
            conn?.status === 'active' ? 'Running' : connectionStatusLabel(conn?.status)
          }</span>
          <span class="status-hero__sub">Last seen: {conn?.last_connected_at
            ? new Date(conn.last_connected_at).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
            : "Never"
          }</span>
        </div>
      </div>
    </div>

    <!-- Action bar -->
    <div class="action-bar">
      <button
        class="action-btn"
        onclick={ping}
        disabled={pinging}
        title="Send a ping to check if the database is responding"
      >
        {#if pinging}
          <span class="spinner-xs"></span>
        {:else}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.2"/>
            <circle cx="7" cy="7" r="2" stroke="currentColor" stroke-width="1.2"/>
            <path d="M7 2v1.5M7 10.5V12M2 7h1.5M10.5 7H12" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        {/if}
        Ping
      </button>
      <button
        class="action-btn"
        onclick={refresh}
        disabled={refreshing}
        title="Re-test connection and refresh capabilities"
      >
        {#if refreshing}
          <span class="spinner-xs"></span>
        {:else}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M12 7A5 5 0 1 1 7 2M12 2v3.5H8.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        {/if}
        Refresh
      </button>
      <a href="/w/{slug}/connections/{connId}/schema" class="action-btn action-btn--primary">
        Open Schema →
      </a>
    </div>
  </div>

  <!-- Ping result inline -->
  {#if pingResult}
    <div class="ping-result" class:ping-result--ok={pingResult.success} class:ping-result--fail={!pingResult.success}>
      {#if pingResult.success}
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
          <path d="M4.5 7l2 2 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      {:else}
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
          <path d="M4.5 4.5l5 5M9.5 4.5l-5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
      {/if}
      <span>{pingResult.message}</span>
    </div>
  {/if}

  <!-- ── Main grid ── -->
  <div class="overview-grid">

    <!-- Connection details card -->
    <div class="info-card">
      <div class="info-card__head">
        <h2 class="info-card__title">Connection details</h2>
        <button
          type="button"
          class="edit-btn"
          onclick={() => { editingName = true; nameInput = conn?.name ?? ""; }}
          title="Edit connection name"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M9.5 1.5L11.5 3.5 4 11H2v-2L9.5 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
          </svg>
          Edit
        </button>
      </div>

      <div class="detail-rows">
        <!-- Name -->
        <div class="detail-row">
          <span class="detail-row__label">Name</span>
          {#if editingName}
            <div class="name-edit">
              <input
                type="text"
                bind:value={nameInput}
                class="name-input"
                onkeydown={handleNameKey}
                maxlength="80"
                use:focus
              />
              <button class="name-save-btn" onclick={saveName} disabled={savingName}>
                {savingName ? "Saving…" : "Save"}
              </button>
              <button class="name-cancel-btn" onclick={() => { editingName = false; nameInput = conn?.name ?? ""; }}>✕</button>
            </div>
          {:else}
            <span class="detail-row__val">{conn?.name}</span>
          {/if}
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Host</span>
          <span class="detail-row__val mono">{conn?.host}</span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Port</span>
          <span class="detail-row__val mono">{conn?.port}</span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Database</span>
          <span class="detail-row__val mono">{conn?.database}</span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Default schema</span>
          {#if editingSchema}
            <div class="name-edit">
              <input
                type="text"
                bind:value={schemaInput}
                class="name-input mono"
                onkeydown={(e) => {
                  if (e.key === "Enter") saveSchema();
                  if (e.key === "Escape") { editingSchema = false; schemaInput = conn?.default_schema ?? ""; }
                }}
                maxlength="63"
                use:focus
              />
              <button class="name-save-btn" onclick={saveSchema} disabled={savingSchema}>
                {savingSchema ? "Saving…" : "Save"}
              </button>
              <button class="name-cancel-btn" onclick={() => { editingSchema = false; schemaInput = conn?.default_schema ?? ""; }}>✕</button>
            </div>
          {:else}
            <button type="button" class="schema-edit-trigger" onclick={() => { editingSchema = true; schemaInput = conn?.default_schema ?? ""; }} title="Edit default schema">
              <span class="detail-row__val mono">{conn?.default_schema}</span>
              <svg width="11" height="11" viewBox="0 0 13 13" fill="none">
                <path d="M9.5 1.5L11.5 3.5 4 11H2v-2L9.5 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
              </svg>
            </button>
          {/if}
        </div>

        <div class="detail-row">
          <span class="detail-row__label">PostgreSQL</span>
          <span class="detail-row__val">
            {#if conn?.pg_version}
              <span class="pg-version-main">v{pgMajor(conn.pg_version)}</span>
              <span class="pg-version-full">({conn.pg_version.split(" ")[1] ?? conn.pg_version})</span>
            {:else}
              Unknown
            {/if}
          </span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Provider</span>
          <span class="detail-row__val">{cloudProviderLabel(conn?.cloud_provider ?? "unknown")}</span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Connected</span>
          <span class="detail-row__val">{conn?.created_at
            ? new Date(conn.created_at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
            : "—"
          }</span>
        </div>
      </div>
    </div>

    <!-- Privileges card -->
    <div class="info-card">
      <div class="info-card__head">
        <h2 class="info-card__title">Permissions</h2>
        {#if isReadOnly}
          <span class="badge-warn">Read-only</span>
        {:else}
          <span class="badge-ok">Write access</span>
        {/if}
      </div>

      <div class="detail-rows">
        <div class="detail-row">
          <span class="detail-row__label">Role</span>
          <span class="detail-row__val mono">{currentRole}</span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Can write</span>
          <span class="detail-row__val">
            <span class="bool-chip" class:bool-chip--yes={!isReadOnly} class:bool-chip--no={isReadOnly}>
              {isReadOnly ? "No" : "Yes"}
            </span>
          </span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Create schema</span>
          <span class="detail-row__val">
            <span class="bool-chip" class:bool-chip--yes={canCreateSchema} class:bool-chip--no={!canCreateSchema}>
              {canCreateSchema ? "Yes" : "No"}
            </span>
          </span>
        </div>

        <div class="detail-row">
          <span class="detail-row__label">Manage extensions</span>
          <span class="detail-row__val">
            <span class="bool-chip" class:bool-chip--yes={canManageExtensions} class:bool-chip--no={!canManageExtensions}>
              {canManageExtensions ? "Yes" : "No"}
            </span>
          </span>
        </div>

        {#if missingRoles.length > 0}
          <div class="detail-row detail-row--col">
            <span class="detail-row__label">Missing roles</span>
            <div class="missing-roles">
              {#each missingRoles as role (role)}
                <code class="role-chip">{role}</code>
              {/each}
            </div>
          </div>
        {/if}

        {#if privilegeWarnings.length > 0}
          <div class="detail-row detail-row--col">
            <span class="detail-row__label">Warnings</span>
            <div class="priv-warnings-list">
              {#each privilegeWarnings as warning (warning)}
                <div class="priv-warning-item">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M6 1.5L10.5 10H1.5L6 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
                    <path d="M6 4.5v2.5M6 8.5v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                  </svg>
                  <span>{warning}</span>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      </div>

      {#if isReadOnly}
        <div class="read-only-box">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M7 1.5L11.5 11H2.5L7 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/>
            <path d="M7 5.5v2.5M7 10v.5" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
          <p>
            This role can only read data. You won't be able to edit schemas, run migrations, or change data.
            That's totally fine for browsing — but to unlock the full toolset, connect with a role that has
            <code>CREATE</code> and <code>ALTER</code> privileges.
          </p>
        </div>
      {/if}
    </div>

    <!-- Security card -->
    <div class="info-card">
      <div class="info-card__head">
        <h2 class="info-card__title">Security</h2>
        {#if conn?.ca_bundle_fingerprint}
          <span class="badge-ok">Pinned CA</span>
        {/if}
      </div>

      {#if sslAdvisory}
        <div class="ssl-advisory-box ssl-advisory-box--{sslAdvisory.severity}">
          <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
            <path d="M7 1.5L12 11H2L7 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
            <path d="M7 5.5v3M7 10v.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
          </svg>
          <div class="ssl-advisory-box__body">
            <p>{sslAdvisory.message}</p>
            <button
              type="button"
              class="ssl-advisory-box__btn"
              onclick={() => switchSslMode("verify-full")}
              disabled={switchingSslMode}
            >
              {switchingSslMode ? "Switching…" : "Switch to sslmode=verify-full"}
            </button>
          </div>
        </div>
      {:else}
        <p class="info-card__desc">No SSL advisories — this connection isn't using a weaker sslmode than recommended.</p>
      {/if}

      <div class="detail-rows">
        {#if trustChainLabel()}
          <div class="detail-row">
            <span class="detail-row__label">Trust</span>
            <span class="detail-row__val mono">{trustChainLabel()}</span>
          </div>
        {/if}
        <div class="detail-row detail-row--col">
          <span class="detail-row__label">Pinned CA (this connection)</span>
          {#if conn?.ca_bundle_fingerprint}
            <div class="ca-bundle-row">
              <code class="ca-fingerprint">sha256:{conn.ca_bundle_fingerprint.slice(0, 12)}…</code>
              <button type="button" class="ca-btn" onclick={pickCaBundleFile} disabled={uploadingCaBundle}>
                {uploadingCaBundle ? "Uploading…" : "Rotate"}
              </button>
              {#if confirmRemoveCaBundle}
                <button type="button" class="ca-btn ca-btn--danger" onclick={removeCaBundle} disabled={removingCaBundle}>
                  {removingCaBundle ? "Removing…" : "Confirm remove"}
                </button>
                <button type="button" class="ca-btn" onclick={() => (confirmRemoveCaBundle = false)}>Cancel</button>
              {:else}
                <button type="button" class="ca-btn ca-btn--danger" onclick={() => (confirmRemoveCaBundle = true)}>Remove</button>
              {/if}
            </div>
          {:else}
            <div class="ca-bundle-row">
              <span class="detail-row__val">None — using system + provider trust</span>
              <button type="button" class="ca-btn" onclick={pickCaBundleFile} disabled={uploadingCaBundle}>
                {uploadingCaBundle ? "Uploading…" : "Upload CA bundle"}
              </button>
            </div>
          {/if}
          <input
            type="file"
            accept=".pem,.crt,text/plain"
            class="ca-file-input"
            bind:this={caBundleFileInput}
            onchange={onCaBundleFileSelected}
          />
        </div>
      </div>
    </div>

    <!-- Capabilities card -->
    <div class="info-card">
      <div class="info-card__head">
        <h2 class="info-card__title">Extensions detected</h2>
        <a href="/w/{slug}/connections/{connId}/extensions" class="view-link">Manage →</a>
      </div>

      <div class="extensions-grid">
        {#if installedExtensions.length === 0}
          <div class="ext-empty">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M8 1.5L14.5 5v6L8 14.5 1.5 11V5L8 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
              <circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.2"/>
            </svg>
            <span>No extensions installed yet.</span>
            <a href="/w/{slug}/connections/{connId}/extensions">Browse available →</a>
          </div>
        {:else}
          {#each installedExtensions.slice(0, 6) as ext (typeof ext === 'string' ? ext : (ext as {name: string}).name)}
            {@const extName = typeof ext === 'string' ? ext : (ext as {name: string}).name}
            <div class="ext-item ext-item--active" style="--ec: var(--brand)">
              <div class="ext-item__dot"></div>
              <div class="ext-item__info">
                <span class="ext-item__name">{extName}</span>
              </div>
              <span class="ext-item__status">Installed</span>
            </div>
          {/each}
        {/if}
      </div>

      {#if installedExtensions.length > 6}
        <p class="ext-more">
          +{installedExtensions.length - 6} more installed.
          <a href="/w/{slug}/connections/{connId}/extensions">View all →</a>
        </p>
      {/if}
    </div>

    <!-- Keep-alive card -->
    <div class="info-card">
      <div class="info-card__head">
        <h2 class="info-card__title">Keep-alive</h2>
        <span class="tier-badge">Builder+</span>
      </div>
      <p class="info-card__desc">
        Cloud databases like Neon, Supabase free tier, and Railway go to sleep after a few minutes of
        inactivity. Keep-alive sends a ping every 5 minutes to stop that from happening.
        Handy if you're building something and hate waiting for your DB to wake up.
      </p>
      <div class="keepalive-row">
        <div class="keepalive-row__info">
          <span class="keepalive-row__label">
            {keepAlive ? "Enabled — pinging every 5 min" : "Disabled"}
          </span>
          {#if conn?.last_connected_at && keepAlive}
            <span class="keepalive-row__sub">Next ping in ~{Math.max(0, 5 - Math.floor((Date.now() - new Date(conn.last_connected_at).getTime()) / 60000))} min</span>
          {/if}
        </div>
        <button
          type="button"
          class="ka-toggle"
          class:ka-toggle--on={keepAlive}
          title={savingKeepAlive ? "Saving…" : "Toggle keep-alive"}
          aria-label="Toggle keep-alive"
          aria-checked={keepAlive}
          role="switch"
          onclick={toggleKeepAlive}
          disabled={savingKeepAlive}
        >
          <span class="ka-toggle__icon ka-toggle__icon--off" aria-hidden="true">
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <path d="M2.2 2.2l6.6 6.6M8.8 2.2l-6.6 6.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </span>
          <span class="ka-toggle__icon ka-toggle__icon--on" aria-hidden="true">
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <path d="M2 5.8 4.2 8 9 3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
          <span class="ka-toggle__thumb" aria-hidden="true"></span>
        </button>
      </div>
    </div>

    <!-- Quick links card -->
    <div class="info-card info-card--wide">
      <div class="info-card__head">
        <h2 class="info-card__title">Jump in</h2>
      </div>
      <div class="quicklinks">
        {#each [
          {
            href: `/w/${slug}/connections/${connId}/schema`,
            icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><rect x="1" y="2" width="16" height="4" rx="1" stroke="var(--brand)" stroke-width="1.3"/><rect x="1" y="8.5" width="7" height="4" rx="1" stroke="var(--dv-column)" stroke-width="1.3"/><rect x="10" y="8.5" width="7" height="4" rx="1" stroke="var(--dv-relation)" stroke-width="1.3"/><rect x="1" y="14" width="4" height="2.5" rx="0.75" stroke="var(--dv-index)" stroke-width="1.3"/></svg>`,
            label: "Schema editor",
            desc: "Browse tables, columns, indexes, and constraints. Edit with DDL preview.",
            disabled: false,
          },
          {
            href: `/w/${slug}/connections/${connId}/queries`,
            icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M2 4.5h14M2 9h9M2 13.5h6" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round"/><circle cx="14" cy="13" r="3" stroke="var(--success)" stroke-width="1.3"/><path d="M16.2 15.2l1.5 1.5" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round"/></svg>`,
            label: "SQL editor",
            desc: "Write and run queries, or ask AI to write SQL for you. Explain plans, stream big results, save your favorites.",
            disabled: false,
          },
          {
            href: `/w/${slug}/connections/${connId}/tables`,
            icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><rect x="1" y="1" width="16" height="16" rx="1.5" stroke="var(--dv-table)" stroke-width="1.3"/><path d="M1 6h16M6 6v11" stroke="var(--dv-table)" stroke-width="1.3"/></svg>`,
            label: "Data editor",
            desc: "Browse, filter, edit rows. Bulk operations, import CSV, export data.",
            disabled: false,
          },
          {
            href: `/w/${slug}/connections/${connId}/migrations`,
            icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M2 9h14M10 4l5 5-5 5" stroke="var(--warning)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
            label: "Migrations",
            desc: "Track schema changes, apply or roll back migrations with full SQL preview.",
            disabled: isReadOnly || conn?.lifecycle_state === "baseline_required",
            lockLabel: conn?.lifecycle_state === "baseline_required" ? "Baseline required" : "Read-only",
          },
          {
            href: `/w/${slug}/connections/${connId}/monitoring`,
            icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M1 13l4-5 4 3 4-7 4 4" stroke="var(--info)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
            label: "Monitoring",
            desc: "Check table sizes, cache hits, slow queries, locks, and index health.",
            disabled: false,
          },
        ] as item (item.href)}
          <a
            href={item.disabled ? undefined : item.href}
            class="quicklink"
            class:quicklink--disabled={item.disabled}
            aria-disabled={item.disabled}
            role={item.disabled ? "presentation" : "link"}
          >
            <div class="quicklink__icon">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html item.icon}
            </div>
            <div class="quicklink__body">
              <p class="quicklink__label">
                {item.label}
                {#if item.disabled}
                  <span class="quicklink__lock">
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <rect x="0.5" y="4.5" width="9" height="5" rx="1" stroke="currentColor" stroke-width="0.9"/>
                      <path d="M2.5 4.5v-1a2.5 2.5 0 0 1 5 0v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
                    </svg>
                    {(item as { lockLabel?: string }).lockLabel ?? "Read-only"}
                  </span>
                {/if}
              </p>
              <p class="quicklink__desc">{item.desc}</p>
            </div>
            {#if !item.disabled}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="quicklink__arrow">
                <path d="M3 7h8M7 3l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            {/if}
          </a>
        {/each}
      </div>
    </div>

    <!-- Danger zone card -->
    <div class="info-card info-card--danger">
      <div class="info-card__head">
        <h2 class="info-card__title info-card__title--danger">Danger zone</h2>
      </div>
      <p class="info-card__desc">
        Removing this connection disconnects the database from your workspace. Your actual data stays
        completely safe — nothing on the database side gets deleted. You can reconnect any time.
      </p>

      {#if confirmDelete}
        <div class="danger-confirm">
          <p class="danger-confirm__text">
            Are you sure? This removes <strong>{conn?.name}</strong> from your workspace.
          </p>
          <div class="danger-confirm__actions">
            <button
              class="btn-danger"
              onclick={deleteConnection}
              disabled={deleting}
            >
              {deleting ? "Removing…" : "Yes, remove it"}
            </button>
            <button class="btn-ghost-sm" onclick={() => (confirmDelete = false)}>Cancel</button>
          </div>
        </div>
      {:else}
        <button class="btn-remove" onclick={() => (confirmDelete = true)}>
          Remove this connection
        </button>
      {/if}
    </div>

  </div>
</div>

<style>
  .overview-page {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Top strip ── */
  .overview-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .status-hero {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .status-hero__ring {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--sc) 12%, transparent);
    border: 2px solid color-mix(in oklab, var(--sc) 30%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .status-hero__dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--sc);
  }

  .status-hero__dot.pulse-anim {
    animation: hero-pulse 2s ease-in-out infinite;
  }

  @keyframes hero-pulse {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--sc) 40%, transparent); }
    50% { box-shadow: 0 0 0 6px color-mix(in oklab, var(--sc) 0%, transparent); }
  }

  .status-hero__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .status-hero__state {
    font-family: var(--font-mono);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--sc);
    line-height: 1;
    letter-spacing: -0.02em;
  }

  .status-hero__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .action-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    text-decoration: none;
    white-space: nowrap;
    transition: border-color 0.15s, color 0.15s, background 0.15s;
  }

  .action-btn:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .action-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .action-btn--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }

  .action-btn--primary:hover {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
    color: #fff;
  }

  /* Ping result */
  .ping-result {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.5rem 0.875rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    border: 1px solid;
    animation: slide-in 0.2s var(--ease-out) both;
  }

  .ping-result--ok {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  .ping-result--fail {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  @keyframes slide-in {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: translateY(0); }
  }

  /* ── Grid ── */
  .overview-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 1rem;
  }

  /* ── Info card ── */
  .info-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .info-card--wide {
    grid-column: 1 / -1;
  }

  .info-card--danger {
    border-color: color-mix(in oklab, var(--error) 30%, var(--border));
  }

  .info-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .info-card__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .info-card__title--danger { color: var(--error); }

  .info-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.6;
    margin: 0;
    padding: 1rem 1.25rem;
  }

  .view-link {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--brand);
    text-decoration: none;
    transition: color 0.15s;
    white-space: nowrap;
  }

  .view-link:hover { color: var(--brand-hover); }

  .edit-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
    font-family: var(--font-sans);
  }

  .edit-btn:hover { color: var(--text-primary); border-color: var(--border-strong); }

  /* ── Detail rows ── */
  .detail-rows {
    display: flex;
    flex-direction: column;
  }

  .detail-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.625rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .detail-row:last-child { border-bottom: none; }

  .detail-row--col {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.375rem;
  }

  .detail-row__label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .detail-row__val {
    font-size: 0.8125rem;
    color: var(--text-primary);
    text-align: right;
    word-break: break-word;
  }

  .detail-row__val.mono {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  /* Name edit */
  .name-edit {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
  }

  .name-input {
    flex: 1;
    padding: 4px 8px;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--brand);
    border-radius: var(--radius-sm);
    outline: none;
    box-shadow: 0 0 0 2px var(--focus-ring);
    min-width: 0;
  }

  .name-save-btn {
    padding: 4px 10px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
  }

  .name-save-btn:disabled { opacity: 0.6; cursor: not-allowed; }

  .name-cancel-btn {
    padding: 4px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    cursor: pointer;
    font-size: 0.75rem;
    font-family: var(--font-sans);
  }

  /* Badges */
  .badge-ok {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--success-subtle);
    color: var(--success);
    border: 1px solid var(--success-border);
  }

  .badge-warn {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--warning-subtle);
    color: var(--warning);
    border: 1px solid var(--warning-border);
  }

  .tier-badge {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--success-subtle);
    color: var(--success);
    border: 1px solid var(--success-border);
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

  .missing-roles {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .role-chip {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    padding: 1px 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    color: var(--text-secondary);
  }

  .read-only-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 1.25rem 1.25rem;
    padding: 0.75rem 1rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .read-only-box svg { flex-shrink: 0; margin-top: 2px; }

  .read-only-box p { margin: 0; }

  .read-only-box code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: rgba(0,0,0,0.1);
    padding: 1px 4px;
    border-radius: 3px;
  }

  /* ── Security card ── */
  .schema-edit-trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    color: inherit;
    font-family: inherit;
  }
  .schema-edit-trigger svg { color: var(--text-muted); opacity: 0; transition: opacity 0.12s; }
  .schema-edit-trigger:hover svg { opacity: 1; }

  .ssl-advisory-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 1.25rem 1rem;
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    border: 1px solid;
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .ssl-advisory-box--warning {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .ssl-advisory-box--info {
    background: var(--info-subtle);
    border-color: var(--info-border);
    color: var(--info);
  }

  .ssl-advisory-box--critical {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .ssl-advisory-box svg { flex-shrink: 0; margin-top: 2px; }
  .ssl-advisory-box__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.5rem; }
  .ssl-advisory-box__body p { margin: 0; color: var(--text-secondary); }

  .ssl-advisory-box__btn {
    align-self: flex-start;
    padding: 0.3125rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
    color: inherit;
    background: var(--surface);
    border: 1px solid currentColor;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .ssl-advisory-box__btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .ca-bundle-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ca-fingerprint {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
  }

  .ca-btn {
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .ca-btn:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .ca-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .ca-btn--danger { color: var(--error); border-color: var(--error-border); }
  .ca-btn--danger:hover:not(:disabled) { background: var(--error-subtle); }

  .ca-file-input { display: none; }

  /* ── Extensions ── */
  .extensions-grid {
    display: flex;
    flex-direction: column;
  }

  .ext-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0.625rem 1.25rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }

  .ext-item:last-child { border-bottom: none; }

  .ext-item__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--border-strong);
    flex-shrink: 0;
    transition: background 0.15s;
  }

  .ext-item--active .ext-item__dot {
    background: var(--ec);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--ec) 20%, transparent);
  }

  .ext-item__info {
    flex: 1;
    min-width: 0;
  }

  .ext-item__name {
    display: block;
    font-size: 0.8125rem;
    font-weight: 500;
    font-family: var(--font-mono);
    color: var(--text-primary);
    margin-bottom: 1px;
  }

  .ext-item--active .ext-item__name { color: var(--ec); }

  .ext-item__status {
    font-size: 0.6875rem;
    font-weight: 500;
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .ext-item--active .ext-item__status {
    color: var(--ec);
    font-weight: 600;
  }

  .ext-more {
    font-size: 0.75rem;
    color: var(--text-muted);
    padding: 0.625rem 1.25rem;
    margin: 0;
    border-top: 1px solid var(--border);
  }

  .ext-more a { color: var(--brand); text-decoration: none; }

  .ext-empty {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 1rem 1.25rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .ext-empty a {
    color: var(--brand);
    text-decoration: none;
    margin-left: auto;
    font-weight: 500;
  }

  .ext-empty a:hover { color: var(--brand-hover); }

  /* ── Keep-alive ── */
  .keepalive-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
  }

  .keepalive-row__info {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .keepalive-row__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-primary);
  }

  .keepalive-row__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  /* Toggle switch */
  .ka-toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    width: 56px;
    height: 30px;
    padding: 0 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in oklab, var(--border-strong) 88%, white);
    background:
      radial-gradient(circle at 22% 50%, color-mix(in oklab, var(--text-muted) 16%, transparent) 0 10px, transparent 11px),
      var(--surface-elevated);
    box-shadow: inset 0 1px 0 color-mix(in oklab, var(--surface) 78%, white), var(--shadow-xs);
    cursor: pointer;
    flex-shrink: 0;
    transition: border-color 0.2s, background 0.25s ease, box-shadow 0.2s;
  }

  .ka-toggle:hover:not(:disabled) {
    border-color: color-mix(in oklab, var(--brand) 40%, var(--border-strong));
    box-shadow:
      inset 0 1px 0 color-mix(in oklab, var(--surface) 80%, white),
      0 0 0 2px color-mix(in oklab, var(--brand) 10%, transparent),
      var(--shadow-xs);
  }

  .ka-toggle:focus-visible {
    outline: none;
    box-shadow:
      inset 0 1px 0 color-mix(in oklab, var(--surface) 80%, white),
      0 0 0 2px color-mix(in oklab, var(--brand) 35%, transparent),
      var(--shadow-xs);
  }

  .ka-toggle:disabled {
    opacity: 0.65;
    cursor: wait;
  }

  .ka-toggle__icon {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 11px;
    height: 11px;
    color: var(--text-muted);
    transition: color 0.2s, opacity 0.2s;
  }

  .ka-toggle__icon--on { opacity: 0.35; }
  .ka-toggle__icon--off { opacity: 1; }

  .ka-toggle__thumb {
    position: absolute;
    left: 2px;
    top: 2px;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--surface) 90%, white);
    border: 1px solid color-mix(in oklab, var(--border) 80%, white);
    box-shadow:
      0 1px 2px color-mix(in oklab, black 15%, transparent),
      inset 0 1px 0 color-mix(in oklab, white 65%, transparent);
    transition: transform 0.24s ease, border-color 0.2s, background 0.2s;
  }

  .ka-toggle--on {
    border-color: color-mix(in oklab, var(--brand) 70%, var(--border-strong));
    background:
      radial-gradient(circle at 78% 50%, color-mix(in oklab, var(--brand) 23%, transparent) 0 11px, transparent 12px),
      color-mix(in oklab, var(--brand) 16%, var(--surface-elevated));
  }

  .ka-toggle--on .ka-toggle__thumb {
    transform: translateX(26px);
    border-color: color-mix(in oklab, var(--brand) 55%, var(--border));
    background: color-mix(in oklab, var(--brand) 18%, var(--surface));
  }

  .ka-toggle--on .ka-toggle__icon--off {
    opacity: 0.35;
    color: color-mix(in oklab, var(--text-muted) 75%, var(--brand));
  }

  .ka-toggle--on .ka-toggle__icon--on {
    opacity: 1;
    color: color-mix(in oklab, var(--brand) 75%, white);
  }

  /* ── Quick links ── */
  .quicklinks {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0;
  }

  .quicklink {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    text-decoration: none;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    transition: background 0.15s;
    color: inherit;
  }

  .quicklink:nth-child(3n) { border-right: none; }
  .quicklink:nth-last-child(-n+3) { border-bottom: none; }

  .quicklink:hover:not(.quicklink--disabled) { background: var(--surface-subtle); }

  .quicklink--disabled {
    opacity: 0.45;
    cursor: not-allowed;
    pointer-events: none;
  }

  .quicklink__icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .quicklink__body { flex: 1; min-width: 0; }

  .quicklink__label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .quicklink__lock {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--warning);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .quicklink__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .quicklink__arrow {
    color: var(--text-muted);
    opacity: 0;
    flex-shrink: 0;
    margin-top: 3px;
    transition: opacity 0.15s, transform 0.15s;
  }

  .quicklink:hover .quicklink__arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  /* ── Danger zone ── */
  .btn-remove {
    margin: 0 1.25rem 1.25rem;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }

  .btn-remove:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .danger-confirm {
    padding: 0 1.25rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    animation: slide-in 0.18s var(--ease-out) both;
  }

  .danger-confirm__text {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .danger-confirm__text strong { color: var(--text-primary); font-weight: 600; }

  .danger-confirm__actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .btn-danger {
    padding: 0.4375rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }

  .btn-danger:disabled { opacity: 0.6; cursor: not-allowed; }

  .btn-ghost-sm {
    padding: 0.4375rem 0.75rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: color 0.15s;
  }

  .btn-ghost-sm:hover { color: var(--text-secondary); }

  /* Spinner */
  .spinner-xs {
    width: 12px;
    height: 12px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  .pg-version-main { font-weight: 700; color: var(--text-primary); margin-right: 4px; }
  .pg-version-full { color: var(--text-muted); font-size: 0.75rem; }

  .priv-warnings-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .priv-warning-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .priv-warning-item svg { flex-shrink: 0; color: var(--warning); margin-top: 1px; }

  /* ── Responsive ── */
  @media (max-width: 900px) {
    .overview-grid { grid-template-columns: 1fr; }
    .info-card--wide { grid-column: 1; }
    .quicklinks { grid-template-columns: repeat(2, 1fr); }
    .quicklink:nth-child(3n) { border-right: 1px solid var(--border); }
    .quicklink:nth-child(2n) { border-right: none; }
    .quicklink:nth-last-child(-n+2) { border-bottom: none; }
    .quicklink:nth-last-child(-n+3) { border-bottom: 1px solid var(--border); }
  }

  @media (max-width: 600px) {
    .overview-page { padding: 1rem; }
    .overview-top { flex-direction: column; align-items: flex-start; }
    .quicklinks { grid-template-columns: 1fr; }
    .quicklink { border-right: none !important; }
    .quicklink:last-child { border-bottom: none !important; }
    .quicklink:nth-last-child(n) { border-bottom: 1px solid var(--border); }
    .quicklink:last-child { border-bottom: none; }
  }

</style>
