<script lang="ts">
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import MessageSquareIcon from "@lucide/svelte/icons/message-square";
  import { createInfiniteQuery, useQueryClient } from "@tanstack/svelte-query";
  import {
    addApprovalComment,
    browserClient,
    listApprovalComments,
    workspace,
    type ApprovalCommentListResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { within } from "#lib/domain/migrations/approvals.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import { ApprovalSender } from "./sender.svelte.ts";

  // The approval thread (Phase 6 task 46): every viewer reads it, newest first and paged by the
  // server's `total`; editors write. `migration_approval_commented` refetches the comments key (D9).

  let {
    workspaceId,
    connectionId,
    migrationId,
    canWrite,
    nameOf,
  }: {
    workspaceId: string;
    connectionId: string;
    migrationId: string;
    canWrite: boolean;
    nameOf: (userId: string | null) => string;
  } = $props();

  const LIMIT = 20;
  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const query = createInfiniteQuery(() => ({
    queryKey: migrationsKeys.comments(scope, connectionId, migrationId, {}),
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      listApprovalComments(
        browserClient(scope),
        connectionId,
        migrationId,
        { sort_by: "created_at", sort_direction: "desc", limit: LIMIT, offset: pageParam },
        signal
      ),
    initialPageParam: 0,
    getNextPageParam: (last: ApprovalCommentListResponse) =>
      last.offset + last.items.length < last.total && last.items.length > 0
        ? last.offset + last.items.length
        : undefined,
  }));
  const comments = $derived(query.data?.pages.flatMap((page) => page.items) ?? []);
  const locale = getLocale();

  let draft = $state("");
  const sender = new ApprovalSender();
  $effect(() => () => sender.abort());
  const valid = $derived(within(draft, 1, 4000));

  async function send() {
    if (!valid) return;
    const comment = draft.trim();
    const ok = await sender.run((key, signal) =>
      addApprovalComment(
        browserClient(scope),
        connectionId,
        migrationId,
        { comment, idempotency_key: key },
        signal
      )
    );
    if (!ok) return;
    draft = "";
    void queryClient.invalidateQueries({
      queryKey: migrationsKeys.connection(scope, connectionId).concat("comments", migrationId),
    });
  }
</script>

<section aria-labelledby={`${id}-title`} class="grid gap-3" data-testid="approval-comments">
  <h3 id={`${id}-title`} class="text-sm font-medium">{m.approval_comments()}</h3>
  {#if canWrite}
    <form
      class="grid gap-2"
      onsubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <Label for={`${id}-comment`}>{m.approval_comment_label()}</Label>
      <Textarea id={`${id}-comment`} bind:value={draft} maxlength={4000} rows={2} />
      {#if sender.problem}
        <Alert.Root variant="destructive">
          <Alert.Title>{m.approval_refused()}</Alert.Title>
          <Alert.Description>{sender.problem}</Alert.Description>
        </Alert.Root>
      {/if}
      <div>
        <Button type="submit" variant="outline" disabled={!valid || sender.sending}>
          {#if sender.sending}<LoaderIcon
              class="motion-safe:animate-spin"
              aria-hidden="true"
            />{/if}
          {m.approval_add_comment()}
        </Button>
      </div>
    </form>
  {/if}
  {#if query.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      {#each [0, 1] as i (i)}<Skeleton class="h-10 w-full" />{/each}
    </div>
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if comments.length === 0}
    <EmptyState icon={MessageSquareIcon} title={m.approval_no_comments()} />
  {:else}
    <ol class="grid gap-2">
      {#each comments as comment (comment.id)}
        <li class="rounded-lg border border-border bg-card p-3" data-testid="approval-comment">
          <div class="flex flex-wrap items-baseline gap-2 text-xs text-text-secondary">
            <span class="font-medium text-foreground">{nameOf(comment.author_id)}</span>
            <time datetime={comment.created_at}
              >{formatAbsolute(comment.created_at, undefined, locale)}</time
            >
          </div>
          <p class="mt-1 text-sm break-words whitespace-pre-wrap">{comment.comment}</p>
        </li>
      {/each}
    </ol>
    {#if query.hasNextPage}
      <div class="flex justify-center">
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onclick={() => void query.fetchNextPage()}
          >{query.isFetchingNextPage ? m.migrations_loading_more() : m.approval_load_more()}</Button
        >
      </div>
    {/if}
  {/if}
</section>
