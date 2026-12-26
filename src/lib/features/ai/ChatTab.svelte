<script lang="ts">
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import {
    classifyAiFailure,
    createChatSession,
    deleteChatSession,
    getChatSession,
    listConnectionChatSessions,
    listWorkspaceChatSessions,
    streamChatTurn,
    type AiChatSessionResponse,
    type Client,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { buildAiContext } from "#lib/domain/ai/context.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { m } from "#paraglide/messages.js";
  import AiMarkdown from "./AiMarkdown.svelte";
  import type { AiState } from "./state.svelte.ts";
  import { AiStreamRunner } from "./stream.svelte.ts";

  // Rendered only when GET /ai/status reported `chat_enabled: true` (Phase 7 D21, Q96).
  let {
    client,
    connectionId,
    ai,
    locale = "en-US",
    zone = undefined,
    onQuotaChanged,
  }: {
    client: Client;
    connectionId: string;
    ai: AiState;
    locale?: string;
    zone?: string | undefined;
    onQuotaChanged?: () => void;
  } = $props();

  const fieldId = $props.id();
  let sessions = $state<AiChatSessionResponse[]>([]);
  let recent = $state<AiChatSessionResponse[]>([]);
  let active = $state<AiChatSessionResponse | null>(null);
  let message = $state("");
  let error = $state<string | null>(null);
  let deleteError = $state<string | null>(null);
  let creating = $state(false);
  let limitReached = $state(false);
  let deleteOpen = $state(false);
  let createController: AbortController | null = null;
  let openController: AbortController | null = null;
  let openSeq = 0;
  const runner = new AiStreamRunner();

  const activeInsertSql = $derived(
    active && active.connection_id === connectionId ? ai.pageContext?.onInsertSql : undefined
  );

  async function refreshLists(signal?: AbortSignal) {
    try {
      const [connList, allList] = await Promise.all([
        listConnectionChatSessions(client, connectionId, signal),
        listWorkspaceChatSessions(client, signal),
      ]);
      if (signal?.aborted) return;
      sessions = connList.sessions;
      recent = allList.sessions.filter((s) => s.connection_id !== connectionId);
    } catch (err) {
      if (signal?.aborted) return;
      error = classifyAiFailure(err).message;
    }
  }

  $effect(() => {
    const conn = connectionId;
    void conn;
    const ac = new AbortController();
    void refreshLists(ac.signal);
    return () => {
      ac.abort();
      createController?.abort();
      openController?.abort();
      runner.stop();
    };
  });

  async function createSession() {
    if (creating) return;
    creating = true;
    error = null;
    limitReached = false;
    createController?.abort();
    const ac = new AbortController();
    createController = ac;
    try {
      const built = buildAiContext(
        (ai.pageContext?.context ?? { sql: ai.pageContext?.sql }) as Record<string, unknown>
      );
      const created = await createChatSession(
        client,
        connectionId,
        {
          context: built.payload,
          use_thinking_model: ai.activeThinking,
        },
        ac.signal
      );
      if (ac.signal.aborted) return;
      active = created;
      sessions = [created, ...sessions];
    } catch (err) {
      if (ac.signal.aborted) return;
      const failure = classifyAiFailure(err);
      if (failure.kind === "chat_session_limit") {
        limitReached = true;
      } else {
        error = failure.message;
        if (failure.kind === "rate_limited" && failure.retryAfter) {
          ai.startCooldown(failure.retryAfter);
        }
      }
    } finally {
      if (createController === ac) createController = null;
      creating = false;
    }
  }

  async function openSession(id: string) {
    runner.reset();
    error = null;
    openController?.abort();
    const ac = new AbortController();
    openController = ac;
    const seq = ++openSeq;
    try {
      const loaded = await getChatSession(client, id, ac.signal);
      if (ac.signal.aborted || seq !== openSeq) return;
      active = loaded;
    } catch (err) {
      if (ac.signal.aborted || seq !== openSeq) return;
      const failure = classifyAiFailure(err);
      error = failure.kind === "not_found" ? m.ai_chat_not_found() : failure.message;
      void refreshLists();
    } finally {
      if (openController === ac) openController = null;
    }
  }

  async function confirmDelete(signal: AbortSignal) {
    if (!active) return;
    const id = active.session_id;
    deleteError = null;
    try {
      await deleteChatSession(client, id, signal);
    } catch (err) {
      const failure = classifyAiFailure(err);
      if (failure.kind !== "not_found") {
        deleteError = failure.message;
        throw err;
      }
    }
    runner.reset();
    active = null;
    sessions = sessions.filter((s) => s.session_id !== id);
    recent = recent.filter((s) => s.session_id !== id);
  }

  async function sendTurn() {
    const text = message.trim();
    if (!active || !text || text.length > 4000 || !ai.canSendRequest || runner.active) return;
    const sessionId = active.session_id;
    const priorTurns = active.turns;
    const nowIso = new Date().toISOString();
    active = {
      ...active,
      turns: [...priorTurns, { role: "user", text, ts: nowIso }],
    };
    message = "";
    error = null;

    const ok = await runner.run(
      (signal) =>
        streamChatTurn(
          client,
          sessionId,
          { message: text, use_thinking_model: ai.activeThinking },
          signal
        ),
      {
        onComplete: onQuotaChanged,
        onRateLimit: (s) => ai.startCooldown(s),
      }
    );

    if (ok && active?.session_id === sessionId) {
      active = {
        ...active,
        turns: [
          ...active.turns,
          { role: "model", text: runner.text, ts: new Date().toISOString() },
        ],
      };
      runner.reset();
    } else if (active?.session_id === sessionId) {
      // Backend commits user+model turns atomically; revert the optimistic user turn on failure.
      active = { ...active, turns: priorTurns };
      message = text;
      if (runner.failure?.kind === "not_found") error = m.ai_chat_not_found();
    }
  }
</script>

<div class="grid gap-3" data-slot="ai-chat-tab">
  <div class="flex items-center justify-between gap-2">
    <Button size="sm" variant="outline" disabled={creating} onclick={createSession}>
      {m.ai_chat_new()}
    </Button>
    {#if active}
      <Button
        size="sm"
        variant="ghost"
        onclick={() => {
          deleteError = null;
          deleteOpen = true;
        }}
      >
        <Trash2Icon class="size-3.5" aria-hidden="true" />
        {m.ai_chat_delete()}
      </Button>
    {/if}
  </div>

  {#if limitReached}
    <Alert.Root role="status">
      <Alert.Description>{m.ai_chat_limit_reached()}</Alert.Description>
    </Alert.Root>
  {:else if error}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if sessions.length > 0}
    <div class="flex flex-wrap gap-1.5">
      {#each sessions as s (s.session_id)}
        <Button
          size="sm"
          variant={active?.session_id === s.session_id ? "default" : "outline"}
          onclick={() => openSession(s.session_id)}
        >
          {s.session_id.slice(0, 8)}
        </Button>
      {/each}
    </div>
  {/if}

  {#if !active}
    <p class="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
      {m.ai_chat_empty()}
    </p>
    {#if recent.length > 0}
      <div class="grid gap-1">
        <h4 class="text-xs font-medium text-muted-foreground">{m.ai_chat_recent()}</h4>
        <div class="flex flex-wrap gap-1.5">
          {#each recent.slice(0, 5) as s (s.session_id)}
            <Button size="sm" variant="ghost" onclick={() => openSession(s.session_id)}>
              <span>{s.session_id.slice(0, 8)}</span>
              <Badge variant="outline" class="ml-1 font-mono text-xs">
                {s.connection_id.slice(0, 6)}
              </Badge>
            </Button>
          {/each}
        </div>
      </div>
    {/if}
  {:else}
    {#if active.connection_id !== connectionId}
      <p class="text-xs text-muted-foreground" role="status">
        {m.ai_chat_other_connection({ id: active.connection_id.slice(0, 8) })}
      </p>
    {/if}
    <div class="grid max-h-80 gap-3 overflow-y-auto rounded-md border p-3">
      {#each active.turns as turn, i (i)}
        <div class="grid gap-1">
          <div class="flex items-center gap-2 text-xs text-muted-foreground">
            <span class="font-medium capitalize">{turn.role}</span>
            <time datetime={turn.ts}
              >{formatAbsolute(turn.ts, zone, locale) ?? m.query_unknown()}</time
            >
          </div>
          {#if turn.role === "model"}
            <AiMarkdown text={turn.text} onInsertSql={activeInsertSql} />
          {:else}
            <p class="text-sm">{turn.text}</p>
          {/if}
        </div>
      {/each}

      {#if runner.text}
        <div class="grid gap-1 border-t pt-2">
          <AiMarkdown text={runner.text} onInsertSql={activeInsertSql} />
        </div>
      {/if}

      {#if runner.status === "torn"}
        <p class="text-xs text-muted-foreground">{m.ai_stream_torn()}</p>
      {:else if runner.failure}
        <p class="text-xs text-destructive" role="alert">{runner.failure.message}</p>
      {/if}
    </div>

    <div class="grid gap-2">
      <Label for="{fieldId}-msg" class="sr-only">{m.ai_chat_placeholder()}</Label>
      <Textarea
        id="{fieldId}-msg"
        bind:value={message}
        rows={2}
        maxlength={4000}
        placeholder={m.ai_chat_placeholder()}
        disabled={runner.active}
        onkeydown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            void sendTurn();
          }
        }}
      />
      <div class="flex gap-2">
        <Button
          size="sm"
          disabled={!message.trim() || !ai.canSendRequest || runner.active}
          onclick={() => void sendTurn()}
        >
          {m.ai_chat_send()}
        </Button>
        {#if runner.active}
          <Button size="sm" variant="outline" onclick={() => runner.stop()}>{m.ai_stop()}</Button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={deleteOpen}
  title={m.ai_chat_delete_title()}
  target={active?.session_id ?? ""}
  consequence={m.ai_chat_delete_body()}
  confirmLabel={m.ai_chat_delete()}
  onConfirm={confirmDelete}
>
  {#if deleteError}
    <p class="text-xs text-destructive" role="alert">{deleteError}</p>
  {/if}
</ConfirmDialog>
