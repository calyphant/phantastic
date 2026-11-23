<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type { SupportGrant, SupportGrantStatus } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { workspaceMessages } from "#lib/features/workspace/messages.ts";
  import { supportAccessQuery } from "#lib/features/workspace/settings/queries.ts";
  import RevokeGrantDialog from "#lib/features/workspace/settings/RevokeGrantDialog.svelte";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Support access (task 48): every grant with its ticket, status and times. No staff identity,
  // code or reason exists in the answer, so none is shown. Pending and active grants can be revoked.

  let { data }: PageProps = $props();

  const access = $derived(can("support_access.manage", { role: data.role }));
  const grants = createQuery(() =>
    supportAccessQuery(
      data.workspaceId,
      true,
      seedOf(data.grants as Settled<SupportGrant[]>, data.loadedAt)
    )
  );
  const STATUS = {
    pending: m.support_status_pending,
    active: m.support_status_active,
    revoked: m.support_status_revoked,
    denied: m.support_status_denied,
    expired: m.support_status_expired,
  } satisfies Record<SupportGrantStatus, () => string>;
  const at = (iso: string | null) =>
    iso ? (formatAbsolute(iso, undefined, getLocale()) ?? iso) : m.none_dash();
  const revocable = (grant: SupportGrant) =>
    grant.status === "pending" || grant.status === "active";

  let target = $state<SupportGrant | null>(null);
  let open = $state(false);
</script>

<section class="flex flex-col gap-4" aria-labelledby="support-title">
  <div>
    <h2 id="support-title" class="text-[15px] font-medium">{m.support_title()}</h2>
    <p class="text-sm text-text-secondary">{m.support_lead()}</p>
  </div>
  <AsyncView
    query={grants}
    messages={workspaceMessages}
    isEmpty={(list) => list.length === 0}
    emptyTitle={m.support_empty()}
  >
    {#snippet success(list)}
      <div class="overflow-x-auto rounded-xl border bg-surface">
        <Table.Root aria-label={m.support_list_label()}>
          <Table.Header>
            <Table.Row>
              <Table.Head>{m.support_col_ticket()}</Table.Head>
              <Table.Head>{m.support_col_status()}</Table.Head>
              <Table.Head>{m.support_col_approved()}</Table.Head>
              <Table.Head>{m.support_col_expires()}</Table.Head>
              <Table.Head>{m.support_col_revoked()}</Table.Head>
              <Table.Head><span class="sr-only">{m.members_col_actions()}</span></Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each list as grant (grant.grant_id)}
              <Table.Row data-testid="grant-row">
                <Table.Cell class="font-mono text-xs">{grant.ticket}</Table.Cell>
                <Table.Cell>
                  <Badge variant="outline">{(STATUS[grant.status] ?? m.state_unknown)()}</Badge>
                </Table.Cell>
                <Table.Cell>{at(grant.approved_at)}</Table.Cell>
                <Table.Cell>{at(grant.expires_at)}</Table.Cell>
                <Table.Cell>{at(grant.revoked_at)}</Table.Cell>
                <Table.Cell class="text-right">
                  {#if access.allowed && revocable(grant)}
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={m.support_revoke_named({ ticket: grant.ticket })}
                      onclick={() => {
                        target = grant;
                        open = true;
                      }}
                    >
                      {m.support_revoke()}
                    </Button>
                  {/if}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>
    {/snippet}
  </AsyncView>
</section>

<RevokeGrantDialog bind:open workspaceId={data.workspaceId} grant={target} />
