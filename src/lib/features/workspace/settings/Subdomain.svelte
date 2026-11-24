<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    setSubdomain,
    workspace,
    zUpdateSubdomainRequest,
    type PlanCode,
    type WorkspaceResolveResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import type { Seed } from "#lib/features/account/queries.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText, workspaceMessages } from "../messages.ts";
  import { resolveQuery } from "./queries.ts";

  // The subdomain (task 37). Once set it is read-only: only support changes it (teams.md). With
  // none, an owner on Team and above chooses "Choose for me" (`null`) or a label of 3 to 48.
  // Because it cannot be undone from here, the form only validates; the request is sent from a
  // confirmation that names what will be set (C39).

  let {
    workspaceId,
    tier,
    isOwner,
    seed,
  }: {
    workspaceId: string;
    /** The plan from `GET /billing/limits`, or `null` when it could not be read. */
    tier: PlanCode | null;
    isOwner: boolean;
    seed?: Seed<WorkspaceResolveResponse>;
  } = $props();

  const ELIGIBLE: readonly PlanCode[] = ["team", "business", "enterprise"];
  const queryClient = useQueryClient();
  const id = $props.id();
  const resolved = createQuery(() => resolveQuery(workspaceId, seed));
  let mode = $state<"auto" | "custom">("auto");
  let label = $state("");
  let fieldError = $state<string | null>(null);
  let formError = $state<string | null>(null);
  let confirming = $state(false);
  /** The value the confirmation was opened for, so an edit behind it cannot change what is sent. */
  let pendingSubdomain = $state<string | null>(null);

  const set = createIntentMutation(
    (subdomain: string | null) =>
      setSubdomain(browserClient(workspace(workspaceId)), workspaceId, subdomain),
    {
      idempotent: false,
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: workspaceKeys.resolve(workspaceId) }),
    }
  );

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (set.pending) return;
    formError = null;
    const subdomain = mode === "auto" ? null : label.trim().toLowerCase();
    if (!zUpdateSubdomainRequest.safeParse({ subdomain }).success) {
      fieldError = m.subdomain_label_invalid();
      return;
    }
    fieldError = null;
    pendingSubdomain = subdomain;
    confirming = true;
  }

  /** Sends the confirmed value. A refusal closes the confirmation and is shown on the form. */
  async function apply() {
    const subdomain = pendingSubdomain;
    try {
      const answer = await set.submit(subdomain);
      toast.success(m.subdomain_saved({ label: answer.subdomain ?? "" }));
    } catch (error) {
      if (isApiError(error) && error.status === 403 && error.code === "ENTITLEMENT_EXCEEDED") {
        formError = m.subdomain_tier();
        return;
      }
      if (isApiError(error) && error.status === 403 && error.code === "SUBDOMAIN_LOCKED") {
        void queryClient.invalidateQueries({ queryKey: workspaceKeys.resolve(workspaceId) });
      }
      const text = workspaceErrorText(error, { operation: "mutation", fields: ["subdomain"] });
      if (
        subdomain !== null &&
        isApiError(error) &&
        (error.status === 409 || error.status === 422)
      ) {
        fieldError = text;
      } else {
        formError = text;
      }
    }
  }
</script>

<Section title={m.subdomain_title()} description={m.subdomain_lead()}>
  <AsyncView query={resolved} messages={workspaceMessages}>
    {#snippet success(current)}
      {#if current.subdomain}
        <p class="text-sm" data-testid="subdomain-current">
          {m.subdomain_current({
            host: current.redirect_url ? new URL(current.redirect_url).host : current.subdomain,
          })}
        </p>
        <p class="mt-1 text-sm text-text-secondary">{m.subdomain_locked()}</p>
      {:else if tier === null || !ELIGIBLE.includes(tier)}
        <p class="text-sm text-text-secondary">{m.subdomain_none()} {m.subdomain_tier()}</p>
      {:else if !isOwner}
        <p class="text-sm text-text-secondary">{m.subdomain_none()} {m.subdomain_owner_only()}</p>
      {:else}
        <form id="{id}-form" class="flex flex-col gap-4" onsubmit={submit} novalidate>
          <RadioGroup.Root bind:value={mode} class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
              <RadioGroup.Item value="auto" id="{id}-auto" />
              <Label for="{id}-auto">{m.subdomain_auto()}</Label>
            </div>
            <div class="flex items-center gap-2">
              <RadioGroup.Item value="custom" id="{id}-custom" />
              <Label for="{id}-custom">{m.subdomain_custom()}</Label>
            </div>
          </RadioGroup.Root>
          {#if mode === "custom"}
            <div class="flex flex-col gap-2">
              <Label for="{id}-label">{m.subdomain_label()}</Label>
              <Input
                id="{id}-label"
                bind:value={label}
                maxlength={48}
                autocomplete="off"
                aria-invalid={fieldError ? true : undefined}
                aria-describedby="{id}-hint"
              />
              <p
                id="{id}-hint"
                class={["text-xs", fieldError ? "text-destructive" : "text-text-secondary"]}
              >
                {fieldError ?? m.subdomain_label_hint()}
              </p>
            </div>
          {/if}
          <p class="text-xs text-text-secondary">{m.subdomain_once()}</p>
          {#if formError}<p role="alert" class="text-sm text-destructive">{formError}</p>{/if}
        </form>
      {/if}
    {/snippet}
  </AsyncView>
  {#snippet footer()}
    {#if resolved.data && !resolved.data.subdomain && isOwner && tier && ELIGIBLE.includes(tier)}
      <Button type="submit" form="{id}-form" disabled={set.pending} aria-busy={set.pending}>
        {m.subdomain_save()}
      </Button>
    {/if}
  {/snippet}
</Section>

<ConfirmDialog
  bind:open={confirming}
  title={m.subdomain_confirm_title()}
  target={pendingSubdomain ?? m.subdomain_auto()}
  consequence={m.subdomain_once()}
  confirmLabel={m.subdomain_save()}
  destructive={false}
  onConfirm={apply}
/>
