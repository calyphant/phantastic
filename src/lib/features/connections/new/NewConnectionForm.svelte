<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import {
    browserClient,
    createConnection,
    isApiError,
    testConnection,
    workspace,
    type CreateConnectionRequest,
    type SslMode,
    type TestConnectionResponse,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import {
    schemeAccepted,
    shortScheme,
    sslmodeOf,
    withScheme,
    withSslmode,
  } from "#lib/domain/connections/url.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { workspaceKeys } from "#lib/features/workspace/keys.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import CaFileField from "../CaFileField.svelte";
  import IntervalSelect from "../IntervalSelect.svelte";
  import { connectionsKeys } from "../keys.ts";
  import {
    connectionCode,
    connectionErrorText,
    isBlockedHost,
    reportConnectionError,
    type ConnectionOperation,
  } from "../messages.ts";
  import SslModeChoice from "./SslModeChoice.svelte";
  import TestResult from "./TestResult.svelte";
  import TlsFallback from "./TlsFallback.svelte";

  // The new-connection form (tasks 18 to 21). The URL holds the database password: it lives in
  // this component's state and the request body only, never in a key, a log, storage or the page
  // address, and it is cleared when the page is left (D16). Test is an optional preview bound to
  // the exact URL and CA bundle it tested (D3); Save runs the full test itself.

  let {
    workspaceId,
    owner,
    defaultSchema,
    canKeepAlive,
    planName,
  }: {
    workspaceId: string;
    /** Only the owner may send a CA bundle (connections.md, authorization matrix). */
    owner: boolean;
    defaultSchema: string;
    /** `limits.can_keep_alive`; `null` when the limits could not be read (the server stays the gate). */
    canKeepAlive: boolean | null;
    planName: string | null;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const wait = createWait();
  const NAME_MAX = 120;
  const SCHEMA = /^[a-zA-Z0-9_]{1,63}$/;

  let url = $state("");
  let name = $state("");
  // svelte-ignore state_referenced_locally
  let schema = $state(defaultSchema);
  let keepAlive = $state(false);
  let interval = $state(300);
  /** The CA PEM for this attempt, when the owner added one (D4). Dropped after save. */
  let pem = $state<string | null>(null);
  let showCa = $state(false);

  let tested = $state<{ url: string; pem: string | null; result: TestConnectionResponse } | null>(
    null
  );
  let urlError = $state<string | null>(null);
  let nameError = $state<string | null>(null);
  let schemaError = $state<string | null>(null);
  let caError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  let keepAliveRefused = $state(false);
  let choice = $state<{ recommended: string | null } | null>(null);
  let policy = $state<"verify-full" | "pinning" | null>(null);

  // A result counts only for the exact pair it tested: editing either drops it (D3).
  const result = $derived(
    tested && tested.url === url && tested.pem === pem ? tested.result : null
  );
  const saveBlocked = $derived(result?.success === false);
  const securityHref = $derived(
    owner && pageExists("/w/[workspaceId]/settings/security")
      ? pathOf("/w/[workspaceId]/settings/security", { workspaceId })
      : null
  );

  const client = () => browserClient(workspace(workspaceId));
  const test = createIntentMutation(
    (body: { url: string; ca_bundle_pem?: string }) => testConnection(client(), body),
    { idempotent: false }
  );
  const save = createIntentMutation(
    (body: CreateConnectionRequest) => createConnection(client(), body),
    { idempotent: false }
  );
  const busy = $derived(test.pending || save.pending || wait.waiting);

  $effect(() => () => {
    // Leaving the page forgets the secret (D16).
    url = "";
    pem = null;
    tested = null;
    wait.dispose();
  });

  function checkUrl(): boolean {
    const trimmed = url.trim();
    if (trimmed !== url) url = trimmed;
    if (!url) urlError = m.conn_url_required();
    else if (shortScheme(url)) urlError = m.conn_url_short_scheme();
    else if (!schemeAccepted(url)) urlError = m.conn_url_scheme();
    else urlError = null;
    return urlError === null;
  }

  /**
   * A CA bundle is loaded only by the verifying modes, and the server refuses the pair otherwise
   * (`CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE`). A PEM kept from an earlier test is checked against
   * the URL as it is now, so an edit to the URL's `sslmode` is the user's to fix, not a report.
   */
  function caFitsMode(sending: string | null, mode: string | null): boolean {
    if (sending === null || mode === "verify-ca" || mode === "verify-full") return true;
    caError = m.conn_ca_needs_verifying_mode();
    showCa = true;
    return false;
  }

  function clearAnswers() {
    formError = null;
    caError = null;
    keepAliveRefused = false;
  }

  /** A failure the server answered: placed on the field it is about (D2, D18). */
  function place(error: unknown, operation: Extract<ConnectionOperation, "test" | "create">) {
    reportConnectionError(error, operation);
    if (isApiError(error) && error.status === 429) {
      wait.start(error.retryAfter);
      formError = connectionErrorText(error, operation);
      return;
    }
    if (isBlockedHost(error)) {
      urlError = m.conn_error_url_rejected();
      return;
    }
    const code = connectionCode(error);
    switch (code) {
      case "CA_BUNDLE_TOO_LARGE":
      case "CA_BUNDLE_INVALID_PEM":
      case "CA_BUNDLE_REJECTED":
        caError = connectionErrorText(error, operation);
        // A test's refusal shows in the fallback's own file field; a save's opens the form's.
        if (operation === "create") showCa = true;
        return;
      case "CONNECTION_CONFLICT":
        nameError = connectionErrorText(error, operation);
        return;
      case "SSL_MODE_UNSPECIFIED": {
        const detail = isApiError(error) ? error.detail : null;
        const recommended =
          typeof detail === "object" && detail !== null && !Array.isArray(detail)
            ? (detail as Record<string, unknown>).recommended_sslmode
            : null;
        choice = { recommended: typeof recommended === "string" ? recommended : null };
        return;
      }
      case "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED":
        policy = "verify-full";
        return;
      case "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED":
        policy = "pinning";
        if (owner) showCa = true;
        return;
    }
    if (isApiError(error) && error.status === 413) {
      caError = connectionErrorText(error, operation);
      return;
    }
    if (isApiError(error) && error.code === "ENTITLEMENT_EXCEEDED") {
      keepAliveRefused = true;
      return;
    }
    if (isApiError(error) && error.status === 403 && operation === "test" && pem) {
      caError = m.conn_ca_ask_owner();
      return;
    }
    formError = connectionErrorText(error, operation);
  }

  async function runTest(next?: { url?: string; pem?: string | null }) {
    if (busy) return;
    // A fallback writes its mode into the field, so the person sees exactly what is sent.
    if (next?.url !== undefined) url = next.url;
    clearAnswers();
    if (!checkUrl()) return;
    // A candidate PEM becomes the form's only once a test with it answers, so a refused file
    // leaves the last result (and its choices) on screen with the error beside it.
    const sent = { url, pem: next?.pem !== undefined ? next.pem : pem };
    if (!caFitsMode(sent.pem, sslmodeOf(sent.url))) return;
    try {
      const answer = await test.submit({
        url: sent.url,
        ...(sent.pem ? { ca_bundle_pem: sent.pem } : {}),
      });
      pem = sent.pem;
      tested = { ...sent, result: answer };
      // A host that did not resolve, or resolves to an address Calyphant never opens, is the
      // URL's fault: say so on the field as well as in the result (D18).
      if (answer.error_code === "UNRESOLVABLE_HOST") urlError = m.conn_url_unresolvable();
      else if (answer.error_code === "BLOCKED_HOST") urlError = m.conn_url_blocked();
    } catch (error) {
      place(error, "test");
    }
  }

  function checkFields(): boolean {
    const okUrl = checkUrl();
    const trimmed = name.trim();
    nameError =
      trimmed.length === 0
        ? m.conn_name_required()
        : trimmed.length > NAME_MAX
          ? m.conn_name_long()
          : null;
    schemaError = SCHEMA.test(schema) ? null : m.conn_schema_invalid();
    return okUrl && nameError === null && schemaError === null;
  }

  async function submit(event?: SubmitEvent, acknowledged?: SslMode) {
    event?.preventDefault();
    if (busy || saveBlocked) return;
    clearAnswers();
    if (!checkFields()) return;
    if (!caFitsMode(pem, sslmodeOf(url) ?? acknowledged ?? null)) return;
    policy = null;
    const body: CreateConnectionRequest = {
      url,
      name: name.trim(),
      default_schema: schema,
      keep_alive_enabled: keepAlive,
      keep_alive_interval_seconds: interval,
      ...(pem ? { ca_bundle_pem: pem } : {}),
      ...(acknowledged ? { acknowledged_sslmode: acknowledged } : {}),
    };
    try {
      const created = await save.submit(body);
      choice = null;
      queryClient.setQueryData(connectionsKeys.detail(workspaceId, created.id), created);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: connectionsKeys.list(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.board(workspaceId, "summary") }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.board(workspaceId, "connections"),
        }),
      ]);
      url = "";
      pem = null;
      tested = null;
      const overview = pathOf("/w/[workspaceId]/c/[connectionId]", {
        workspaceId,
        connectionId: created.id,
      });
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
      await goto(overview);
    } catch (error) {
      if (connectionCode(error) === "SSL_MODE_INVALID_ACKNOWLEDGMENT") choice = null;
      place(error, "create");
    }
  }

  function chooseMode(mode: SslMode) {
    url = withSslmode(url, mode);
    void submit(undefined, mode);
  }

  function useVerifyFull() {
    url = withSslmode(url, "verify-full");
    policy = null;
  }
