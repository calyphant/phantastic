<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    cancelDelivery,
    deadLetterDelivery,
    listDeliveries,
    migrationRefusal,
    newIdempotencyKey,
    retryDelivery,
    workspace,
    type NotificationOutboxListResponse,
    type NotificationOutboxStatus,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import InboxIcon from "@lucide/svelte/icons/inbox";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { presentError, errorText } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import { eventTypeLabel } from "./events.ts";

  // The delivery outbox (Phase 6 task 78, D30): the admin dashboard for governance
  // notifications, not the notification bell. Filters and paging are server-side. Retry takes a
  // next attempt (default now); Cancel and Dead-letter take a reason. Each action carries one
  // idempotency key per intent, kept across a retry and renewed after success (C14, C49).

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();

  type Delivery = NotificationOutboxListResponse["items"][number];

  const LIMIT = 50;
  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const locale = getLocale();

  let statusFilter = $state<"all" | NotificationOutboxStatus>("all");
  let channelFilter = $state<"all" | "in_app" | "toast" | "email">("all");

  const filters = $derived({
    ...(statusFilter !== "all" ? { status: statusFilter } : {}),
    ...(channelFilter !== "all" ? { channel: channelFilter } : {}),
    sort_by: "next_attempt_at" as const,
    sort_direction: "asc" as const,
    limit: LIMIT,
  });

  const query = createInfiniteQuery(() => ({
    queryKey: migrationsKeys.deliveries(scope, connectionId, filters),
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      listDeliveries(browserClient(scope), connectionId, { ...filters, offset: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (last: NotificationOutboxListResponse) =>
      last.offset + last.items.length < last.total && last.items.length > 0
        ? last.offset + last.items.length
        : undefined,
  }));

  const deliveries = $derived(query.data?.pages.flatMap((page) => page.items) ?? []);
  const total = $derived(query.data?.pages[0]?.total ?? 0);

  const channelLabel = (channel: "in_app" | "toast" | "email") =>
    channel === "in_app"
      ? m.migrations_activity_deliveries_channel_in_app()
      : channel === "email"
        ? m.migrations_activity_deliveries_channel_email()
        : m.migrations_activity_deliveries_channel_toast();

  // The action dialog: one delivery, one of the three admin actions.
  type Action =
    | { kind: "retry"; delivery: Delivery }
    | { kind: "cancel"; delivery: Delivery }
    | { kind: "dead-letter"; delivery: Delivery };
  let action = $state<Action | null>(null);
  let reason = $state("");
  let nextAttempt = $state("");
  let error = $state<string | null>(null);

  const toLocalInput = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };

  function openAction(next: Action) {
    action = next;
    reason = "";
    nextAttempt = toLocalInput(new Date());
    error = null;
  }

  const act = createIntentMutation(
    (vars: { kind: Action["kind"]; delivery: Delivery }, intent) => {
      const key = intent.idempotencyKey ?? newIdempotencyKey();
      const client = browserClient(scope);
      if (vars.kind === "retry") {
        return retryDelivery(client, connectionId, vars.delivery.id, {
          idempotency_key: key,
          next_attempt_at: new Date(nextAttempt).toISOString(),
        });
      }
      if (vars.kind === "cancel") {
        return cancelDelivery(client, connectionId, vars.delivery.id, {
          idempotency_key: key,
          reason: reason.trim(),
        });
      }
      return deadLetterDelivery(client, connectionId, vars.delivery.id, {
        idempotency_key: key,
        reason: reason.trim(),
      });
    },
    {
      idempotent: true,
      onSuccess: () => {
        toast.success(m.migrations_activity_deliveries_saved());
        action = null;
        void query.refetch();
      },
    }
  );

  const reasonValid = $derived(reason.trim().length >= 1 && reason.trim().length <= 4000);
  const problem = $derived(
    action?.kind === "retry"
      ? nextAttempt === ""
        ? m.migrations_activity_deliveries_retry_at_hint()
        : null
      : !reasonValid
        ? m.migrations_activity_deliveries_reason_hint()
        : null
  );

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!action || act.pending || problem) return;
    error = null;
    try {
      await act.submit({ kind: action.kind, delivery: action.delivery });
    } catch (failure) {
      const refusal = migrationRefusal(failure);
      error =
        refusal?.message ??
        errorText(presentError(failure, {}, { operation: "mutation", fields: ["reason"] }));
    }
  }
