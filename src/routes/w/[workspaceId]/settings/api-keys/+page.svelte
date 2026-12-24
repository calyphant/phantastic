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
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { ROLE_RANK } from "#lib/domain/access/actions.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { accountKeys } from "#lib/features/account/keys.ts";
  import { workspaceKeys } from "#lib/features/workspace/keys.ts";
  import { workspaceErrorText, workspaceMessages } from "#lib/features/workspace/messages.ts";
  import CreateApiKeyDialog from "#lib/features/workspace/settings/CreateApiKeyDialog.svelte";
  import { workspaceApiKeysQuery } from "#lib/features/workspace/settings/queries.ts";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // This workspace's API keys (task 43, D3): the list, a key's scope, Expired past `expires_at`,
  // create, and revoke as on the account page (a `404` removes the row).

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const keys = createQuery(() =>
    workspaceApiKeysQuery(
      data.workspaceId,
      seedOf(data.keys as Settled<ApiKeyItem[]>, data.loadedAt)
    )
  );
  const access = $derived(
    can("workspace.api_keys", { role: data.role, impersonating: data.impersonating })
  );
  const myRole = $derived(data.role && Object.hasOwn(ROLE_RANK, data.role) ? data.role : null);
  const SCOPES = { read: m.keys_scope_read, write: m.keys_scope_write, admin: m.keys_scope_admin };
  const now = Date.now();
  const expired = (key: ApiKeyItem) => !!key.expires_at && Date.parse(key.expires_at) <= now;
  const when = (iso: string) => formatRelative(iso, now, getLocale()) ?? iso;

  let target = $state<ApiKeyItem | null>(null);
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function revoke(signal: AbortSignal) {
    const key = target;
    if (!key) return;
    problem = null;
    try {
      // Revoking is the person's own act on their own key: the account route (users.md).
      await revokeApiKey(browserClient(ACCOUNT), key.id);
    } catch (error) {
      if (signal.aborted) throw error;
      if (!(isApiError(error) && error.status === 404)) {
        problem = workspaceErrorText(error);
        throw error;
      }
    }
    queryClient.setQueryData<ApiKeyItem[]>(workspaceKeys.apiKeys(data.workspaceId), (rows) =>
      rows?.filter((k) => k.id !== key.id)
    );
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.apiKeys(data.workspaceId) });
    void queryClient.invalidateQueries({ queryKey: accountKeys.apiKeys() });
    toast.success(m.keys_revoked({ name: key.name }));
  }
</script>

<section class="flex flex-col gap-4" aria-labelledby="keys-title">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 id="keys-title" class="text-[15px] font-medium">{m.wskeys_title()}</h2>
      <p class="text-sm text-text-secondary">{m.wskeys_lead()}</p>
    </div>
    {#if access.allowed && myRole}
      <CreateApiKeyDialog workspaceId={data.workspaceId} {myRole} />
    {/if}
  </div>

  <AsyncView
    query={keys}
    messages={workspaceMessages}
    isEmpty={(list) => list.length === 0}
    emptyTitle={m.wskeys_empty()}
    emptyDescription={m.wskeys_empty_lead()}
  >
    {#snippet success(list)}
      <ul class="flex flex-col gap-3" aria-label={m.keys_list_label()}>
        {#each list as key (key.id)}
          <li
            class="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-surface px-4 py-3"
            data-testid="key-row"
          >
            <div class="flex min-w-0 items-start gap-3">
              <KeyRoundIcon class="mt-0.5 size-4 shrink-0 text-text-secondary" aria-hidden="true" />
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-2 font-medium">
                  <span class="truncate">{key.name}</span>
                  <Badge variant="outline">{(SCOPES[key.scope] ?? m.state_unknown)()}</Badge>
                  {#if expired(key)}
                    <Badge variant="outline" class="border-destructive/60">{m.keys_expired()}</Badge
                    >
                  {/if}
                </p>
                <p class="font-mono text-xs text-text-secondary">{key.preview}</p>
                <p
                  class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-secondary"
                >
                  <span>
                    {key.last_used_at
                      ? m.keys_last_used({ when: when(key.last_used_at) })
                      : m.keys_never_used()}
                  </span>
                  {#if key.expires_at && !expired(key)}
                    <span>{m.keys_expires({ when: when(key.expires_at) })}</span>
                  {/if}
                </p>
              </div>
            </div>
            {#if access.allowed}
              <Button
                variant="outline"
                size="sm"
                aria-label={m.keys_revoke_named({ name: key.name })}
                onclick={() => {
                  target = key;
                  problem = null;
                  open = true;
                }}
              >
                {m.keys_revoke()}
              </Button>
            {/if}
          </li>
        {/each}
      </ul>
    {/snippet}
  </AsyncView>
</section>

<ConfirmDialog
  bind:open
  title={m.keys_revoke_title()}
  target={target?.name ?? ""}
  consequence={m.keys_revoke_body()}
  confirmLabel={m.keys_revoke()}
  onConfirm={revoke}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
