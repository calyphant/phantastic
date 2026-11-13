<!-- src/routes/(app)/w/[workspaceSlug]/connections/new/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import type { ConnectionSslMode, ConnectionTestResult, DomainErrorDetail } from "#lib/api/index.ts";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const slug = $derived((page.params as Record<string, string>).workspaceSlug);

  // ── Form state ────────────────────────────────────────────────────────────
  let url = $state("");
  let name = $state("");
  let keepAlive = $state(false);
  let defaultSchema = $state("");
  let defaultSchemaError = $state("");

  // ── UI state ──────────────────────────────────────────────────────────────
  let testing = $state(false);
  let creating = $state(false);
  let showUrl = $state(false);
  let testResult = $state<ConnectionTestResult | null>(null);
  let urlError = $state("");
  let nameError = $state("");

  // Step: "idle" | "tested" | "created"
  let step = $state<"idle" | "tested" | "created">("idle");

  // ── SSL mode handshakes ──────────────────────────────────────────────────
  // Set when POST /connections comes back 422 SSL_MODE_UNSPECIFIED — the URL had no
  // sslmode and no acknowledged_sslmode was sent. The backend never picks one for us.
  let sslModeHandshake = $state<{ recommended: string } | null>(null);
  let sslModeChoice = $state<ConnectionSslMode>("verify-full");
  // Set only once the user has explicitly acknowledged an sslmode via the handshake below —
  // sent as acknowledged_sslmode on the next create() attempt. Never defaulted client-side.
  let sslModeAcknowledged = $state<ConnectionSslMode | null>(null);
  // Set when the workspace requires verify-full on every connection (Layer 3, POST /connections).
  let workspacePolicyBlock = $state<string | null>(null);

  const ALL_SSL_MODES: ConnectionSslMode[] = [
    "disable",
    "allow",
    "prefer",
    "require",
    "verify-ca",
    "verify-full",
  ];

  function urlWithSslMode(rawUrl: string, mode: string): string {
    try {
      const u = new URL(rawUrl.trim());
      u.searchParams.set("sslmode", mode);
      return u.toString();
    } catch {
      // Not a parseable URL (shouldn't happen post-validation) — fall back to naive append.
      const sep = rawUrl.includes("?") ? "&" : "?";
      return `${rawUrl}${sep}sslmode=${mode}`;
    }
  }

  // ── Derived ───────────────────────────────────────────────────────────────
  const canTest = $derived(url.trim().length > 0 && !testing);
  const canCreate = $derived(
    testResult?.success === true && name.trim().length > 0 && !creating
  );

  const testState = $derived((): "success" | "warning" | "error" | null => {
    if (!testResult) return null;
    return api.engine.connections.classifyTestResult(testResult);
  });

  // Auto-fill name from URL host if empty
  function autoFillName() {
    if (name.trim() || !url.trim()) return;
    try {
      const u = new URL(url.trim());
      const host = u.hostname.replace(/^[^.]+\./, "").split(".")[0];
      name = host ? host.charAt(0).toUpperCase() + host.slice(1) : "";
    } catch {
      // ignore
    }
  }

  // ── Test ──────────────────────────────────────────────────────────────────
  async function test() {
    urlError = "";
    workspacePolicyBlock = null;
    sslModeHandshake = null;
    if (!url.trim()) {
      urlError = "Paste your connection URL first.";
      return;
    }
    testing = true;
    testResult = null;
    step = "idle";

    try {
      const result = await api.engine.connections.test(url.trim());
      if (result.ok) {
        testResult = result.data;
        step = "tested";
        autoFillName();
      } else {
        urlError = result.error.error ?? "Couldn't reach the server.";
      }
    } catch {
      urlError = "Network error. Check your internet connection.";
    } finally {
      testing = false;
    }
  }

  // Layer-2 fallback: user picked verify-ca/require after a verify-full probe failure,
  // or is switching the advisory's sslmode to verify-full. Rewrites the URL and re-tests.
  async function retestWithSslMode(mode: string) {
    url = urlWithSslMode(url, mode);
    await test();
  }

  // ── Create ────────────────────────────────────────────────────────────────
  async function create() {
    nameError = "";
    defaultSchemaError = "";
    if (!name.trim()) {
      nameError = "Give this connection a name.";
      return;
    }
    if (name.trim().length > 80) {
      nameError = "Name can't be longer than 80 characters.";
      return;
    }
    if (defaultSchema.trim() && !/^[a-zA-Z0-9_]{1,63}$/.test(defaultSchema.trim())) {
      defaultSchemaError = "Schema must be 1-63 letters, digits, or underscores.";
      return;
    }

    creating = true;
    try {
      const result = await api.engine.connections.create({
        url: url.trim(),
        name: name.trim(),
        keep_alive_enabled: keepAlive,
        keep_alive_interval_seconds: keepAlive ? 300 : undefined,
        default_schema: defaultSchema.trim() || undefined,
        acknowledged_sslmode: sslModeAcknowledged ?? undefined,
      });

      if (result.ok) {
        toast.success("Connection added", `${name.trim()} is ready to explore.`);
        goto(`/w/${slug}/connections/${result.data.id}`);
        return;
      }

      const cls = api.engine.connections.classifyCreateFailure(result);
      if (cls === "keep_alive_tier_required") {
        toast.error(
          "Keep-alive requires Builder+",
          "Upgrade your plan to use keep-alive on cloud databases."
        );
      } else if (cls === "duplicate_connection") {
        toast.error("Already connected", "This database is already in your workspace.");
      } else if (cls === "ssl_mode_unspecified") {
        const detail = result.error.detail as DomainErrorDetail | null;
        sslModeHandshake = { recommended: detail?.recommended_sslmode ?? "verify-full" };
        sslModeChoice = (detail?.recommended_sslmode as ConnectionSslMode) ?? "verify-full";
      } else if (cls === "ssl_mode_invalid_acknowledgment") {
        toast.error("Invalid SSL mode", "Choose a valid SSL mode and try again.");
      } else if (cls === "workspace_policy_verify_full_required") {
        workspacePolicyBlock =
          "This workspace requires sslmode=verify-full on every connection.";
      } else if (cls === "connection_test_failed") {
        toast.error("Connection test failed", result.error.error ?? "Try again.");
      } else {
        toast.error("Couldn't add connection", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error", "Check your connection and try again.");
    } finally {
      creating = false;
    }
  }

  // User accepted the recommended sslmode (or picked another) on the SSL_MODE_UNSPECIFIED
  // handshake — rewrite the URL to match and resubmit create() with acknowledged_sslmode set.
  async function confirmSslModeAndCreate() {
    url = urlWithSslMode(url, sslModeChoice);
    sslModeAcknowledged = sslModeChoice;
    sslModeHandshake = null;
    await create();
  }

  async function switchToVerifyFullAndCreate() {
    url = urlWithSslMode(url, "verify-full");
    sslModeChoice = "verify-full";
    sslModeAcknowledged = "verify-full";
    workspacePolicyBlock = null;
    await create();
  }

  const sslAdvisory = $derived(testResult?.capabilities?.ssl_advisory ?? null);

  const sslVerifyFullFailed = $derived(
    testResult && !testResult.success && testResult.error_code === "SSL_VERIFY_FULL_FAILED"
      ? testResult
      : null
  );

  // ── Cloud providers ───────────────────────────────────────────────────────
  const providers = [
    {
      id: "neon",
      name: "Neon",
      hint: "postgresql://user:pass@ep-xxx.us-east-2.aws.neon.tech/neondb",
      color: "#00E699",
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 2L2 19.8h10l10-10L12 2z" fill="#00E699"/><path d="M12 2v17.8L22 9.8 12 2z" fill="#00E699" opacity="0.5"/></svg>`,
    },
    {
      id: "supabase",
      name: "Supabase",
      hint: "postgresql://postgres:[password]@db.[ref].supabase.co:5432/postgres",
      color: "#3ECF8E",
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M11.9 1.4L2 15.4h8l-1.5 7.2L22 8.4h-8L15.5 1.4z" fill="#3ECF8E"/></svg>`,
    },
    {
      id: "railway",
      name: "Railway",
      hint: "postgresql://postgres:[pass]@[host].railway.app:5432/railway",
      color: "#AC74F5",
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#AC74F5" opacity="0.2"/><circle cx="12" cy="12" r="5" fill="#AC74F5"/></svg>`,
    },
    {
      id: "render",
      name: "Render",
      hint: "postgresql://user:[pass]@dpg-xxx.oregon-postgres.render.com/dbname",
      color: "#46E3B7",
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="2" y="2" width="20" height="20" rx="4" fill="#46E3B7" opacity="0.2"/><path d="M7 8h10M7 12h10M7 16h6" stroke="#46E3B7" stroke-width="1.5" stroke-linecap="round"/></svg>`,
    },
    {
      id: "aws",
      name: "AWS RDS",
      hint: "postgresql://admin:[pass]@[cluster].cluster-xxx.us-east-1.rds.amazonaws.com/postgres",
      color: "#FF9900",
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" fill="#FF9900" opacity="0.2"/><path d="M7 8h10M7 12h10M7 16h6" stroke="#FF9900" stroke-width="1.5" stroke-linecap="round"/></svg>`,
    },
    {
      id: "local",
      name: "Local",
      hint: "postgresql://postgres:postgres@localhost:5432/mydb",
      color: "var(--text-muted)",
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="2" y="3" width="20" height="14" rx="2" stroke="var(--text-muted)" stroke-width="1.5"/><path d="M8 21h8M12 17v4" stroke="var(--text-muted)" stroke-width="1.5" stroke-linecap="round"/></svg>`,
    },
  ];

  let selectedProvider = $state<string | null>(null);
  let hintText = $state("");

  function pickProvider(id: string) {
    if (selectedProvider === id) {
      selectedProvider = null;
      hintText = "";
    } else {
      selectedProvider = id;
      hintText = providers.find((p) => p.id === id)?.hint ?? "";
    }
  }

  // ── Privilege warnings ────────────────────────────────────────────────────
  const privilegeWarnings = $derived(
    testResult?.success ? (testResult.capabilities?.privileges?.privilege_warnings ?? []) : []
  );

  const isReadOnly = $derived(
    testResult?.success ? (testResult.capabilities?.privileges?.is_read_only === true) : false
  );

  const pgVersion = $derived(testResult?.success ? testResult.pg_version : null);

  const cloudProvider = $derived(testResult?.cloud_provider ?? null);
  const wasSleeping = $derived(testResult?.was_sleeping ?? false);
  const providerLabels: Record<string, string> = {
    neon: "Neon",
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
  const cloudProviderLabel = $derived(
    cloudProvider ? (providerLabels[cloudProvider] ?? "Managed / Custom PostgreSQL") : null
  );
  const showUnknownProviderHint = $derived(
    testResult?.success === true
      && (!cloudProvider || cloudProvider === "unknown" || !(cloudProvider in providerLabels))
  );
</script>

<svelte:head>
  <title>New Connection — Calyphant</title>
</svelte:head>

<div class="page">
  <!-- Left: form -->
  <div class="form-col">
    <!-- Header -->
    <div class="form-head">
      <a href="/w/{slug}/connections" class="back-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Connections
      </a>
      <h1 class="form-title">Connect a database</h1>
      <p class="form-sub">
        Paste your PostgreSQL connection URL and we'll test it before saving. Works with
        Neon, Supabase, Railway, Render, RDS — anything PostgreSQL.
      </p>
    </div>

    <!-- Provider pills -->
    <div class="providers">
      <p class="providers__label">What are you connecting?</p>
      <div class="providers__grid">
        {#each providers as p (p.id)}
          <button
            type="button"
            class="provider-pill {selectedProvider === p.id ? 'provider-pill--active' : ''}"
            style="--provider-color: {p.color}"
            onclick={() => pickProvider(p.id)}
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html p.icon}
            <span>{p.name}</span>
          </button>
        {/each}
      </div>
    </div>

    <!-- URL field -->
    <div class="field">
      <label for="conn-url" class="field__label">Connection URL</label>
      <div class="url-wrap" class:url-wrap--error={!!urlError}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" class="url-wrap__icon">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.2"/>
          <circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.2"/>
          <path d="M8 2.5v2M8 11.5v2M2.5 8h2M11.5 8h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <input
          id="conn-url"
          type={showUrl ? "text" : "password"}
          bind:value={url}
          placeholder={hintText || "postgresql://user:pass@host:5432/dbname"}
          class="url-input"
          autocomplete="off"
          spellcheck="false"
          onkeydown={(e) => e.key === "Enter" && test()}
        />
        <button
          type="button"
          class="url-toggle"
          onclick={() => (showUrl = !showUrl)}
          aria-label={showUrl ? "Hide URL" : "Show URL"}
          title={showUrl ? "Hide URL" : "Show URL"}
        >
          {#if showUrl}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 7s2-4 6-4 6 4 6 4-2 4-6 4-6-4-6-4z" stroke="currentColor" stroke-width="1.2"/>
              <circle cx="7" cy="7" r="1.5" stroke="currentColor" stroke-width="1.2"/>
              <path d="M2 2l10 10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
          {:else}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 7s2-4 6-4 6 4 6 4-2 4-6 4-6-4-6-4z" stroke="currentColor" stroke-width="1.2"/>
              <circle cx="7" cy="7" r="1.5" stroke="currentColor" stroke-width="1.2"/>
            </svg>
          {/if}
        </button>
        <button
          type="button"
          class="test-btn"
          onclick={test}
          disabled={!canTest}
        >
          {#if testing}
            <span class="spinner-sm"></span>
            Testing…
          {:else}
            Test connection
          {/if}
        </button>
      </div>
      {#if urlError}
        <p class="field__error">{urlError}</p>
      {:else}
        <p class="field__hint">
          Your URL is never stored in plain text — it's encrypted at rest.
          {#if hintText}
            <br/><span class="hint-example">Example: <code>{hintText}</code></span>
          {/if}
        </p>
      {/if}
    </div>

    <!-- Test result -->
    {#if testResult}
      <div class="test-result test-result--{testState()}">
        <div class="test-result__icon">
          {#if testState() === "success" || testState() === "warning"}
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <circle cx="9" cy="9" r="7" stroke="currentColor" stroke-width="1.3"/>
              <path d="M5.5 9l2.5 2.5L12.5 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          {:else}
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <circle cx="9" cy="9" r="7" stroke="currentColor" stroke-width="1.3"/>
              <path d="M6 6l6 6M12 6L6 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          {/if}
        </div>
        <div class="test-result__body">
          {#if testResult.success}
            <p class="test-result__title">
              {wasSleeping ? "Connected — was sleeping" : "Connected successfully"}
            </p>
            <div class="test-result__meta">
              {#if pgVersion}
                <span class="meta-chip">
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="0.9"/>
                    <path d="M3 5l1.5 1.5L7 3" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  {pgVersion}
                </span>
              {/if}
              {#if cloudProviderLabel}
                <span class="meta-chip">{cloudProviderLabel}</span>
              {/if}
              {#if isReadOnly}
                <span class="meta-chip meta-chip--warn">read-only role</span>
              {/if}
            </div>
            {#if showUnknownProviderHint}
              <p class="test-result__info">
                Connected successfully. Provider could not be auto-identified (custom DNS or private routing).
              </p>
            {/if}
            {#if isReadOnly}
              <p class="test-result__warning">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M6 1.5L10.5 10H1.5L6 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
                  <path d="M6 5v2.5M6 9v.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
                </svg>
                This role is read-only. You won't be able to edit schema, run migrations, or change data. That's fine if you just want to browse — but connect with a write-access role to unlock everything.
              </p>
            {/if}
            {#if wasSleeping}
              <p class="test-result__info">
                This database was sleeping and just woke up. Consider enabling keep-alive so it stays responsive.
              </p>
            {/if}
            {#each privilegeWarnings as warning (warning)}
              <p class="test-result__warning">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M6 1.5L10.5 10H1.5L6 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
                  <path d="M6 5v2.5M6 9v.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
                </svg>
                {warning}
              </p>
            {/each}
          {:else}
            <p class="test-result__title">Connection failed</p>
            {#if testResult.error}
              <p class="test-result__error-msg">{testResult.error}</p>
            {/if}
            {#if sslVerifyFullFailed}
              <div class="ssl-fallback">
                <p class="ssl-fallback__text">
                  Your URL didn't specify an sslmode, so we tried <code>verify-full</code> —
                  the strongest option — and it failed. Effective mode:
                  <code>{sslVerifyFullFailed.effective_sslmode}</code>.
                </p>
                <div class="ssl-fallback__actions">
                  {#each sslVerifyFullFailed.available_fallbacks ?? [] as mode (mode)}
                    <button
                      type="button"
                      class="ssl-fallback__btn"
                      class:ssl-fallback__btn--last-resort={mode === "require"}
                      onclick={() => retestWithSslMode(mode)}
                      disabled={testing}
                    >
                      Retry with <code>{mode}</code>
                    </button>
                  {/each}
                </div>
                {#if sslVerifyFullFailed.ca_bundle_upload_supported}
                  <p class="ssl-fallback__hint">
                    Have a CA certificate for this database? Save the connection with one of the
                    modes above, then upload the CA bundle from the connection's settings to use
                    <code>verify-full</code> with a pinned trust anchor.
                  </p>
                {/if}
              </div>
            {/if}
          {/if}
        </div>
      </div>
    {/if}

    {#if sslAdvisory}
      <div class="ssl-advisory ssl-advisory--{sslAdvisory.severity}">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 1.5L12 11H2L7 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
          <path d="M7 5.5v3M7 10v.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
        </svg>
        <div class="ssl-advisory__body">
          <p class="ssl-advisory__msg">{sslAdvisory.message}</p>
          <button
            type="button"
            class="ssl-advisory__btn"
            onclick={() => retestWithSslMode("verify-full")}
            disabled={testing}
          >
            Switch to verify-full &amp; re-test
          </button>
        </div>
      </div>
    {/if}

    {#if workspacePolicyBlock}
      <div class="workspace-policy-block">
        <p class="workspace-policy-block__text">{workspacePolicyBlock}</p>
        <button
          type="button"
          class="workspace-policy-block__btn"
          onclick={switchToVerifyFullAndCreate}
          disabled={creating}
        >
          Switch to verify-full &amp; retry
        </button>
      </div>
    {/if}

    {#if sslModeHandshake}
      <div class="ssl-handshake">
        <p class="ssl-handshake__text">
          Your connection URL has no <code>sslmode</code> set. We recommend
          <code>{sslModeHandshake.recommended}</code> — the strongest option.
        </p>
        <div class="ssl-handshake__row">
          <select class="ssl-handshake__select" bind:value={sslModeChoice}>
            {#each ALL_SSL_MODES as mode (mode)}
              <option value={mode}>{mode}</option>
            {/each}
          </select>
          <button
            type="button"
            class="ssl-handshake__btn"
            onclick={confirmSslModeAndCreate}
            disabled={creating}
          >
            Use this mode &amp; add connection
          </button>
        </div>
      </div>
    {/if}

    <!-- Name + keep-alive (shown after successful test) -->
    {#if testResult?.success}
      <div class="post-test" class:post-test--visible={step === "tested"}>
        <div class="field">
          <label for="conn-name" class="field__label">Connection name</label>
          <input
            id="conn-name"
            type="text"
            bind:value={name}
            class="field__input {nameError ? 'field__input--error' : ''}"
            placeholder="e.g. Production DB, Staging, Analytics"
            maxlength="80"
          />
          {#if nameError}
            <p class="field__error">{nameError}</p>
          {:else}
            <p class="field__hint">Pick something you'll recognize at a glance.</p>
          {/if}
        </div>

        <div class="field">
          <label for="conn-schema" class="field__label">Default schema (optional)</label>
          <input
            id="conn-schema"
            type="text"
            bind:value={defaultSchema}
            class="field__input {defaultSchemaError ? 'field__input--error' : ''}"
            placeholder="public"
            maxlength="63"
          />
          {#if defaultSchemaError}
            <p class="field__error">{defaultSchemaError}</p>
          {:else}
            <p class="field__hint">Used for baseline and schema-scoped work. Defaults to your workspace default, then "public".</p>
          {/if}
        </div>

        <!-- Keep-alive toggle -->
        <div class="keepalive-toggle">
          <div class="keepalive-toggle__info">
            <div class="keepalive-toggle__head">
              <span class="keepalive-toggle__title">Keep-alive</span>
              <span class="keepalive-badge keepalive-badge--tier">Builder+</span>
            </div>
            <p class="keepalive-toggle__desc">
              Sends a ping every 5 minutes to stop cloud databases from going to sleep.
              Useful for Neon, Supabase free tier, and Railway.
            </p>
          </div>
          <label class="toggle-switch">
            <input type="checkbox" bind:checked={keepAlive} />
            <span class="toggle-track"></span>
          </label>
        </div>

        <!-- Create button -->
        <button
          type="button"
          class="btn-create"
          onclick={create}
          disabled={!canCreate}
        >
          {#if creating}
            <span class="spinner-sm spinner-sm--white"></span>
            Adding connection…
          {:else}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 7h10M7 2l5 5-5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Add connection
          {/if}
        </button>
      </div>
    {/if}
  </div>

  <!-- Right: guide -->
  <aside class="guide-col">
    <div class="guide-card">
      <div class="guide-card__head">
        <div class="guide-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M8 1.5L10.5 6.5H15L11.3 9.5 12.5 14.5 8 12 3.5 14.5 4.7 9.5 1 6.5H5.5L8 1.5z" stroke="var(--brand)" stroke-width="1.2" stroke-linejoin="round"/>
          </svg>
        </div>
        <h2 class="guide-card__title">How to find your URL</h2>
      </div>
      <div class="guide-steps">
        {#each [
          { provider: "Neon", step: "Dashboard → Your Project → Connection Details → toggle \"Pooled connection\" off → copy the URI" },
          { provider: "Supabase", step: "Project Settings → Database → Connection string → mode: Session → copy URI" },
          { provider: "Railway", step: "Your service → Variables → copy DATABASE_URL" },
          { provider: "Render", step: "Your database → Info tab → External Database URL" },
          { provider: "AWS RDS", step: "RDS Console → Your instance → Connectivity → copy Endpoint, then assemble: postgresql://user:pass@endpoint:5432/dbname" },
        ] as item (item.provider)}
          <div class="guide-step">
            <span class="guide-step__label">{item.provider}</span>
            <p class="guide-step__text">{item.step}</p>
          </div>
        {/each}
      </div>
    </div>

    <div class="security-card">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M7 1.5L2 4v3.5c0 2.7 2.2 5.2 5 5.8 2.8-.7 5-3.1 5-5.8V4L7 1.5z" stroke="var(--success)" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M4.5 7l2 2 3-3" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <div>
        <p class="security-card__title">Your credentials are secure</p>
        <p class="security-card__desc">
          Connection URLs are encrypted before storage. We never log or expose your raw credentials.
          The test connection is made server-side — your URL never touches our logs.
        </p>
      </div>
    </div>

    <div class="tips-card">
      <p class="tips-card__title">Quick tips</p>
      <ul class="tips-list">
        <li>Use a <strong>dedicated read/write user</strong> — don't use your database superuser in production.</li>
        <li>If you're on Neon or Supabase free tier, <strong>keep-alive</strong> stops the database from sleeping between sessions.</li>
        <li>Connection URLs with <code>?sslmode=require</code> appended work fine — we handle SSL automatically.</li>
        <li>Connecting to a local database? You'll need to expose it via a tunnel like <code>ngrok</code> or <code>cloudflared</code>.</li>
      </ul>
    </div>
  </aside>
</div>

<style>
  .page {
    display: grid;
    grid-template-columns: 1fr 360px;
    gap: 2.5rem;
    max-width: 1100px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    align-items: start;
  }

  /* ── Form col ── */
  .form-col {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .form-head {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    transition: color 0.15s;
    margin-bottom: 0.25rem;
  }
  .back-link:hover { color: var(--text-secondary); }

  .form-title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.025em;
    margin: 0;
  }

  .form-sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
    max-width: 44ch;
  }

  /* ── Providers ── */
  .providers { display: flex; flex-direction: column; gap: 0.625rem; }

  .providers__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    margin: 0;
  }

  .providers__grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .provider-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px 5px 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    transition: all 0.15s;
  }

  .provider-pill:hover {
    border-color: var(--provider-color);
    color: var(--provider-color);
    background: color-mix(in oklab, var(--provider-color) 8%, var(--surface));
  }

  .provider-pill--active {
    border-color: var(--provider-color);
    color: var(--provider-color);
    background: color-mix(in oklab, var(--provider-color) 12%, var(--surface));
  }

  /* ── Field ── */
  .field { display: flex; flex-direction: column; gap: 6px; }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__input {
    padding: 0.5625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    width: 100%;
    box-sizing: border-box;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .field__input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--focus-ring); }
  .field__input--error { border-color: var(--error); }

  .field__error { font-size: 0.75rem; color: var(--error); margin: 0; }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .hint-example { display: block; margin-top: 4px; }
  .hint-example code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: var(--radius-xs);
    word-break: break-all;
  }

  /* ── URL input ── */
  .url-wrap {
    display: flex;
    align-items: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .url-wrap:focus-within { border-color: var(--brand); box-shadow: 0 0 0 3px var(--focus-ring); }
  .url-wrap--error { border-color: var(--error); }

  .url-wrap__icon {
    padding: 0 8px 0 12px;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .url-input {
    flex: 1;
    padding: 0.625rem 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: transparent;
    border: none;
    outline: none;
    min-width: 0;
  }
  .url-input::placeholder { color: var(--text-muted); font-family: var(--font-sans); }

  .url-toggle {
    background: none;
    border: none;
    padding: 0 8px;
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    flex-shrink: 0;
    transition: color 0.12s;
  }
  .url-toggle:hover { color: var(--text-secondary); }

  .test-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 1rem;
    background: var(--surface-subtle);
    border: none;
    border-left: 1px solid var(--border);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background 0.15s, color 0.15s;
    height: 100%;
    padding-block: 0.625rem;
  }
  .test-btn:hover:not(:disabled) { background: var(--border); }
  .test-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  /* ── Test result ── */
  .test-result {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1rem 1.125rem;
    border-radius: var(--radius-lg);
    border: 1px solid;
    animation: fade-in-up 0.2s var(--ease-out) both;
  }

  .test-result--success {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .test-result--warning {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .test-result--error {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .test-result__icon { flex-shrink: 0; margin-top: 1px; }

  .test-result__body { flex: 1; min-width: 0; }

  .test-result__title {
    font-size: 0.875rem;
    font-weight: 600;
    margin: 0 0 0.375rem;
    color: inherit;
  }

  .test-result__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 0.5rem;
  }

  .meta-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.6875rem;
    font-weight: 500;
    padding: 1px 7px;
    border-radius: 999px;
    background: rgba(255,255,255,0.15);
    border: 1px solid currentColor;
    opacity: 0.85;
  }

  .meta-chip--warn { background: var(--warning-subtle); color: var(--warning); border-color: var(--warning-border); }

  .test-result__warning {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--warning);
    margin: 0.5rem 0 0;
  }
  .test-result__warning svg { flex-shrink: 0; margin-top: 2px; }

  .test-result__info {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0.375rem 0 0;
    line-height: 1.45;
  }

  .test-result__error-msg {
    font-size: 0.8125rem;
    font-family: var(--font-mono);
    color: inherit;
    opacity: 0.8;
    margin: 0;
    word-break: break-word;
  }

  /* ── SSL surfaces ── */
  .ssl-fallback {
    margin-top: 0.75rem;
    padding-top: 0.625rem;
    border-top: 1px solid currentColor;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .ssl-fallback__text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .ssl-fallback__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .ssl-fallback__btn {
    padding: 0.375rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  .ssl-fallback__btn:hover:not(:disabled) { border-color: var(--border-strong); }
  .ssl-fallback__btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .ssl-fallback__btn--last-resort {
    color: var(--text-muted);
    opacity: 0.75;
  }

  .ssl-fallback__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .ssl-fallback code, .ssl-fallback__hint code, .ssl-handshake code, .ssl-advisory__msg code {
    font-family: var(--font-mono);
    font-size: 0.75em;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 0 4px;
    border-radius: var(--radius-xs);
  }

  .ssl-advisory {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.75rem 1rem;
    border-radius: var(--radius-lg);
    border: 1px solid;
    animation: fade-in-up 0.2s var(--ease-out) both;
  }

  .ssl-advisory--warning {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .ssl-advisory--info {
    background: var(--info-subtle);
    border-color: var(--info-border);
    color: var(--info);
  }

  .ssl-advisory--critical {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .ssl-advisory svg { flex-shrink: 0; margin-top: 1px; }

  .ssl-advisory__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.5rem; }

  .ssl-advisory__msg {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .ssl-advisory__btn {
    align-self: flex-start;
    padding: 0.375rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
    color: inherit;
    background: var(--surface);
    border: 1px solid currentColor;
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  .ssl-advisory__btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .workspace-policy-block {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.875rem 1.125rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    color: var(--error);
  }

  .workspace-policy-block__text { font-size: 0.8125rem; margin: 0; line-height: 1.5; }

  .workspace-policy-block__btn {
    align-self: flex-start;
    padding: 0.4375rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    color: #fff;
    background: var(--error);
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  .workspace-policy-block__btn:disabled { opacity: 0.6; cursor: not-allowed; }

  .ssl-handshake {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.875rem 1.125rem;
    background: var(--surface);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-lg);
  }

  .ssl-handshake__text { font-size: 0.8125rem; color: var(--text-secondary); margin: 0; line-height: 1.5; }

  .ssl-handshake__row { display: flex; gap: 0.5rem; flex-wrap: wrap; }

  .ssl-handshake__select {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .ssl-handshake__btn {
    padding: 0.4375rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    color: #fff;
    background: var(--brand);
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  .ssl-handshake__btn:hover:not(:disabled) { background: var(--brand-hover); }
  .ssl-handshake__btn:disabled { opacity: 0.6; cursor: not-allowed; }

  /* ── Post-test section ── */
  .post-test {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    animation: fade-in-up 0.25s var(--ease-out) both;
  }

  /* ── Keep-alive ── */
  .keepalive-toggle {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.125rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .keepalive-toggle__info { flex: 1; min-width: 0; }

  .keepalive-toggle__head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
  }

  .keepalive-toggle__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .keepalive-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 1px 6px;
    border-radius: 999px;
  }

  .keepalive-badge--tier {
    background: var(--success-subtle);
    color: var(--success);
    border: 1px solid var(--success-border);
  }

  .keepalive-toggle__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* Toggle switch */
  .toggle-switch {
    position: relative;
    flex-shrink: 0;
    display: inline-block;
    width: 40px;
    height: 22px;
    cursor: pointer;
  }

  .toggle-switch input {
    opacity: 0;
    width: 0;
    height: 0;
    position: absolute;
  }

  .toggle-track {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: var(--border);
    border: 1px solid var(--border-strong);
    transition: background 0.2s, border-color 0.2s;
  }

  .toggle-track::after {
    content: "";
    position: absolute;
    left: 2px;
    top: 50%;
    transform: translateY(-50%);
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--surface);
    box-shadow: var(--shadow-xs);
    transition: left 0.2s;
  }

  .toggle-switch input:checked + .toggle-track {
    background: var(--brand);
    border-color: var(--brand);
  }

  .toggle-switch input:checked + .toggle-track::after {
    left: calc(100% - 18px);
  }

  /* ── Create button ── */
  .btn-create {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    padding: 0.75rem 1.5rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background 0.15s, transform 0.12s;
    box-shadow: 0 2px 12px rgba(79, 124, 255, 0.35);
  }
  .btn-create:hover:not(:disabled) { background: var(--brand-hover); transform: translateY(-1px); }
  .btn-create:disabled { opacity: 0.6; cursor: not-allowed; transform: none; box-shadow: none; }

  /* ── Guide col ── */
  .guide-col {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    position: sticky;
    top: 1.5rem;
  }

  .guide-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .guide-card__head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .guide-icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .guide-card__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .guide-steps {
    display: flex;
    flex-direction: column;
  }

  .guide-step {
    padding: 0.75rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .guide-step:last-child { border-bottom: none; }

  .guide-step__label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--brand);
    display: block;
    margin-bottom: 3px;
  }

  .guide-step__text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .security-card {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem 1.125rem;
    background: color-mix(in oklab, var(--success) 5%, var(--surface));
    border: 1px solid var(--success-border);
    border-radius: var(--radius-lg);
  }

  .security-card__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--success);
    margin: 0 0 2px;
  }

  .security-card__desc {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .tips-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
  }

  .tips-card__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.75rem;
  }

  .tips-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .tips-list li {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    padding-left: 1rem;
    position: relative;
    line-height: 1.5;
  }

  .tips-list li::before {
    content: "·";
    position: absolute;
    left: 0;
    color: var(--brand);
    font-weight: 700;
  }

  .tips-list li strong { color: var(--text-primary); }

  .tips-list li code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
    color: var(--text-secondary);
  }

  /* ── Spinners ── */
  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  .spinner-sm--white {
    border-color: rgba(255,255,255,0.3);
    border-top-color: #fff;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  @keyframes fade-in-up {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }

  /* ── Responsive ── */
  @media (max-width: 860px) {
    .page { grid-template-columns: 1fr; }
    .guide-col { position: static; }
  }
</style>
