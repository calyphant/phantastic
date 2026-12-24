<script lang="ts">
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    saveDiffAsMigration,
    schemaRefusal,
    workspace,
    type DiffMigrationResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { MAX_UP_SQL } from "./diff-run.svelte.ts";

  // Save a Compare result as a migration (Phase 5 task 80, D29), under `migration.create`. The
  // dialog says first what the SQL does: it changes this connection to match the target. No diff
  // route returns a down script, so `down_sql` is null. The server's answer decides the rest: the
  // version, a conflict with other pending work, and objects it could only parse loosely.

  let {
    workspaceId,
    connectionId,
    sql,
    target,
    access,
  }: {
    workspaceId: string;
    connectionId: string;
    sql: string;
    /** The result's `target_label`. */
    target: string;
    access: Access;
  } = $props();

  const id = $props.id();
  let open = $state(false);
  let label = $state("");
  let error = $state<string | null>(null);
  let saved = $state<DiffMigrationResponse | null>(null);
  // The saved migration's page, linked once it exists (Phase 6 D32).
  const DETAIL: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]";

  const save = createIntentMutation(
    (body: { label: string; up_sql: string }) =>
      saveDiffAsMigration(browserClient(workspace(workspaceId)), connectionId, body),
    { idempotent: false }
  );

  // Why the button is off, in words: the SQL, then the access.
  const reason = $derived(
    sql.trim() === ""
      ? m.compare_save_empty()
      : sql.length > MAX_UP_SQL
        ? m.compare_save_too_long({ limit: MAX_UP_SQL.toLocaleString() })
        : !access.allowed
          ? access.blocker.label
          : null
  );
  const labelValid = $derived(label.trim().length >= 1 && label.trim().length <= 255);

  function onOpenChange(next: boolean) {
    if (!next && save.pending) return;
    open = next;
    if (!next) {
      label = "";
      error = null;
      saved = null;
      save.reset();
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (save.pending || !labelValid || reason) return;
    error = null;
    try {
      saved = await save.submit({ label: label.trim(), up_sql: sql });
      toast.success(m.compare_saved({ version: saved.version }));
    } catch (failure) {
      // `SCHEMA_REQUEST_INVALID` says in `message` why the SQL or the label was refused
      // (schema-intelligence.md); anything else is worded by its code.
      const refusal = schemaRefusal(failure);
      error =
        refusal.kind === "bad_request"
          ? refusal.message
          : errorText(presentError(failure, {}, { operation: "mutation", fields: ["label"] }));
    }
  }
</script>

<Dialog.Root bind:open={() => open, onOpenChange}>
  {#if access.allowed || access.presentation === "disabled"}
    <Tooltip.Hint text={reason}>
      <Button
        size="sm"
        disabled={reason !== null}
        onclick={() => onOpenChange(true)}
        data-testid="save-diff">{m.compare_save()}</Button
      >
    </Tooltip.Hint>
  {/if}
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>{m.compare_save()}</Dialog.Title>
      <Dialog.Description>{m.compare_save_direction({ target })}</Dialog.Description>
    </Dialog.Header>
    {#if saved}
      <div class="grid gap-3" data-testid="diff-saved">
        <p class="text-sm">
          {m.compare_saved({ version: saved.version })}
        </p>
        {#if pageExists(DETAIL)}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
          <a
            href={pathOf(DETAIL, { workspaceId, connectionId, migrationId: saved.migration_id })}
            class="text-sm text-primary underline-offset-2 hover:underline"
            data-testid="diff-saved-link">{m.compare_saved_open()}</a
          >
        {/if}
        {#if saved.has_conflict}
          <Alert.Root variant="destructive" data-testid="diff-saved-conflict">
            <Alert.Title>{m.compare_saved_conflict()}</Alert.Title>
            <Alert.Description>{m.compare_saved_conflict_hint()}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if saved.parser_fallback_objects?.length}
          <Alert.Root data-testid="diff-saved-fallback">
            <Alert.Title>{m.compare_saved_fallback()}</Alert.Title>
            <Alert.Description
              >{saved.parser_fallback_objects
                .map((o) => (o.table_name ? `${o.table_name}.${o.name}` : o.name))
                .join(", ")}</Alert.Description
            >
          </Alert.Root>
        {/if}
        <Dialog.Footer>
          <Button onclick={() => onOpenChange(false)}>{m.compare_done()}</Button>
        </Dialog.Footer>
      </div>
    {:else}
      <form class="grid gap-3" onsubmit={submit}>
        <div class="grid gap-1">
          <Label for={`${id}-label`}>{m.compare_save_label()}</Label>
          <Input
            id={`${id}-label`}
            maxlength={255}
            autocomplete="off"
            bind:value={label}
            aria-invalid={error ? true : undefined}
          />
        </div>
        {#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
        <Dialog.Footer>
          <Button variant="ghost" type="button" onclick={() => onOpenChange(false)}
            >{m.compare_cancel()}</Button
          >
          <Button type="submit" disabled={!labelValid || save.pending}>{m.compare_save()}</Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