</script>

<form
  class="flex max-w-2xl flex-col gap-6"
  onsubmit={(e) => submit(e)}
  novalidate
  data-testid="new-connection"
>
  <div class="flex flex-col gap-1.5">
    <Label for="{id}-url">{m.conn_url()}</Label>
    <Input
      id="{id}-url"
      bind:value={url}
      autocomplete="off"
      spellcheck="false"
      autocapitalize="off"
      placeholder="postgresql://user:password@host:5432/database?sslmode=verify-full"
      class="font-mono text-xs"
      aria-invalid={urlError ? true : undefined}
      aria-describedby={urlError ? `${id}-url-error` : `${id}-url-hint`}
      oninput={() => (urlError = null)}
      data-testid="url"
    />
    {#if urlError}
      <div id="{id}-url-error" class="flex flex-wrap items-center gap-2">
        <p role="alert" class="text-xs text-destructive" data-testid="url-error">{urlError}</p>
        {#if shortScheme(url)}
          <Button
            size="xs"
            variant="outline"
            onclick={() => {
              url = withScheme(url);
              urlError = null;
            }}
            data-testid="fix-scheme"
          >
            {m.conn_url_fix_scheme()}
          </Button>
        {/if}
      </div>
    {:else}
      <p id="{id}-url-hint" class="text-xs text-text-secondary">{m.conn_url_hint()}</p>
    {/if}
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="{id}-name">{m.conn_name()}</Label>
    <Input
      id="{id}-name"
      bind:value={name}
      maxlength={NAME_MAX}
      autocomplete="off"
      aria-invalid={nameError ? true : undefined}
      aria-describedby={nameError ? `${id}-name-error` : undefined}
      oninput={() => (nameError = null)}
      data-testid="name"
    />
    {#if nameError}
      <p
        id="{id}-name-error"
        role="alert"
        class="text-xs text-destructive"
        data-testid="name-error"
      >
        {nameError}
      </p>
    {/if}
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="{id}-schema">{m.conn_default_schema()}</Label>
    <Input
      id="{id}-schema"
      bind:value={schema}
      maxlength={63}
      autocomplete="off"
      spellcheck="false"
      class="font-mono text-xs sm:w-64"
      aria-invalid={schemaError ? true : undefined}
      aria-describedby={schemaError ? `${id}-schema-error` : `${id}-schema-hint`}
      data-testid="default-schema"
    />
    {#if schemaError}
      <p id="{id}-schema-error" role="alert" class="text-xs text-destructive">{schemaError}</p>
    {:else}
      <p id="{id}-schema-hint" class="text-xs text-text-secondary">
        {m.conn_default_schema_hint()}
      </p>
    {/if}
  </div>

  <fieldset class="flex flex-col gap-3 rounded-xl border p-4">
    <legend class="px-1 text-sm font-medium">{m.conn_keep_alive()}</legend>
    <div class="flex items-center gap-2">
      <Switch
        id="{id}-keep-alive"
        bind:checked={keepAlive}
        disabled={canKeepAlive === false}
        aria-describedby="{id}-keep-alive-hint"
        data-testid="keep-alive"
      />
      <Label for="{id}-keep-alive">{m.conn_keep_alive_label()}</Label>
    </div>
    <p id="{id}-keep-alive-hint" class="text-xs text-text-secondary">
      {canKeepAlive === false
        ? planName
          ? m.conn_keep_alive_not_on_plan({ plan: planName })
          : m.conn_keep_alive_not_on_this_plan()
        : m.conn_keep_alive_hint()}
    </p>
    {#if keepAlive}
      <div class="flex flex-col gap-1.5">
        <Label for="{id}-interval">{m.conn_keep_alive_interval()}</Label>
        <IntervalSelect id="{id}-interval" bind:value={interval} />
      </div>
    {/if}
    {#if keepAliveRefused}
      <p
        role="alert"
        class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.warning)}
        data-testid="keep-alive-refused"
      >
        {m.conn_error_keep_alive_plan()}
      </p>
    {/if}
  </fieldset>

  {#if owner && (showCa || pem !== null)}
    <fieldset class="flex flex-col gap-2 rounded-xl border p-4" data-testid="ca-section">
      <legend class="px-1 text-sm font-medium">{m.conn_ca_title()}</legend>
      <p class="text-xs text-text-secondary">{m.conn_ca_new_lead()}</p>
      <CaFileField id="{id}-ca" error={caError} disabled={busy} onpem={(next) => (pem = next)} />
    </fieldset>
  {:else if caError}
    <p role="alert" class="text-sm text-destructive" data-testid="ca-error">{caError}</p>
  {/if}

  {#if policy === "verify-full"}
    <div
      role="alert"
      class={cn("flex flex-col gap-2 rounded-xl border p-4 text-sm", TONE_CLASS.danger)}
      data-testid="policy-verify-full"
    >
      <p class="font-medium">{m.conn_error_policy_verify_full()}</p>
      <p>{m.conn_policy_verify_full_lead()}</p>
      <div class="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onclick={useVerifyFull} data-testid="use-verify-full">
          {m.conn_policy_use_verify_full()}
        </Button>
        {#if securityHref}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
          <a href={securityHref} class={buttonVariants({ variant: "ghost", size: "sm" })}>
            {m.conn_policy_security_link()}
          </a>
        {/if}
      </div>
    </div>
  {:else if policy === "pinning"}
    <div
      role="alert"
      class={cn("flex flex-col gap-2 rounded-xl border p-4 text-sm", TONE_CLASS.danger)}
      data-testid="policy-pinning"
    >
      <p class="font-medium">{m.conn_error_policy_pinning()}</p>
      <p>{owner ? m.conn_policy_pinning_owner() : m.conn_ca_ask_owner()}</p>
    </div>
  {/if}

  {#if choice}
    <SslModeChoice
      recommended={choice.recommended}
      {busy}
      onchoose={chooseMode}
      oncancel={() => (choice = null)}
    />
  {/if}

  {#if result}
    <TestResult {result}>
      {#snippet fallback()}
        {#if result.error_code === "SSL_VERIFY_FULL_FAILED"}
          <TlsFallback
            fallbacks={result.available_fallbacks ?? []}
            caSupported={result.ca_bundle_upload_supported === true}
            {owner}
            {busy}
            {caError}
            onfallback={(mode) => runTest({ url: withSslmode(url, mode), pem: null })}
            onca={(next) => runTest({ url: withSslmode(url, "verify-full"), pem: next })}
          />
        {/if}
      {/snippet}
    </TestResult>
  {/if}

  {#if formError}
    <p role="alert" class="text-sm text-destructive" data-testid="form-error">
      {formError}
      {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
    </p>
  {/if}

  <div class="flex flex-wrap items-center gap-2">
    <Button
      type="button"
      variant="outline"
      onclick={() => runTest()}
      disabled={busy}
      aria-busy={test.pending}
      data-testid="test"
    >
      {test.pending ? m.conn_testing() : m.conn_test()}
    </Button>
    <Button
      type="submit"
      disabled={busy || saveBlocked}
      aria-busy={save.pending}
      data-testid="save"
    >
      {save.pending ? m.conn_saving() : m.conn_save()}
    </Button>
    {#if sslmodeOf(url)}
      <span class="text-xs text-text-secondary" data-testid="url-sslmode">
        {m.conn_url_sslmode({ mode: sslmodeOf(url) ?? "" })}
      </span>
    {/if}
  </div>
</form>
