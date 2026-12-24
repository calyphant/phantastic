<script lang="ts">
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import MessageSquareTextIcon from "@lucide/svelte/icons/message-square-text";
  import {
    browserClient,
    explainConflicts,
    isApiError,
    workspace,
    type ExplainConflictsResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";

  // Explain with AI on the Conflicts tab (Phase 6 task 38, D16). The answer is advisory: it is
  // labelled so, it changes nothing (the server guarantees every `can_*` flag is false), and the
  // deterministic report above stays the source of what to do. Each documented failure is worded.

  let {
    workspaceId,
    connectionId,
    migrationId,
  }: { workspaceId: string; connectionId: string; migrationId: string } = $props();

  let answer = $state.raw<ExplainConflictsResponse | null>(null);
  let problem = $state<string | null>(null);
  let sending = $state(false);
  let controller: AbortController | null = null;
  $effect(() => () => controller?.abort());

  function wording(error: unknown): string {
    if (!isApiError(error)) return m.error_network();
    switch (error.status) {
      case 429:
        return m.migrations_explain_quota();
      case 413:
        return m.migrations_explain_too_large();
      case 502:
        return m.migrations_explain_provider();
      case 503:
        return m.migrations_explain_unavailable();
      default:
        return error.message || error.code;
    }
  }

  async function explain() {
    if (sending) return;
    sending = true;
    problem = null;
    controller = new AbortController();
    const signal = controller.signal;
    try {
      const result = await explainConflicts(
        browserClient(workspace(workspaceId)),
        connectionId,
        migrationId,
        signal
      );
      if (!signal.aborted) answer = result;
    } catch (error) {
      if (!signal.aborted) problem = wording(error);
    } finally {
      sending = false;
      controller = null;
    }
  }
</script>

<section aria-labelledby="explain-title" class="grid gap-2" data-testid="explain-conflicts">
  <div class="flex flex-wrap items-center gap-3">
    <h3 id="explain-title" class="text-sm font-medium">{m.migrations_explain_title()}</h3>
    <Button
      variant="outline"
      size="sm"
      disabled={sending}
      onclick={() => void explain()}
      data-testid="explain-send"
    >
      {#if sending}
        <LoaderIcon class="motion-safe:animate-spin" aria-hidden="true" />
      {:else}
        <MessageSquareTextIcon aria-hidden="true" />
      {/if}
      {answer ? m.migrations_explain_again() : m.migrations_explain()}
    </Button>
  </div>
  {#if problem}
    <p class="text-sm text-destructive" role="alert" data-testid="explain-problem">{problem}</p>
  {/if}
  {#if answer}
    <Alert.Root data-testid="explain-answer" aria-live="polite">
      <MessageSquareTextIcon aria-hidden="true" />
      <Alert.Title class="flex flex-wrap items-center gap-2">
        {m.migrations_explain_answer()}
        <Badge variant="outline">{m.migrations_explain_advisory()}</Badge>
      </Alert.Title>
      <Alert.Description>
        <p class="whitespace-pre-line">{answer.advisory.explanation}</p>
        <p class="mt-2 text-xs text-text-secondary">{m.migrations_explain_changes_nothing()}</p>
      </Alert.Description>
    </Alert.Root>
  {/if}
</section>
