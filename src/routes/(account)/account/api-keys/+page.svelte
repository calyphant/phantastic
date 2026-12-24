<script lang="ts">
  import KeyRoundIcon from "@lucide/svelte/icons/key-round";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    ACCOUNT,
    browserClient,
    isApiError,
    revokeApiKey,
    type ApiKeyItem,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { accountKeys } from "#lib/features/account/keys.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import { apiKeysQuery } from "#lib/features/account/queries.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { workspacesQuery } from "#lib/features/workspaces/queries.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Every active key the person holds, across workspaces (account.md, "API keys"). Keys are
  // created in a workspace's settings; here they are only seen and revoked. No secret is shown.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const keys = createQuery(() => apiKeysQuery({ data: data.keys, loadedAt: data.loadedAt }));
  const workspaces = createQuery(() =>
    workspacesQuery({ data: data.workspaces, loadedAt: data.loadedAt })
  );
  const names = $derived(new Map((workspaces.data ?? []).map((w) => [w.id, w.name])));
  const access = $derived(
    can("account.api_keys", { role: null, impersonating: !!data.impersonation })
  );

  const now = Date.now();
  const expired = (key: ApiKeyItem) =>
    key.expires_at !== null && key.expires_at !== undefined && Date.parse(key.expires_at) <= now;
  const when = (iso: string | null | undefined) =>
    iso ? (formatRelative(iso, now, getLocale()) ?? iso) : null;

  const SCOPES = { read: m.keys_scope_read, write: m.keys_scope_write, admin: m.keys_scope_admin };

  let target = $state<ApiKeyItem | null>(null);
  let open = $state(false);
  let problem = $state<string | null>(null);

  const drop = (id: string) =>
    queryClient.setQueryData<ApiKeyItem[]>(accountKeys.apiKeys(), (list) =>
      list?.filter((k) => k.id !== id)
    );

  // A sent revoke cannot be called back, so the dialog holds until it answers (cancellable=false).
  async function revoke() {
    const key = target;
    if (!key) return;
    problem = null;
    try {
      await revokeApiKey(browserClient(ACCOUNT), key.id);
    } catch (error) {
      // Already gone: the list catches up and nothing is wrong (D13).
      if (!(isApiError(error) && error.status === 404)) {
        problem = errorText(presentError(error, accountMessages, { operation: "mutation" }));
        throw error;
      }
    }
    drop(key.id);
    toast.success(m.keys_revoked({ name: key.name }));
    void queryClient.invalidateQueries({ queryKey: accountKeys.apiKeys() });
  }

  function ask(key: ApiKeyItem) {
    target = key;
    problem = null;
    open = true;
  }

  const settingsHref = (workspaceId: string) =>
    pageExists("/w/[workspaceId]/settings/api-keys")
      ? pathOf("/w/[workspaceId]/settings/api-keys", { workspaceId })
      : null;
</script>

<PageHeader title={m.keys_title()} lead={m.keys_lead()} />

<AsyncView
  query={keys}
  messages={accountMessages}
  isEmpty={(list) => list.length === 0}
  emptyTitle={m.keys_empty_title()}
  emptyDescription={m.keys_empty_lead()}
>
  {#snippet success(list)}
    <ul class="flex flex-col gap-3" aria-label={m.keys_list_label()}>
      {#each list as key (key.id)}
        {@const workspaceName = names.get(key.workspace_id)}
        {@const href = settingsHref(key.workspace_id)}
        <li
          class="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-surface px-4 py-3 shadow-(--elevation-sm)"
          data-testid="key-row"
        >
          <div class="flex min-w-0 items-start gap-3">
            <KeyRoundIcon class="mt-0.5 size-4 shrink-0 text-text-secondary" aria-hidden="true" />
            <div class="min-w-0">
              <p class="flex flex-wrap items-center gap-2 font-medium">
                <span class="truncate">{key.name}</span>
                <Badge variant="outline">{(SCOPES[key.scope] ?? m.state_unknown)()}</Badge>
                {#if expired(key)}
                  <Badge variant="outline" class="border-destructive/60">{m.keys_expired()}</Badge>
                {/if}
              </p>
              <p class="font-mono text-xs text-text-secondary">{key.preview}</p>
              <p
                class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-secondary"
              >
                <span>
                  {m.keys_workspace()}
                  {#if workspaceName}
                    {#if href}<a class="underline" {href}>{workspaceName}</a
                      >{:else}{workspaceName}{/if}
                  {:else}
                    <Unknown reason={m.keys_workspace_unknown()} />
                  {/if}
                </span>
                <span>
                  {key.last_used_at
                    ? m.keys_last_used({ when: when(key.last_used_at) ?? "" })
                    : m.keys_never_used()}
                </span>
                {#if key.expires_at && !expired(key)}
                  <span>{m.keys_expires({ when: when(key.expires_at) ?? "" })}</span>
                {/if}
              </p>
            </div>
          </div>
          {#if access.allowed}
            <Button
              variant="outline"
              size="sm"
              aria-label={m.keys_revoke_named({ name: key.name })}
              onclick={() => ask(key)}
            >
              {m.keys_revoke()}
            </Button>
          {/if}
        </li>
      {/each}
    </ul>
  {/snippet}
</AsyncView>

<p class="mt-6 text-sm text-text-secondary">{m.keys_create_note()}</p>

<ConfirmDialog
  bind:open
  cancellable={false}
  title={m.keys_revoke_title()}
  target={target ? `${target.name} (${names.get(target.workspace_id) ?? m.state_unknown()})` : ""}
  consequence={m.keys_revoke_body()}
  confirmLabel={m.keys_revoke()}
  onConfirm={revoke}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
