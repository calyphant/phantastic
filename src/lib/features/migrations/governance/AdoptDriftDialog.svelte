<script lang="ts">
  import { toast } from "svelte-sonner";
  import {
    adoptDrift,
    browserClient,
    isApiError,
    migrationRefusal,
    workspace,
    type AdoptDriftResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  // Adopt the outside changes as a migration (Phase 6 task 54, D22). Label and custom SQL are
  // both optional; the label is at most 255 characters. The route takes no idempotency key, so
  // the mutation is a plain one-flight intent (SaveDiffDialog's shape). `adopted` links the new
  // migration; `no_drift` says so; a 409 says another schema operation is running. The policy
  // is re-read only once the dialog closes, so the result stays visible until then.

  let {
    workspaceId,
    connectionId,
    access,
    open,
    onOpenChange: setOpen,
    onAdopted,
  }: {
    workspaceId: string;
    connectionId: string;
    access: Access;
    open: boolean;
    onOpenChange: (next: boolean) => void;
    /** After a successful adoption, once the dialog has closed. */
    onAdopted?: () => void;
  } = $props();

  const id = $props.id();
  let label = $state("");
  let customSql = $state("");
  let error = $state<string | null>(null);
  let result = $state<AdoptDriftResponse | null>(null);
  const DETAIL: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]";

  const adopt = createIntentMutation(
    (body: { label?: string; custom_sql?: string }) =>
      adoptDrift(browserClient(workspace(workspaceId)), connectionId, body),
    { idempotent: false }
  );

  const labelValid = $derived(label.trim().length <= 255);
  const resultText = $derived(
    result?.status === "adopted" ? m.governance_adopt_adopted() : m.governance_adopt_no_drift()
  );
  // The adopted migration, when the answer has one and its page exists (Phase 6 D32).
  const adoptedMigration = $derived(
    result?.status === "adopted" && result.migration && pageExists(DETAIL) ? result.migration : null
  );
  const reason = $derived(
    !labelValid ? m.governance_adopt_label_hint() : !access.allowed ? access.blocker.label : null
  );

  // The dialog's own open-change: closing with a saved adoption re-reads the policy.
  function onOpenChange(next: boolean) {
    if (!next && adopt.pending) return;
    setOpen(next);
    if (!next) {
      const adopted = result?.status === "adopted";
      label = "";
      customSql = "";
      error = null;
      result = null;
      adopt.reset();
      if (adopted) onAdopted?.();
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (adopt.pending || reason) return;
    error = null;
    try {
      const trimmedLabel = label.trim();
      const trimmedSql = customSql.trim();
      result = await adopt.submit({
        ...(trimmedLabel ? { label: trimmedLabel } : {}),
        ...(trimmedSql ? { custom_sql: trimmedSql } : {}),
      });
      if (result.status === "adopted") toast.success(m.governance_adopt_adopted());
    } catch (failure) {
      // A 409 is another schema operation running (D22); anything else is worded by its code.
      if (isApiError(failure) && failure.status === 409) {
        error = m.governance_adopt_busy();
      } else {
        const refusal = migrationRefusal(failure);
        error =
          refusal?.message ??
          errorText(presentError(failure, {}, { operation: "mutation", fields: ["label"] }));
      }
    }
  }
</script>

<Dialog.Root bind:open={() => open, onOpenChange}>
  {#if access.allowed || access.presentation === "disabled"}
    <Dialog.Content class="sm:max-w-lg">
      <Dialog.Header>
        <Dialog.Title>{m.governance_adopt_title()}</Dialog.Title>
        <Dialog.Description>{m.governance_adopt_lead()}</Dialog.Description>
      </Dialog.Header>
      {#if result}
        <div class="grid gap-3" data-testid="drift-adopt-result">
          <p class="text-sm">{resultText}</p>
          {#if adoptedMigration}
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
            <a
              href={pathOf(DETAIL, {
                workspaceId,
                connectionId,
                migrationId: adoptedMigration.id,
              })}
              class="text-sm text-primary underline-offset-2 hover:underline"
              data-testid="drift-adopt-open">{m.governance_adopt_open()}</a
            >
          {/if}
          <Dialog.Footer>
            <Button onclick={() => onOpenChange(false)} data-testid="drift-adopt-done">
              {m.governance_adopt_done()}
            </Button>
          </Dialog.Footer>
        </div>
      {:else}
        <form class="grid gap-4" onsubmit={submit}>
          <div class="grid gap-2">
            <Label for="{id}-label">{m.governance_adopt_label()}</Label>
            <Input
              id="{id}-label"
              bind:value={label}
              maxlength={255}
              data-testid="drift-adopt-label"
            />
            <p class="text-xs text-text-secondary">{m.governance_adopt_label_hint()}</p>
          </div>
          <div class="grid gap-2">
            <Label for="{id}-sql">{m.governance_adopt_sql()}</Label>
            <Textarea id="{id}-sql" bind:value={customSql} rows={6} data-testid="drift-adopt-sql" />
            <p class="text-xs text-text-secondary">{m.governance_adopt_sql_hint()}</p>
          </div>
          {#if error}
            <Alert.Root variant="destructive" data-testid="drift-adopt-error">
              <Alert.Title>{m.governance_adopt_failed()}</Alert.Title>
              <Alert.Description>{error}</Alert.Description>
            </Alert.Root>
          {/if}
          {#if adopt.pending}
            <p role="status" class="text-sm text-text-secondary" data-testid="drift-adopt-locked">
              {m.confirm_cannot_stop()}
            </p>
          {/if}
          <Dialog.Footer>
            <Button
              type="submit"
              disabled={adopt.pending || reason !== null}
              aria-busy={adopt.pending}
              data-testid="drift-adopt-submit"
            >
              {m.governance_adopt_action()}
            </Button>
          </Dialog.Footer>
        </form>
      {/if}
    </Dialog.Content>
  {/if}
</Dialog.Root>
