<script lang="ts">
  import CircleXIcon from "@lucide/svelte/icons/circle-x";
  import LockIcon from "@lucide/svelte/icons/lock";
  import PauseCircleIcon from "@lucide/svelte/icons/pause-circle";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { QueryErrorCodeHint } from "#lib/domain/query/result.ts";
  import { m } from "#paraglide/messages.js";

  // Renders SQL execution errors (including HTTP 200 `error`), timeout strike warnings, 403 role
  // and connection access refusals, 409 lock contention, and 503 CONFIRMATION_UNAVAILABLE (D4, D8).
  let {
    kind,
    message,
    errorCode = null,
    isTimeout = false,
    migrationId = null,
    retryAfter = null,
    migrationHref,
    onRetry,
    onSuggestFix,
  }: {
    kind:
      | "error"
      | "unavailable"
      | "role_refused"
      | "access_refused"
      | "lock_contention"
      | "rate_limited";
    message: string;
    errorCode?: QueryErrorCodeHint | null;
    isTimeout?: boolean;
    migrationId?: string | null;
    retryAfter?: number | null;
    migrationHref?: (id: string) => string;
    onRetry?: () => void;
    onSuggestFix?: () => void;
  } = $props();

  const hint = $derived(
    errorCode === "RLS_VIOLATION"
      ? m.query_hint_rls()
      : errorCode === "MISSING_GRANT"
        ? m.query_hint_grant()
        : errorCode === "READ_ONLY_SESSION"
          ? m.query_hint_read_only_session()
          : null
  );
</script>

{#if kind === "unavailable"}
  <Alert.Root role="status" data-slot="query-unavailable">
    <PauseCircleIcon aria-hidden="true" />
    <Alert.Title>{m.query_confirmation_unavailable_title()}</Alert.Title>
    <Alert.Description class="grid gap-2">
      <p>{m.query_confirmation_unavailable_body()}</p>
      {#if onRetry}
        <Button variant="outline" size="sm" class="w-fit" onclick={onRetry}>
          {m.query_try_again()}
        </Button>
      {/if}
    </Alert.Description>
  </Alert.Root>
{:else if kind === "role_refused" || kind === "access_refused"}
  <Alert.Root role="alert" data-slot="query-access-refused">
    <LockIcon aria-hidden="true" />
    <Alert.Title>
      {kind === "role_refused" ? m.query_role_refused_title() : m.query_access_refused_title()}
    </Alert.Title>
    <Alert.Description class="grid gap-2">
      <p>{message}</p>
      {#if onRetry}
        <Button variant="outline" size="sm" class="w-fit" onclick={onRetry}>
          {m.query_try_again()}
        </Button>
      {/if}
    </Alert.Description>
  </Alert.Root>
{:else if kind === "lock_contention"}
  <Alert.Root role="alert" data-slot="query-lock-contention">
    <LockIcon aria-hidden="true" />
    <Alert.Title>{message}</Alert.Title>
    <Alert.Description class="grid gap-2">
      <p class="font-medium">{m.query_lock_contention_warning()}</p>
      {#if migrationId && migrationHref}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- caller resolves -->
        <a href={migrationHref(migrationId)} class="font-medium underline underline-offset-4">
          {m.query_open_migration()}
        </a>
      {/if}
    </Alert.Description>
  </Alert.Root>
{:else if kind === "rate_limited"}
  <Alert.Root role="status" data-slot="query-rate-limited">
    <PauseCircleIcon aria-hidden="true" />
    <Alert.Title>
      {retryAfter && retryAfter > 0
        ? m.query_rate_limited({ seconds: retryAfter })
        : m.query_rate_limited_title()}
    </Alert.Title>
    <Alert.Description class="grid gap-2">
      <p>{message}</p>
      {#if onRetry}
        <Button variant="outline" size="sm" class="w-fit" onclick={onRetry}>
          {m.query_try_again()}
        </Button>
      {/if}
    </Alert.Description>
  </Alert.Root>
{:else}
  <Alert.Root variant="destructive" role="alert" data-slot="query-error">
    <CircleXIcon aria-hidden="true" />
    <Alert.Title>{errorCode ?? m.query_title()}</Alert.Title>
    <Alert.Description class="grid gap-2">
      <p class="font-mono text-xs">{message}</p>
      {#if hint}
        <p>{hint}</p>
      {/if}
      {#if isTimeout}
        <p class="font-medium">{m.query_timeout_warning()}</p>
      {/if}
      {#if onSuggestFix}
        <Button variant="outline" size="sm" class="w-fit" onclick={onSuggestFix}>
          {m.ai_suggest_fix()}
        </Button>
      {/if}
    </Alert.Description>
  </Alert.Root>
{/if}