</script>

<section aria-label={m.migrations_tab_activity()} data-testid="activity-deliveries">
  <div class="mb-4 flex flex-wrap gap-3">
    <div class="grid gap-2">
      <Label for="{id}-status">{m.migrations_activity_deliveries_status()}</Label>
      <Select.Root
        type="single"
        value={statusFilter}
        onValueChange={(next) => next && (statusFilter = next as "all" | NotificationOutboxStatus)}
      >
        <Select.Trigger
          aria-label={m.migrations_activity_deliveries_status()}
          data-testid="delivery-filter-status"
          >{statusFilter === "all"
            ? m.migrations_activity_deliveries_status_all()
            : statusFilter === "dead_lettered"
              ? m.status_dead_lettered()
              : statusFilter === "sent"
                ? m.status_sent()
                : statusFilter === "pending"
                  ? m.status_pending()
                  : statusFilter === "failed"
                    ? m.status_failed()
                    : m.status_cancelled()}</Select.Trigger
        >
        <Select.Content>
          <Select.Item value="all" label={m.migrations_activity_deliveries_status_all()} />
          <Select.Item value="pending" label={m.status_pending()} />
          <Select.Item value="sent" label={m.status_sent()} />
          <Select.Item value="failed" label={m.status_failed()} />
          <Select.Item value="dead_lettered" label={m.status_dead_lettered()} />
          <Select.Item value="cancelled" label={m.status_cancelled()} />
        </Select.Content>
      </Select.Root>
    </div>
    <div class="grid gap-2">
      <Label for="{id}-channel">{m.migrations_activity_deliveries_channel()}</Label>
      <Select.Root
        type="single"
        value={channelFilter}
        onValueChange={(next) =>
          next && (channelFilter = next as "all" | "in_app" | "toast" | "email")}
      >
        <Select.Trigger
          aria-label={m.migrations_activity_deliveries_channel()}
          data-testid="delivery-filter-channel"
          >{channelFilter === "all"
            ? m.migrations_activity_deliveries_channel_all()
            : channelLabel(channelFilter)}</Select.Trigger
        >
        <Select.Content>
          <Select.Item value="all" label={m.migrations_activity_deliveries_channel_all()} />
          <Select.Item value="in_app" label={m.migrations_activity_deliveries_channel_in_app()} />
          <Select.Item value="toast" label={m.migrations_activity_deliveries_channel_toast()} />
          <Select.Item value="email" label={m.migrations_activity_deliveries_channel_email()} />
        </Select.Content>
      </Select.Root>
    </div>
  </div>

  {#if query.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      {#each [0, 1, 2] as i (i)}<Skeleton class="h-12 w-full" />{/each}
    </div>
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if deliveries.length === 0}
    <EmptyState icon={InboxIcon} title={m.migrations_activity_deliveries_empty()} />
  {:else}
    <ol class="grid gap-2">
      {#each deliveries as delivery (delivery.id)}
        <li
          class="rounded-lg border border-border bg-card p-3"
          data-testid={`delivery-${delivery.id}`}
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium"
              >{delivery.notification_type === "legacy_unclassified"
                ? eventTypeLabel(delivery.recorded_notification_type)
                : eventTypeLabel(delivery.notification_type)}</span
            >
            <StatusBadge kind="delivery" value={delivery.status} />
            <span class="text-xs text-text-secondary">{channelLabel(delivery.channel)}</span>
            <time class="text-xs text-text-secondary" datetime={delivery.created_at}
              >{formatAbsolute(delivery.created_at, undefined, locale)}</time
            >
          </div>
          <p class="mt-2 text-sm text-text-secondary">
            {m.migrations_activity_deliveries_attempts({ count: delivery.attempt_count })}
          </p>
          <dl class="mt-1 grid gap-1 text-sm">
            <div class="flex gap-2">
              <dt class="text-text-secondary">
                {m.migrations_activity_deliveries_next_attempt()}
              </dt>
              <dd>
                <time datetime={delivery.next_attempt_at}
                  >{formatAbsolute(delivery.next_attempt_at, undefined, locale)}</time
                >
              </dd>
            </div>
            {#if delivery.last_error}
              <div class="flex gap-2">
                <dt class="text-text-secondary">
                  {m.migrations_activity_deliveries_last_error()}
                </dt>
                <dd class="break-words">{delivery.last_error}</dd>
              </div>
            {/if}
            {#if delivery.sent_at}
              <div class="flex gap-2">
                <dt class="text-text-secondary">{m.migrations_activity_deliveries_sent_at()}</dt>
                <dd>
                  <time datetime={delivery.sent_at}
                    >{formatAbsolute(delivery.sent_at, undefined, locale)}</time
                  >
                </dd>
              </div>
            {/if}
          </dl>
          <div class="mt-3 flex flex-wrap gap-2">
            {#if delivery.status === "failed"}
              <Button
                variant="outline"
                size="sm"
                onclick={() => openAction({ kind: "retry", delivery })}
                data-testid={`delivery-retry-${delivery.id}`}
              >
                {m.migrations_activity_deliveries_retry()}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onclick={() => openAction({ kind: "dead-letter", delivery })}
                data-testid={`delivery-dead-letter-${delivery.id}`}
              >
                {m.migrations_activity_deliveries_dead_letter()}
              </Button>
            {/if}
            {#if delivery.status === "pending"}
              <Button
                variant="outline"
                size="sm"
                onclick={() => openAction({ kind: "cancel", delivery })}
                data-testid={`delivery-cancel-${delivery.id}`}
              >
                {m.migrations_activity_deliveries_cancel()}
              </Button>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
    <p class="mt-3 text-sm text-text-secondary" data-testid="delivery-showing">
      {m.migrations_activity_deliveries_showing({ shown: deliveries.length, total })}
    </p>
    {#if query.hasNextPage}
      <div class="mt-3 flex justify-center">
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onclick={() => void query.fetchNextPage()}
          data-testid="delivery-load-more"
        >
          {query.isFetchingNextPage
            ? m.migrations_loading_more()
            : m.migrations_load_more()}</Button
        >
      </div>
    {/if}
  {/if}
</section>

<Dialog.Root
  open={action !== null}
  onOpenChange={(next) => {
    if (!next && !act.pending) action = null;
  }}
>
  <Dialog.Content class="sm:max-w-lg">
    {#if action}
      <Dialog.Header>
        <Dialog.Title>
          {action.kind === "retry"
            ? m.migrations_activity_deliveries_retry_title()
            : action.kind === "cancel"
              ? m.migrations_activity_deliveries_cancel_title()
              : m.migrations_activity_deliveries_dead_letter_title()}
        </Dialog.Title>
        <Dialog.Description>
          {action.kind === "retry"
            ? m.migrations_activity_deliveries_retry_text()
            : action.kind === "cancel"
              ? m.migrations_activity_deliveries_cancel_text()
              : m.migrations_activity_deliveries_dead_letter_text()}
        </Dialog.Description>
      </Dialog.Header>
      <form class="grid gap-4" onsubmit={submit}>
        {#if action.kind === "retry"}
          <div class="grid gap-2">
            <Label for="{id}-retry-at">{m.migrations_activity_deliveries_retry_at()}</Label>
            <Input
              id="{id}-retry-at"
              type="datetime-local"
              bind:value={nextAttempt}
              data-testid="delivery-retry-at"
            />
            <p class="text-xs text-text-secondary">
              {m.migrations_activity_deliveries_retry_at_hint()}
            </p>
          </div>
        {:else}
          <div class="grid gap-2">
            <Label for="{id}-reason">{m.migrations_activity_deliveries_reason()}</Label>
            <Textarea
              id="{id}-reason"
              bind:value={reason}
              maxlength={4000}
              data-testid="delivery-reason"
            />
            <p class="text-xs text-text-secondary">
              {m.migrations_activity_deliveries_reason_hint()}
            </p>
          </div>
        {/if}
        {#if error}
          <Alert.Root variant="destructive" data-testid="delivery-error">
            <Alert.Title>{m.migrations_activity_deliveries_failed()}</Alert.Title>
            <Alert.Description>{error}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if act.pending}
          <p role="status" class="text-sm text-text-secondary" data-testid="delivery-locked">
            {m.confirm_cannot_stop()}
          </p>
        {/if}
        <Dialog.Footer>
          <Button
            type="submit"
            disabled={act.pending || problem !== null}
            aria-busy={act.pending}
            data-testid="delivery-submit"
          >
            {action.kind === "retry"
              ? m.migrations_activity_deliveries_retry()
              : action.kind === "cancel"
                ? m.migrations_activity_deliveries_cancel()
                : m.migrations_activity_deliveries_dead_letter()}
          </Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
