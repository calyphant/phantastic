<script lang="ts">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import MoonIcon from "@lucide/svelte/icons/moon";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { Snippet } from "svelte";
  import type { TestConnectionResponse } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { connectionAccess, readOnlyMessage } from "#lib/domain/access/can.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { providerLabel, sslModeLabel } from "../labels.ts";
  import SslAdvisoryBanner from "../SslAdvisoryBanner.svelte";

  // What a test found (task 19, D3). A pass shows the provider, version, the mode that connected
  // and the role's privileges as facts, never as switches. Write access comes from
  // `capabilities.access`; one that could not be verified says so rather than read as read-only
  // (connections.md). A failure shows the server's `error`.

  let { result, fallback }: { result: TestConnectionResponse; fallback?: Snippet } = $props();

  const caps = $derived(result.capabilities ?? null);
  const privileges = $derived(caps?.privileges ?? null);
  const access = $derived(connectionAccess({ capabilities: caps }));
  const readOnly = $derived(access.write !== "yes");
  const provider = $derived(providerLabel(result.cloud_provider));
</script>

<section
  aria-live="polite"
  aria-label={m.conn_test_result()}
  class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
  data-testid="test-result"
  data-success={result.success}
>
  {#if result.success}
    <p class="flex items-center gap-2 font-medium">
      <CircleCheckIcon class="size-4 text-success" aria-hidden="true" />
      {m.conn_test_passed()}
    </p>
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt class="text-text-secondary">{m.conn_provider()}</dt>
      <dd>
        <Badge variant="outline"
          >{#if provider}{provider}{:else}<Unknown />{/if}</Badge
        >
      </dd>
      <dt class="text-text-secondary">{m.conn_version()}</dt>
      <dd>
        {#if result.pg_version}{result.pg_version}{:else}<Unknown />{/if}
      </dd>
      <dt class="text-text-secondary">{m.conn_effective_tls()}</dt>
      <dd data-testid="effective-sslmode">
        {#if result.effective_sslmode}
          {sslModeLabel(result.effective_sslmode) ?? result.effective_sslmode}
          <span class="font-mono text-xs text-text-secondary">({result.effective_sslmode})</span>
        {:else}<Unknown />{/if}
      </dd>
      <dt class="text-text-secondary">{m.conn_role()}</dt>
      <dd>
        {#if privileges}{privileges.current_role}{:else}<Unknown />{/if}
      </dd>
    </dl>

    {#if caps?.pg_version_supported === false}
      <p
        class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.danger)}
        data-testid="version-unsupported"
      >
        {m.conn_version_unsupported()}
      </p>
    {/if}
    {#if caps?.pg_version_warning}
      <p class={cn("rounded-lg border p-2 text-sm", TONE_CLASS.warning)}>
        {caps.pg_version_warning}
      </p>
    {/if}
    {#if result.was_sleeping}
      <p class="flex items-center gap-2 text-sm text-text-secondary" data-testid="was-sleeping">
        <MoonIcon class="size-4" aria-hidden="true" />{m.conn_was_sleeping()}
      </p>
    {/if}
    {#if readOnly}
      <p
        class={cn("flex gap-2 rounded-lg border p-2 text-sm", TONE_CLASS.warning)}
        data-testid="read-only-warning"
      >
        <TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {access.write === "no" ? readOnlyMessage(access.reason) : m.conn_privileges_unknown()}
      </p>
    {/if}
    {#if privileges && privileges.missing_roles.length > 0}
      <p class="text-sm">
        {m.conn_missing_roles()}
        <span class="font-mono text-xs">{privileges.missing_roles.join(", ")}</span>
      </p>
    {/if}
    {#if privileges && privileges.privilege_warnings.length > 0}
      <ul class="list-disc ps-5 text-sm text-text-secondary">
        {#each privileges.privilege_warnings as warning, i (i)}<li>{warning}</li>{/each}
      </ul>
    {/if}
    {#if caps?.ssl_advisory}
      <SslAdvisoryBanner advisory={caps.ssl_advisory} />
    {/if}
  {:else}
    <p class="flex items-center gap-2 font-medium">
      <CircleXIcon class="size-4 text-destructive" aria-hidden="true" />
      {m.conn_test_failed()}
    </p>
    <p class="text-sm" data-testid="test-error">{result.error ?? m.conn_test_failed_no_reason()}</p>
    <p class="text-xs text-text-secondary">{m.conn_test_save_blocked()}</p>
    {#if fallback}{@render fallback()}{/if}
  {/if}
</section>
