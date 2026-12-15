<script lang="ts">
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import { untrack } from "svelte";
  import {
    browserClient,
    migrationRefusal,
    newIdempotencyKey,
    splitMigration,
    workspace,
    type MigrationResponse,
    type SplitMigrationResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { initialSplit, splitGroups, type SplitDraft } from "#lib/domain/migrations/resolve.ts";
  import { m } from "#paraglide/messages.js";
  import SplitEditor from "./SplitEditor.svelte";

  // Split from the detail header (Phase 6 task 36, D17): `POST .../split` with the groups of the
  // server's parsed statements and one idempotency key for the intent, so a resend after a lost
  // answer replays the split instead of making it twice.

  let {
    workspaceId,
    connectionId,
    row,
    onsplit,
  }: {
    workspaceId: string;
    connectionId: string;
    row: MigrationResponse & { statements: NonNullable<MigrationResponse["statements"]> };
    onsplit: (result: SplitMigrationResponse) => void;
  } = $props();

  const id = $props.id();
  const key = newIdempotencyKey();
  let draft = $state<SplitDraft>(untrack(() => initialSplit(row.statements)));
  let comment = $state("");
  const checked = $derived(splitGroups(row.statements, draft));
  const trimmed = $derived(comment.trim());

  let sending = $state(false);
  let problem = $state<string | null>(null);
  let controller: AbortController | null = null;
  $effect(() => () => controller?.abort());

  async function submit() {
    if (sending || !checked.ok || trimmed.length > 2000) return;
    sending = true;
    problem = null;
    controller = new AbortController();
    const signal = controller.signal;
    try {
      const result = await splitMigration(
        browserClient(workspace(workspaceId)),
        connectionId,
        row.id,
        { groups: checked.groups, idempotency_key: key, ...(trimmed ? { comment: trimmed } : {}) },
        signal
      );
      if (!signal.aborted) onsplit(result);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = migrationRefusal(error);
      problem = refusal ? refusal.message || refusal.code : m.error_network();
    } finally {
      sending = false;
      controller = null;
    }
  }
</script>

<div class="grid gap-4" data-testid="split-panel">
  <p class="text-sm text-text-secondary">{m.migrations_strategy_split_hint()}</p>
  <SplitEditor statements={row.statements} bind:draft idPrefix={`${id}-split`} />
  <div class="grid gap-1.5">
    <Label for={`${id}-comment`}>{m.migrations_resolve_comment()}</Label>
    <Textarea id={`${id}-comment`} bind:value={comment} maxlength={2000} rows={2} />
  </div>
  {#if problem}
    <Alert.Root variant="destructive" data-testid="split-refused">
      <ShieldAlertIcon aria-hidden="true" />
      <Alert.Title>{m.migrations_split_refused()}</Alert.Title>
      <Alert.Description>{problem}</Alert.Description>
    </Alert.Root>
  {/if}
  <Button disabled={!checked.ok || sending} onclick={() => void submit()} data-testid="split-send">
    {#if sending}<LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />{/if}
    {m.migrations_split()}
  </Button>
</div>
