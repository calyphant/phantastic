<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { invalidate } from "$app/navigation";
  import {
    browserClient,
    createShareLink,
    isApiError,
    workspace,
    zCreateShareLinkRequest,
    type ShareLinkResponse,
  } from "#lib/api/index.ts";
  import CopySecret from "#lib/components/copy-secret/CopySecret.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { WORKSPACE_ROLE } from "#lib/features/access/freshness.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // Create a share link (task 30). The new `share_url` is shown once here with CopySecret; the
  // list is read again rather than patched from the answer. A 403 or 404 means the role or the
  // workspace changed under us (the backend revalidates under lock): role and list are reread.

  let { workspaceId }: { workspaceId: string } = $props();

  const queryClient = useQueryClient();
  const id = $props.id();
  let open = $state(false);
  let label = $state("");
  let days = $state("");
  let uses = $state("");
  let errors = $state<Record<string, string>>({});
  let formError = $state<string | null>(null);
  let created = $state<ShareLinkResponse | null>(null);

  const create = createIntentMutation(
    (body: { label: string; expires_in_days: number | null; max_uses: number | null }) =>
      createShareLink(browserClient(workspace(workspaceId)), workspaceId, body),
    {
      idempotent: false,
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: workspaceKeys.shareLinks(workspaceId) }),
    }
  );

  // A close asked for while the link is being created is refused (C25): closing would drop the
  // answer, and the one-time view of the link with it. The note says why until the flight ends.
  let blocked = $state(false);
  const closeRefused = $derived(blocked && create.pending);

  function setOpen(next: boolean) {
    if (!next && create.pending) {
      blocked = true;
      return;
    }
    blocked = false;
    open = next;
  }

  $effect(() => {
    if (open) return;
    label = "";
    days = "";
    uses = "";
    errors = {};
    formError = null;
    created = null;
    create.reset();
  });

  /** An empty field is "none"; anything else must be a whole number. */
  const whole = (raw: string): number | null =>
    raw.trim() === "" ? null : /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (create.pending) return;
    formError = null;
    const body = {
      label: label.trim() || m.links_label_default(),
      expires_in_days: whole(days),
      max_uses: whole(uses),
    };
    const parsed = zCreateShareLinkRequest.safeParse(body);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        next[field] =
          field === "label"
            ? m.links_label_long()
            : field === "expires_in_days"
              ? m.links_days_invalid()
              : m.links_uses_invalid();
      }
    }
    errors = next;
    if (!parsed.success) return;
    try {
      created = await create.submit(body);
    } catch (error) {
      if (isApiError(error) && (error.status === 403 || error.status === 404)) {
        void invalidate(WORKSPACE_ROLE);
        void queryClient.invalidateQueries({ queryKey: workspaceKeys.shareLinks(workspaceId) });
      }
      formError = workspaceErrorText(error, {
        operation: "mutation",
        fields: ["label", "expires_in_days", "max_uses"],
      });
    }
  }
</script>

<Dialog.Root bind:open={() => open, setOpen}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <Button {...props}><PlusIcon aria-hidden="true" />{m.links_create()}</Button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content class="sm:max-w-md">
    {#if created}
      <Dialog.Header>
        <Dialog.Title>{m.links_created_title()}</Dialog.Title>
        <Dialog.Description>{m.links_created_lead()}</Dialog.Description>
      </Dialog.Header>
      <div data-testid="created-link">
        <CopySecret value={created.share_url} label={m.links_url_label()} />
      </div>
      <Dialog.Footer>
        <Button onclick={() => (open = false)}>{m.invite_done()}</Button>
      </Dialog.Footer>
    {:else}
      <Dialog.Header>
        <Dialog.Title>{m.links_create_title()}</Dialog.Title>
        <Dialog.Description>{m.links_create_lead()}</Dialog.Description>
      </Dialog.Header>
      <form id="{id}-form" class="flex flex-col gap-4" onsubmit={submit} novalidate>
        {#each [{ key: "label", text: m.links_label(), hint: null, value: () => label, set: (v: string) => (label = v), placeholder: m.links_label_default(), mode: "text" }, { key: "expires_in_days", text: m.links_expires(), hint: m.links_expires_hint(), value: () => days, set: (v: string) => (days = v), placeholder: "", mode: "numeric" }, { key: "max_uses", text: m.links_max_uses(), hint: m.links_max_uses_hint(), value: () => uses, set: (v: string) => (uses = v), placeholder: "", mode: "numeric" }] as field (field.key)}
          <div class="flex flex-col gap-2">
            <Label for="{id}-{field.key}">{field.text}</Label>
            <Input
              id="{id}-{field.key}"
              bind:value={field.value, field.set}
              placeholder={field.placeholder}
              inputmode={field.mode === "numeric" ? "numeric" : undefined}
              maxlength={field.key === "label" ? 120 : 6}
              autocomplete="off"
              aria-invalid={errors[field.key] ? true : undefined}
              aria-describedby="{id}-{field.key}-hint"
            />
            <p
              id="{id}-{field.key}-hint"
              class={["text-xs", errors[field.key] ? "text-destructive" : "text-text-secondary"]}
            >
              {errors[field.key] ?? field.hint ?? ""}
            </p>
          </div>
        {/each}
        {#if formError}
          <p role="alert" class="text-sm text-destructive" data-testid="form-error">{formError}</p>
        {/if}
      </form>
      {#if closeRefused}
        <p role="status" class="text-sm text-text-secondary" data-testid="dialog-busy">
          {m.dialog_busy()}
        </p>
      {/if}
      <Dialog.Footer>
        <Dialog.Close>
          {#snippet child({ props })}
            <Button variant="ghost" {...props}>{m.confirm_cancel()}</Button>
          {/snippet}
        </Dialog.Close>
        <Button type="submit" form="{id}-form" disabled={create.pending} aria-busy={create.pending}>
          {create.pending ? m.links_creating() : m.links_create()}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
