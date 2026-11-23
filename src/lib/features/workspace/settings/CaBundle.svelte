<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    removeWorkspaceCaBundle,
    uploadWorkspaceCaBundle,
    workspace,
    type WorkspaceSecurityPolicy,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { workspaceKeys } from "../keys.ts";
  import { workspaceErrorText } from "../messages.ts";

  // The workspace CA bundle (task 42). The file is checked against 32 KiB before it is read or
  // sent; the PEM lives only in the request and is never logged or kept. Remove is idempotent.

  let {
    workspaceId,
    fingerprint,
  }: { workspaceId: string; fingerprint: string | null | undefined } = $props();

  const MAX_BYTES = 32 * 1024;
  const queryClient = useQueryClient();
  const id = $props.id();
  let file = $state<File | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let problem = $state<string | null>(null);
  let open = $state(false);
  let removeProblem = $state<string | null>(null);

  const store = (next: string | null) =>
    queryClient.setQueryData<WorkspaceSecurityPolicy>(
      workspaceKeys.securityPolicy(workspaceId),
      (policy) => (policy ? { ...policy, ca_bundle_fingerprint: next } : policy)
    );

  const upload = createIntentMutation(
    (pem: string) =>
      uploadWorkspaceCaBundle(browserClient(workspace(workspaceId)), workspaceId, pem),
    { idempotent: false }
  );

  function pick(event: Event) {
    problem = null;
    const chosen = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    file = chosen;
    if (chosen && chosen.size > MAX_BYTES) problem = m.ca_too_large();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (upload.pending) return;
    if (!file) {
      problem = m.ca_pick();
      return;
    }
    if (file.size > MAX_BYTES) {
      problem = m.ca_too_large();
      return;
    }
    problem = null;
    try {
      const answer = await upload.submit(await file.text());
      store(answer.ca_bundle_fingerprint);
      file = null;
      if (input) input.value = "";
      toast.success(m.ca_uploaded());
    } catch (error) {
      problem = workspaceErrorText(error, { operation: "mutation" });
    }
  }

  async function remove(signal: AbortSignal) {
    removeProblem = null;
    try {
      const answer = await removeWorkspaceCaBundle(
        browserClient(workspace(workspaceId)),
        workspaceId
      );
      store(answer.ca_bundle_fingerprint);
      toast.success(m.ca_removed());
    } catch (error) {
      if (signal.aborted) throw error;
      removeProblem = workspaceErrorText(error);
      throw error;
    }
  }
</script>

<Section title={m.ca_title()} description={m.ca_lead()}>
  <div class="flex flex-col gap-4">
    <p class="text-sm" data-testid="ca-fingerprint">
      {#if fingerprint}
        {m.ca_fingerprint()}: <code class="font-mono text-xs break-all">{fingerprint}</code>
      {:else}
        <span class="text-text-secondary">{m.ca_none()}</span>
      {/if}
    </p>
    <form id="{id}-form" class="flex flex-col gap-2" onsubmit={submit} novalidate>
      <Label for="{id}-file">{m.ca_file()}</Label>
      <Input
        bind:ref={input}
        id="{id}-file"
        type="file"
        accept=".pem,.crt,application/x-pem-file"
        onchange={pick}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-error` : undefined}
      />
      {#if problem}
        <p id="{id}-error" role="alert" class="text-sm text-destructive">{problem}</p>
      {/if}
    </form>
  </div>
  {#snippet footer()}
    {#if fingerprint}
      <Button variant="outline" onclick={() => (open = true)}>{m.ca_remove()}</Button>
    {/if}
    <Button
      type="submit"
      form="{id}-form"
      disabled={upload.pending || (file !== null && file.size > MAX_BYTES)}
      aria-busy={upload.pending}
    >
      {upload.pending ? m.ca_uploading() : m.ca_upload()}
    </Button>
  {/snippet}
</Section>

<ConfirmDialog
  bind:open
  title={m.ca_remove_title()}
  target={fingerprint ?? ""}
  consequence={m.ca_remove_body()}
  confirmLabel={m.ca_remove()}
  onConfirm={remove}
>
  {#if removeProblem}<p role="alert" class="text-sm text-destructive">{removeProblem}</p>{/if}
</ConfirmDialog>
