<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    isApiError,
    removeConnectionCaBundle,
    uploadConnectionCaBundle,
    workspace,
    type ConnectionResponse,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import CaFileField from "../CaFileField.svelte";
  import Fingerprint from "../Fingerprint.svelte";
  import { connectionCode, connectionErrorText, reportConnectionError } from "../messages.ts";
  import { refetchConnection } from "./store.ts";

  // The connection's own CA bundle (task 34), the owner's. The file is size-checked before it is
  // read and sent; the PEM lives only until the answer and is never logged (D16). Both answers
  // carry only the fingerprint, so the connection is read again afterwards.

  let { connection }: { connection: ConnectionResponse } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const wait = createWait();
  let pem = $state<string | null>(null);
  let field = $state<{ clear: () => void } | null>(null);
  let fileError = $state<string | null>(null);
  let problem = $state<string | null>(null);
  let open = $state(false);
  let removeProblem = $state<string | null>(null);
  $effect(() => () => {
    pem = null;
    wait.dispose();
  });

  const client = () => browserClient(workspace(connection.workspace_id));
  const upload = createIntentMutation(
    (body: string) => uploadConnectionCaBundle(client(), connection.id, body),
    { idempotent: false }
  );

  async function submit() {
    if (upload.pending || wait.waiting || pem === null) return;
    fileError = null;
    problem = null;
    try {
      await upload.submit(pem);
      pem = null;
      field?.clear();
      await refetchConnection(queryClient, connection);
      toast.success(m.conn_ca_uploaded());
    } catch (error) {
      // The PEM is dropped whatever the answer; a retry reads the file again.
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      reportConnectionError(error, "upload-ca-bundle");
      const code = connectionCode(error);
      const text = connectionErrorText(error, "upload-ca-bundle");
      if (
        code === "CA_BUNDLE_INVALID_PEM" ||
        code === "CA_BUNDLE_TOO_LARGE" ||
        (isApiError(error) && error.status === 413)
      ) {
        fileError = text;
      } else {
        problem = text;
      }
    }
  }

  // A new attempt starts clean: the last attempt's failure is not this one's (C12).
  function ask() {
    removeProblem = null;
    open = true;
  }

  async function remove() {
    removeProblem = null;
    try {
      await removeConnectionCaBundle(client(), connection.id);
      await refetchConnection(queryClient, connection);
      toast.success(m.conn_ca_removed());
    } catch (error) {
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      reportConnectionError(error, "remove-ca-bundle");
      removeProblem =
        connectionCode(error) === "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED"
          ? m.conn_ca_remove_policy()
          : connectionErrorText(error, "remove-ca-bundle");
      throw error;
    }
  }
</script>

<Section title={m.conn_ca_title()} description={m.conn_ca_settings_lead()}>
  <div class="flex flex-col gap-4" data-testid="ca-bundle-section">
    <p class="text-sm" data-testid="ca-current">
      {#if connection.ca_bundle_fingerprint}
        {m.conn_ca_pinned()}: <Fingerprint value={connection.ca_bundle_fingerprint} />
      {:else}
        <span class="text-text-secondary">{m.conn_ca_none_pinned()}</span>
      {/if}
    </p>
    <CaFileField
      bind:this={field}
      id="{id}-file"
      error={fileError}
      disabled={upload.pending}
      onpem={(next) => {
        pem = next;
        fileError = null;
      }}
    />
    {#if problem}
      <p role="alert" class="text-sm text-destructive" data-testid="ca-problem">
        {problem}
        {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
      </p>
    {/if}
  </div>
  {#snippet footer()}
    {#if connection.ca_bundle_fingerprint}
      <Button variant="outline" onclick={ask} disabled={wait.waiting} data-testid="ca-remove"
        >{m.conn_ca_remove()}</Button
      >
    {/if}
    <Button
      onclick={submit}
      disabled={pem === null || upload.pending || wait.waiting}
      aria-busy={upload.pending}
      data-testid="ca-upload"
    >
      {upload.pending ? m.conn_ca_uploading() : m.conn_ca_upload()}
    </Button>
  {/snippet}
</Section>

<ConfirmDialog
  bind:open
  title={m.conn_ca_remove_title()}
  target={connection.name}
  consequence={m.conn_ca_remove_body()}
  confirmLabel={m.conn_ca_remove()}
  cancellable={false}
  confirmDisabled={wait.waiting}
  onConfirm={remove}
>
  {#if removeProblem}<p
      role="alert"
      class="text-sm text-destructive"
      data-testid="ca-remove-problem"
    >
      {removeProblem}
      {#if wait.waiting}{m.conn_wait({ seconds: wait.seconds })}{/if}
    </p>{/if}
</ConfirmDialog>
