<script lang="ts" module>
  import type { MigrationResponse, SplitMigrationResponse } from "#lib/api/index.ts";

  /** What a resolve answered: the row patched, or the migrations a split made (D17). */
  export type Resolved =
    { kind: "row"; row: MigrationResponse } | { kind: "split"; result: SplitMigrationResponse };
</script>

<script lang="ts">
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import { createQuery } from "@tanstack/svelte-query";
  import { untrack } from "svelte";
  import {
    browserClient,
    listPendingMigrations,
    migrationRefusal,
    resolveConflict,
    workspace,
    type ResolveConflictRequest,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import {
    initialSplit,
    needsTarget,
    resolveStrategies,
    splitGroups,
    targetsFor,
    type SplitDraft,
    type Strategy,
  } from "#lib/domain/migrations/resolve.ts";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import RenameSuggestions from "./RenameSuggestions.svelte";
  import SplitEditor from "./SplitEditor.svelte";

  // Resolve a conflict (Phase 6 tasks 36 and 37, D16, D17). It offers exactly the strategies the
  // server lists for the row, in a stable order: rebase and squash pick a pending migration of
  // the same series, split assigns the parsed statements to groups, convert to rename picks one
  // of the server's suggestions. A comment goes with any of them; the server says when it is
  // required. One request at a time; the answer goes to the page, which patches the row or, for
  // a split, follows the new migrations.

  let {
    workspaceId,
    connectionId,
    row,
    onresolved,
  }: {
    workspaceId: string;
    connectionId: string;
    /** The detail's row, with `statements` for split. */
    row: MigrationResponse;
    onresolved: (resolved: Resolved) => void;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const strategies = $derived(resolveStrategies(row));
  let strategy = $state<Strategy | null>(untrack(() => resolveStrategies(row)[0] ?? null));
  let target = $state<string | null>(null);
  let draft = $state<SplitDraft>(untrack(() => initialSplit(row.statements ?? [])));
  let rename = $state<number | null>(null);
  let comment = $state("");

  const pending = createQuery(() => ({
    queryKey: migrationsKeys.pending(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listPendingMigrations(browserClient(scope), connectionId, signal),
    enabled: strategy !== null && needsTarget(strategy),
  }));
  const targets = $derived(targetsFor(row, pending.data ?? []));
  const targetRow = $derived(targets.find((other) => other.id === target) ?? null);

  const split = $derived(splitGroups(row.statements ?? [], draft));
  const trimmed = $derived(comment.trim());

  /** The request body, or `null` while the chosen strategy is missing what it needs. */
  const body = $derived.by((): ResolveConflictRequest | null => {
    if (!strategy || trimmed.length > 2000) return null;
    const base = { strategy, ...(trimmed ? { comment: trimmed } : {}) };
    if (needsTarget(strategy))
      return targetRow ? { ...base, target_migration_id: targetRow.id } : null;
    if (strategy === "split") return split.ok ? { ...base, split_groups: split.groups } : null;
    if (strategy === "convert_to_rename") {
      return rename === null ? null : { ...base, rename_suggestion_index: rename };
    }
    return base;
  });

  let sending = $state(false);
  let problem = $state<string | null>(null);
  let controller: AbortController | null = null;
  $effect(() => () => controller?.abort());

  async function submit() {
    if (sending || !body) return;
    sending = true;
    problem = null;
    controller = new AbortController();
    const signal = controller.signal;
    try {
      const answer = await resolveConflict(
        browserClient(scope),
        connectionId,
        row.id,
        body,
        signal
      );
      if (signal.aborted) return;
      onresolved(
        "contract" in answer && answer.contract === "migration_split.v1"
          ? { kind: "split", result: answer }
          : { kind: "row", row: answer as MigrationResponse }
      );
    } catch (error) {
      if (signal.aborted) return;
      const refusal = migrationRefusal(error);
      problem =
        refusal?.code === "SERIES_OPERATION_LOCK_CONTENTION"
          ? m.migrations_resolve_lock()
          : refusal
            ? refusal.message || refusal.code
            : m.error_network();
    } finally {
      sending = false;
      controller = null;
    }
  }

  const LABEL: Record<Strategy, () => string> = {
    accept: m.migrations_strategy_accept,
    rebase: m.migrations_strategy_rebase,
    squash: m.migrations_strategy_squash,
    split: m.migrations_strategy_split,
    skip: m.migrations_strategy_skip,
    convert_to_rename: m.migrations_strategy_rename,
  };
  const HINT: Record<Strategy, () => string> = {
    accept: m.migrations_strategy_accept_hint,
    rebase: m.migrations_strategy_rebase_hint,
    squash: m.migrations_strategy_squash_hint,
    split: m.migrations_strategy_split_hint,
    skip: m.migrations_strategy_skip_hint,
    convert_to_rename: m.migrations_strategy_rename_hint,
  };
  const targetName = (other: MigrationResponse) =>
    other.label ? `${other.version} ${other.label}` : other.version;
</script>

<div class="grid gap-4" data-testid="resolve-panel">
  {#if strategies.length === 0}
    <p class="text-sm text-text-secondary" data-testid="resolve-none">
      {m.migrations_resolve_none()}
    </p>
  {:else}
    <RadioGroup.Root
      value={strategy ?? undefined}
      onValueChange={(next) => (strategy = (next as Strategy | undefined) ?? null)}
      aria-label={m.migrations_resolve_strategy()}
      class="grid gap-2"
    >
      {#each strategies as option (option)}
        <div class="flex items-start gap-3">
          <RadioGroup.Item value={option} id={`${id}-${option}`} class="mt-1" />
          <Label for={`${id}-${option}`} class="grid gap-0.5 font-normal">
            <span class="font-medium">{LABEL[option]()}</span>
            <span class="text-text-secondary">{HINT[option]()}</span>
          </Label>
        </div>
      {/each}
    </RadioGroup.Root>

    {#if strategy && needsTarget(strategy)}
      <div class="grid gap-1.5">
        <Label for={`${id}-target`}>{m.migrations_resolve_target()}</Label>
        {#if pending.status === "pending"}
          <p class="text-sm text-text-secondary">{m.migrations_resolve_target_loading()}</p>
        {:else if pending.status === "error"}
          <p class="text-sm text-destructive" role="alert">
            {m.migrations_resolve_target_failed()}
            <Button
              variant="link"
              size="sm"
              class="h-auto p-0"
              onclick={() => void pending.refetch()}>{m.migrations_try_again()}</Button
            >
          </p>
        {:else if targets.length === 0}
          <p class="text-sm text-text-secondary" data-testid="resolve-no-target">
            {m.migrations_resolve_no_target()}
          </p>
        {:else}
          <Select.Root
            type="single"
            value={target ?? undefined}
            onValueChange={(next) => (target = next ?? null)}
          >
            <Select.Trigger id={`${id}-target`} class="w-full" data-testid="resolve-target"
              >{targetRow
                ? targetName(targetRow)
                : m.migrations_resolve_target_pick()}</Select.Trigger
            >
            <Select.Content>
              {#each targets as other (other.id)}
                <Select.Item value={other.id} label={targetName(other)} />
              {/each}
            </Select.Content>
          </Select.Root>
        {/if}
      </div>
    {:else if strategy === "split" && row.statements}
      <SplitEditor statements={row.statements} bind:draft idPrefix={`${id}-split`} />
    {:else if strategy === "convert_to_rename"}
      <RenameSuggestions
        {workspaceId}
        {connectionId}
        migrationId={row.id}
        bind:selected={rename}
        idPrefix={`${id}-rename`}
      />
    {/if}

    <div class="grid gap-1.5">
      <Label for={`${id}-comment`}>{m.migrations_resolve_comment()}</Label>
      <Textarea
        id={`${id}-comment`}
        bind:value={comment}
        maxlength={2000}
        rows={3}
        data-testid="resolve-comment"
      />
      <p class="text-xs text-text-secondary">{m.migrations_resolve_comment_hint()}</p>
    </div>

    {#if problem}
      <Alert.Root variant="destructive" data-testid="resolve-problem">
        <ShieldAlertIcon aria-hidden="true" />
        <Alert.Title>{m.migrations_resolve_refused()}</Alert.Title>
        <Alert.Description>{problem}</Alert.Description>
      </Alert.Root>
    {/if}

    <Button disabled={!body || sending} onclick={() => void submit()} data-testid="resolve-send">
      {#if sending}<LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />{/if}
      {strategy ? LABEL[strategy]() : m.migrations_resolve()}
    </Button>
  {/if}
</div>
