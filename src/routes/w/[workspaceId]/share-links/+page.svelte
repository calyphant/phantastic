<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    revokeShareLink,
    workspace,
    type ShareLinkResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import CopySecret from "#lib/components/copy-secret/CopySecret.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { workspaceKeys } from "#lib/features/workspace/keys.ts";
  import { workspaceErrorText, workspaceMessages } from "#lib/features/workspace/messages.ts";
  import CreateShareLinkDialog from "#lib/features/workspace/share-links/CreateShareLinkDialog.svelte";
  import { shareLinksQuery } from "#lib/features/workspace/share-links/queries.ts";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // Share links (tasks 29 and 31, D6). `share_url` is a bearer secret: it is shown only inside a
  // masked CopySecret and the raw token is never rendered. Revoke sends the token in the path as
  // teams.md defines it; open guest sessions end through the `share_link_revoked` kill event.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const links = createQuery(() =>
    shareLinksQuery(
      data.workspaceId,
      seedOf(data.links as Settled<ShareLinkResponse[]>, data.loadedAt)
    )
  );
  const manage = $derived(can("share_links.manage", { role: data.role }).allowed);
  const now = Date.now();
  const when = (iso: string) => formatRelative(iso, now, getLocale()) ?? iso;
  const fmt = (n: number) => new Intl.NumberFormat(getLocale()).format(n);

  let target = $state<ShareLinkResponse | null>(null);
  let open = $state(false);
  let problem = $state<string | null>(null);

  async function revoke(signal: AbortSignal) {
    const link = target;
    if (!link) return;
    problem = null;
    try {
      await revokeShareLink(
        browserClient(workspace(data.workspaceId)),
        data.workspaceId,
        link.token
      );
    } catch (error) {
      if (signal.aborted) throw error;
      if (!(isApiError(error) && error.status === 404)) {
        problem = workspaceErrorText(error);
        throw error;
      }
    }
    queryClient.setQueryData<ShareLinkResponse[]>(
      workspaceKeys.shareLinks(data.workspaceId),
      (list) => list?.filter((row) => row.id !== link.id)
    );
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.shareLinks(data.workspaceId) });
    toast.success(m.links_revoked({ label: link.label }));
  }
</script>

<PageHeader title={m.links_title()} lead={m.links_lead()}>
  {#snippet actions()}
    {#if manage}<CreateShareLinkDialog workspaceId={data.workspaceId} />{/if}
  {/snippet}
</PageHeader>

<AsyncView
  query={links}
  messages={workspaceMessages}
  isEmpty={(list) => list.length === 0}
  emptyTitle={m.links_empty()}
  emptyDescription={m.links_empty_lead()}
>
  {#snippet success(list)}
    <div class="overflow-x-auto rounded-xl border bg-surface">
      <Table.Root aria-label={m.links_list_label()}>
        <Table.Header>
          <Table.Row>
            <Table.Head>{m.links_col_label()}</Table.Head>
            <Table.Head>{m.links_col_link()}</Table.Head>
            <Table.Head>{m.links_col_uses()}</Table.Head>
            <Table.Head>{m.links_col_expires()}</Table.Head>
            <Table.Head>{m.links_col_created()}</Table.Head>
            <Table.Head><span class="sr-only">{m.members_col_actions()}</span></Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each list as link (link.id)}
            <Table.Row data-testid="link-row">
              <Table.Cell class="font-medium">{link.label}</Table.Cell>
              <Table.Cell class="min-w-64">
                <CopySecret value={link.share_url} label={m.links_url_label()} />
              </Table.Cell>
              <Table.Cell class="tabular-nums">
                {link.max_uses == null
                  ? m.links_uses_unlimited({ used: fmt(link.use_count) })
                  : m.links_uses_of({ used: fmt(link.use_count), max: fmt(link.max_uses) })}
              </Table.Cell>
              <Table.Cell>{link.expires_at ? when(link.expires_at) : m.links_never()}</Table.Cell>
              <Table.Cell>{when(link.created_at)}</Table.Cell>
              <Table.Cell class="text-right">
                {#if manage}
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={m.links_revoke_named({ label: link.label })}
                    onclick={() => {
                      target = link;
                      problem = null;
                      open = true;
                    }}
                  >
                    {m.links_revoke()}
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

<ConfirmDialog
  bind:open
  title={m.links_revoke_title()}
  target={target?.label ?? ""}
  consequence={m.links_revoke_body()}
  confirmLabel={m.links_revoke()}
  onConfirm={revoke}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>
