<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    switchSslMode,
    workspace,
    type ConnectionResponse,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import Fingerprint from "../Fingerprint.svelte";
  import { sslModeLabel, tlsModeOf } from "../labels.ts";
  import { connectionCode, connectionErrorText, reportConnectionError } from "../messages.ts";
  import SslAdvisoryBanner from "../SslAdvisoryBanner.svelte";
  import { storeConnection } from "./store.ts";

  // TLS (task 33, D5, D6). The switch rewrites only the stored URL's `sslmode` and re-tests before
  // it is kept. Offered: each of the three modes `SwitchSslModeRequest` allows other than the
  // current one (all three when the mode is unknown). The two weaker modes confirm first.

  type Switchable = "verify-full" | "verify-ca" | "require";
  const SWITCHABLE: readonly Switchable[] = ["verify-full", "verify-ca", "require"];

  let {
    connection,
    canEdit,
    owner,
    workspaceFingerprint,
  }: {
    connection: ConnectionResponse;
    canEdit: boolean;
    owner: boolean;
    /** The workspace CA fingerprint; read for the owner only (the policy route is owner-only). */
    workspaceFingerprint: string | null;
  } = $props();

  const queryClient = useQueryClient();
  const wait = createWait();
  const mode = $derived(tlsModeOf(connection));
  const advisory = $derived(connection.capabilities?.ssl_advisory ?? null);
  // The advisory carries "Switch to verify-full" itself, so the row does not repeat it.
  const targets = $derived(
    SWITCHABLE.filter((target) => target !== mode && !(advisory && target === "verify-full"))
  );
  let confirming = $state<Switchable | null>(null);
  let problem = $state<{
    text: string;
    kind: "policy" | "pinning" | "refused" | "reported" | "other";
  } | null>(null);
  $effect(() => () => wait.dispose());

  const switcher = createIntentMutation(
    (target: Switchable) =>
      switchSslMode(browserClient(workspace(connection.workspace_id)), connection.id, target),
    { idempotent: false }
  );

  async function run(target: Switchable) {
    if (switcher.pending || wait.waiting) return;
    problem = null;
    try {
      const next = await switcher.submit(target);
      await storeConnection(queryClient, next);
      toast.success(m.conn_tls_switched({ mode: sslModeLabel(target) ?? target }));
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      // "Noted for support" is shown only for what was actually sent (C47).
      const reported = reportConnectionError(error, "switch-ssl-mode");
      const code = connectionCode(error);
      const text = connectionErrorText(error, "switch-ssl-mode");
      problem = {
        text,
        kind:
          code === "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED"
            ? "policy"
            : code === "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED"
              ? "pinning"
              : code === "SSL_MODE_SWITCH_REFUSED"
                ? "refused"
                : reported
                  ? "reported"
                  : "other",
      };
      throw error;
    }
  }

  function choose(target: Switchable) {
    if (target === "verify-full") void run(target).catch(() => {});
    else {
      // The dialog starts clean: the last attempt's failure is not this one's (C12).
      problem = null;
      confirming = target;
    }
  }

  const weakerConsequence = (target: Switchable | null) =>
    target === "require" ? m.conn_tls_confirm_require() : m.conn_tls_confirm_verify_ca();
</script>

<Section title={m.conn_tls_title()} description={m.conn_tls_settings_lead()}>
  <div class="flex flex-col gap-3" data-testid="tls-section">
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      <dt class="text-text-secondary">{m.conn_tls_mode()}</dt>
      <dd data-testid="settings-tls-mode">
        {#if mode}{sslModeLabel(mode)}
          <span class="font-mono text-xs text-text-secondary">({mode})</span>{:else}<Unknown
            reason={m.conn_tls_unknown()}
          />{/if}
      </dd>
      <dt class="text-text-secondary">{m.conn_trust()}</dt>
      <dd class="flex flex-wrap items-center gap-1" data-testid="trust-line">
        <span>{m.conn_trust_system()}</span>
        {#if owner && workspaceFingerprint}
          <span>+ {m.conn_trust_workspace()}</span><Fingerprint value={workspaceFingerprint} />
        {/if}
        {#if connection.ca_bundle_fingerprint}
          <span>+ {m.conn_trust_connection()}</span><Fingerprint
            value={connection.ca_bundle_fingerprint}
          />
        {/if}
      </dd>
    </dl>
    {#if !owner}
      <p class="text-xs text-text-secondary" data-testid="trust-owner-note">
        {m.conn_trust_owner_note()}
      </p>
    {/if}
    {#if advisory}
      <SslAdvisoryBanner {advisory}>
        {#snippet action()}
          {#if canEdit && mode !== "verify-full"}
            <Button
              size="sm"
              disabled={switcher.pending || wait.waiting}
              onclick={() => choose("verify-full")}
              data-testid="switch-verify-full"
            >
              {m.conn_tls_switch_verify_full()}
            </Button>
          {/if}
        {/snippet}
      </SslAdvisoryBanner>
    {/if}
    {#if canEdit}
      <div class="flex flex-wrap gap-2">
        {#each targets as target (target)}
          <Button
            size="sm"
            variant={target === "verify-full" ? "default" : "outline"}
            disabled={switcher.pending || wait.waiting}
            onclick={() => choose(target)}
            data-testid="switch-{target}"
          >
            {m.conn_tls_switch_to({ mode: target })}
          </Button>
        {/each}
      </div>
    {/if}
    {#if problem}
      <div
        role="alert"
        class={cn("flex flex-col gap-1 rounded-lg border p-3 text-sm", TONE_CLASS.danger)}
        data-testid="tls-problem"
        data-kind={problem.kind}
      >
        <p>{problem.text}</p>
        {#if problem.kind === "policy"}<p class="text-text-secondary">
            {m.conn_tls_policy_note()}
          </p>{/if}
        {#if problem.kind === "pinning"}
          <p class="text-text-secondary">
            {owner ? m.conn_tls_pinning_owner() : m.conn_ca_ask_owner()}
          </p>
        {/if}
        {#if problem.kind === "refused"}<p class="text-text-secondary">
            {m.conn_tls_refused_note()}
          </p>{/if}
        {#if problem.kind === "reported"}<p class="text-text-secondary">
            {m.conn_tls_reported_note()}
          </p>{/if}
      </div>
    {/if}
    {#if wait.waiting}<p class="text-xs text-text-secondary">
        {m.conn_wait({ seconds: wait.seconds })}
      </p>{/if}
  </div>
</Section>

<ConfirmDialog
  bind:open={
    () => confirming !== null,
    (next) => {
      if (!next) confirming = null;
    }
  }
  title={m.conn_tls_confirm_title({ mode: confirming ?? "" })}
  target={connection.name}
  consequence={weakerConsequence(confirming)}
  confirmLabel={m.conn_tls_switch_to({ mode: confirming ?? "" })}
  cancellable={false}
  confirmDisabled={wait.waiting}
  onConfirm={async () => {
    if (!confirming) return;
    await run(confirming);
    confirming = null;
  }}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">
      {problem.text}
      {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
    </p>{/if}
</ConfirmDialog>
