<script lang="ts" generics="T">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import LockIcon from "@lucide/svelte/icons/lock";
  import type { Snippet } from "svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import type { Access, Blocker } from "#lib/domain/access/can.ts";
  import type { AreaMessages } from "#lib/features/errors/messages.ts";
  import { presentError, type PresentedError } from "#lib/features/errors/present.ts";
  import { m } from "#paraglide/messages.js";

  /** The part of a TanStack query result this view reads. */
  interface QueryLike<D> {
    status: "pending" | "error" | "success";
    data: D | undefined;
    error: unknown;
    refetch?: () => unknown;
  }

  let {
    query,
    access,
    messages = {},
    isEmpty,
    warnings,
    emptyTitle,
    emptyDescription,
    loading,
    empty,
    success,
    warning,
    blocked,
    error,
  }: {
    query: QueryLike<T>;
    /** The `can()` answer for reading this view. A refusal shows the blocker, not the data. */
    access?: Access;
    /** The area's code-to-message map, for `presentError`. */
    messages?: AreaMessages;
    isEmpty?: (data: T) => boolean;
    /** Warnings the answer carries (a truncated result, a stale baseline), shown above it. */
    warnings?: (data: T) => readonly string[];
    emptyTitle?: string;
    emptyDescription?: string;
    loading?: Snippet;
    empty?: Snippet;
    success: Snippet<[T]>;
    warning?: Snippet<[readonly string[], T]>;
    blocked?: Snippet<[Blocker]>;
    error?: Snippet<[PresentedError, (() => void) | undefined]>;
  } = $props();

  // Every view has the six states of C24, in this order: what cannot be seen is never fetched
  // into view, and an error is never shown as empty.
  const view = $derived.by(() => {
    if (access && !access.allowed) return { state: "blocked" as const, blocker: access.blocker };
    if (query.status === "pending") return { state: "loading" as const };
    if (query.status === "error") {
      return {
        state: "error" as const,
        error: presentError(query.error, messages, { operation: "read" }),
      };
    }
    const data = query.data as T;
    if (isEmpty?.(data)) return { state: "empty" as const };
    return { state: "success" as const, data, warnings: warnings?.(data) ?? [] };
  });

  const retry = $derived(query.refetch ? () => void query.refetch?.() : undefined);
</script>

{#if view.state === "blocked"}
  {#if blocked}
    {@render blocked(view.blocker)}
  {:else}
    <Alert.Root data-slot="blocked-state">
      <LockIcon aria-hidden="true" />
      <Alert.Title>{view.blocker.label}</Alert.Title>
      {#if view.blocker.message}
        <Alert.Description>{view.blocker.message}</Alert.Description>
      {/if}
    </Alert.Root>
  {/if}
{:else if view.state === "loading"}
  {#if loading}
    {@render loading()}
  {:else}
    <div role="status" aria-busy="true" class="flex flex-col gap-2" data-slot="loading-state">
      <span class="sr-only">{m.state_loading()}</span>
      <Skeleton class="h-6 w-1/3" />
      <Skeleton class="h-4 w-full" />
      <Skeleton class="h-4 w-5/6" />
    </div>
  {/if}
{:else if view.state === "error"}
  {#if error}
    {@render error(view.error, retry)}
  {:else}
    <ErrorState error={view.error} onRetry={retry} />
  {/if}
{:else if view.state === "empty"}
  {#if empty}
    {@render empty()}
  {:else}
    <EmptyState title={emptyTitle ?? m.state_empty()} description={emptyDescription} />
  {/if}
{:else}
  {#if view.warnings.length > 0}
    {#if warning}
      {@render warning(view.warnings, view.data)}
    {:else}
      <Alert.Root class="mb-3" data-slot="warning-state">
        <CircleAlertIcon aria-hidden="true" />
        <Alert.Title>{m.state_warning()}</Alert.Title>
        <Alert.Description>
          <ul class="list-disc pl-4">
            {#each view.warnings as line, index (index)}
              <li>{line}</li>
            {/each}
          </ul>
        </Alert.Description>
      </Alert.Root>
    {/if}
  {/if}
  {@render success(view.data)}
{/if}
