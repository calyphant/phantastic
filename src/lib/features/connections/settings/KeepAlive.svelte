<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    updateConnection,
    workspace,
    type ConnectionResponse,
    type UpdateConnectionRequest,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import Section from "#lib/components/page/Section.svelte";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import IntervalSelect from "../IntervalSelect.svelte";
  import { keepAliveStateOf, keepAliveText } from "../labels.ts";
  import { connectionErrorText, reportConnectionError } from "../messages.ts";
  import { createDraft } from "./draft.svelte.ts";
  import { storeConnection } from "./store.ts";

  // Keep-alive (task 32, D8). Gated by the workspace plan's `can_keep_alive`; unknown limits leave
  // the switch on and the server decides (C7). A plan without keep-alive keeps a stored flag but
  // pings nothing, which reads "Paused on this plan", never "On".

  let {
    connection,
    canEdit,
    canKeepAlive,
    planName,
    canChangePlan,
  }: {
    connection: ConnectionResponse;
    canEdit: boolean;
    canKeepAlive: boolean | null;
    planName: string | null;
    canChangePlan: boolean;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const wait = createWait();
  // Drafts over the stored values, so another member's save is never sent back (C12).
  const enabled = createDraft(() => connection.keep_alive_enabled);
  const interval = createDraft(() => connection.keep_alive_interval_seconds);
  const overwritten = $derived(enabled.overwritten || interval.overwritten);
  let problem = $state<string | null>(null);
  let refused = $state(false);
  $effect(() => () => wait.dispose());

  const keepAlive = $derived(keepAliveStateOf(connection, canKeepAlive));
  const locked = $derived(canKeepAlive === false && !connection.keep_alive_enabled);
  const changes = $derived.by(() => {
    const body: UpdateConnectionRequest = {};
    if (enabled.value !== connection.keep_alive_enabled) body.keep_alive_enabled = enabled.value;
    if (interval.value !== connection.keep_alive_interval_seconds)
      body.keep_alive_interval_seconds = interval.value;
    return body;
  });
  const dirty = $derived(Object.keys(changes).length > 0);
  const plansHref = $derived(
    localizeHref(`/w/${encodeURIComponent(connection.workspace_id)}/settings/billing/plans`)
  );

  const update = createIntentMutation(
    (body: UpdateConnectionRequest) =>
      updateConnection(browserClient(workspace(connection.workspace_id)), connection.id, body),
    { idempotent: false }
  );

  async function save() {
    if (!canEdit || update.pending || wait.waiting || !dirty) return;
    problem = null;
    refused = false;
    enabled.dismiss();
    interval.dismiss();
    try {
      const next = await update.submit(changes);
      enabled.value = next.keep_alive_enabled;
      interval.value = next.keep_alive_interval_seconds;
      await storeConnection(queryClient, next);
      toast.success(m.conn_settings_saved());
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      if (isApiError(error) && error.code === "ENTITLEMENT_EXCEEDED") refused = true;
      else {
        reportConnectionError(error, "update");
        problem = connectionErrorText(error, "update");
      }
    }
  }
</script>

<Section title={m.conn_keep_alive()} description={m.conn_keep_alive_hint()}>
  <div class="flex flex-col gap-3" data-testid="keep-alive-section">
    <p class="text-sm" data-testid="keep-alive-status">
      {#if keepAlive.kind === "paused"}
        <span class={cn("rounded-md border px-2 py-0.5", TONE_CLASS.warning)}
          >{keepAliveText(keepAlive)}</span
        >
      {:else}
        {keepAliveText(keepAlive)}
      {/if}
    </p>
    <div class="flex items-center gap-2">
      <Switch
        id="{id}-switch"
        bind:checked={enabled.value}
        disabled={!canEdit || locked}
        aria-describedby="{id}-note"
        data-testid="settings-keep-alive"
      />
      <Label for="{id}-switch">{m.conn_keep_alive_label()}</Label>
    </div>
    {#if enabled.value}
      <div class="flex flex-col gap-1.5">
        <Label for="{id}-interval">{m.conn_keep_alive_interval()}</Label>
        <IntervalSelect id="{id}-interval" bind:value={interval.value} disabled={!canEdit} />
      </div>
    {/if}
    <p id="{id}-note" class="text-xs text-text-secondary">
      {#if canKeepAlive === false}
        {planName
          ? m.conn_keep_alive_not_on_plan({ plan: planName })
          : m.conn_keep_alive_not_on_this_plan()}
      {/if}
      {m.conn_keep_alive_tab_note()}
    </p>
    {#if overwritten}
      <p role="status" class="text-sm text-text-secondary" data-testid="keep-alive-overwritten">
        {m.conn_settings_changed_elsewhere()}
      </p>
    {/if}
    {#if refused}
      <div
        role="alert"
        class={cn("flex flex-col gap-2 rounded-lg border p-3 text-sm", TONE_CLASS.warning)}
        data-testid="keep-alive-refused"
      >
        <p>{m.conn_error_keep_alive_plan()}</p>
        {#if canChangePlan}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- localised -->
          <a href={plansHref} class={buttonVariants({ variant: "outline", size: "sm" })}
            >{m.conn_keep_alive_plans()}</a
          >
        {:else}
          <p class="text-text-secondary">{m.conn_keep_alive_ask_admin()}</p>
        {/if}
      </div>
    {/if}
    {#if problem}
      <p role="alert" class="text-sm text-destructive">
        {problem}
        {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
      </p>
    {/if}
  </div>
  {#snippet footer()}
    {#if canEdit}
      <Button
        onclick={save}
        disabled={!dirty || update.pending || wait.waiting}
        aria-busy={update.pending}
        data-testid="keep-alive-save"
      >
        {update.pending ? m.conn_saving() : m.conn_settings_save()}
      </Button>
    {/if}
  {/snippet}
</Section>
