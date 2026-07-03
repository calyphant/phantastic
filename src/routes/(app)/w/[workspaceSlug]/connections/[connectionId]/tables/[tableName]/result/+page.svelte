<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/result/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy, tick } from "svelte";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { AiStreamEvent, AiTaskRequest } from "$lib/api";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const slug = $derived($page.params.workspaceSlug);
  const connId = $derived($page.params.connectionId ?? "");
  const tableName = $derived($page.params.tableName);

  // ── Session payload ──
  interface ExplainPayload {
    tableName: string;
    connectionId: string;
    workspaceSlug: string;
    intent: string;
    sqlContext: string;
    scope: string | string[];
    tableDetails: {
      name: string;
      schema: string;
      kind: string;
      column_count: number;
      row_estimate: number;
    } | null;
    timestamp: number;
  }

  let payload = $state<ExplainPayload | null>(null);
  let payloadMissing = $state(false);

  // ── Message types ──
  type MessageRole = "assistant" | "user";

  interface Message {
    id: string;
    role: MessageRole;
    content: string;
    streaming?: boolean;
    error?: boolean;
    timestamp: number;
  }

  let messages = $state<Message[]>([]);
  let userInput = $state("");
  let streaming = $state(false);
  let abortController = $state<AbortController | null>(null);
  let inputEl = $state<HTMLTextAreaElement | undefined>(undefined);
  let messagesEl = $state<HTMLDivElement | undefined>(undefined);
  let initialStreaming = $state(true); // first load auto-streams

  // ── Helpers ──
  function uid(): string {
    return Math.random().toString(36).slice(2, 9);
  }

  function now(): number {
    return Date.now();
  }

  function fmtTime(ts: number): string {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function buildSystemContext(): string {
    if (!payload) return "";
    const td = payload.tableDetails;
    const meta = td
      ? `Table: ${td.schema}.${td.name} (${td.kind}), ~${td.row_estimate.toLocaleString()} rows, ${td.column_count} columns.`
      : `Table: ${payload.tableName}`;
    const scope =
      payload.scope === "all"
        ? "full schema"
        : Array.isArray(payload.scope)
          ? payload.scope.join(", ")
          : payload.scope;
    return `${meta} Scope explained: ${scope}.`;
  }

  function buildMessages(): Array<{ role: string; content: string }> {
    return messages
      .filter((m) => !m.streaming && !m.error)
      .map((m) => ({ role: m.role, content: m.content }));
  }

  async function scrollToBottom(smooth = true) {
    await tick();
    if (messagesEl) {
      messagesEl.scrollTo({
        top: messagesEl.scrollHeight,
        behavior: smooth ? "smooth" : "instant",
      });
    }
  }

  async function streamAssistantReply(
    intent: string,
    isInitial = false
  ) {
    if (streaming) return;
    if (!connId) {
      messages = [
        ...messages,
        {
          id: uid(),
          role: "assistant",
          content: "Missing connection id in the current route.",
          error: true,
          timestamp: now(),
        },
      ];
      initialStreaming = false;
      return;
    }
    streaming = true;

    const msgId = uid();
    const assistantMsg: Message = {
      id: msgId,
      role: "assistant",
      content: "",
      streaming: true,
      timestamp: now(),
    };
    messages = [...messages, assistantMsg];
    await scrollToBottom(false);

    const abort = new AbortController();
    abortController = abort;

    const sqlContext = payload?.sqlContext ?? "";

    const taskBody: AiTaskRequest = {
      contract_version: "ai.v1",
      task: "table_explain",
      intent,
      context: {
        sql: sqlContext,
        schema_snapshot: payload?.tableDetails
          ? {
              table: payload.tableDetails.name,
              schema: payload.tableDetails.schema,
              kind: payload.tableDetails.kind,
            }
          : undefined,
        user_constraints: {
          previous_messages: buildMessages().slice(0, -1), // exclude the msg being answered
          system_context: buildSystemContext(),
          is_follow_up: !isInitial,
        },
      },
      safety: {
        mode: "read_only_assistant",
        allow_execution: false,
        allow_destructive_sql: false,
      },
    };

    try {
      const result = await api.ai.taskStream(connId, taskBody, { signal: abort.signal });

      if (!result.ok) {
        messages = messages.map((m) =>
          m.id === msgId
            ? {
                ...m,
                content: `Failed to connect to AI: ${result.error.error}`,
                streaming: false,
                error: true,
              }
            : m
        );
        streaming = false;
        initialStreaming = false;
        return;
      }

      for await (const event of result.stream) {
        if (abort.signal.aborted) break;

        const ev = event as AiStreamEvent;

        if (ev.type === "chunk" && ev.text) {
          messages = messages.map((m) =>
            m.id === msgId ? { ...m, content: m.content + ev.text } : m
          );
          await scrollToBottom(false);
        } else if (ev.type === "done") {
          messages = messages.map((m) =>
            m.id === msgId ? { ...m, streaming: false } : m
          );
          break;
        } else if (ev.type === "error") {
          messages = messages.map((m) =>
            m.id === msgId
              ? { ...m, content: ev.error ?? "Stream error.", streaming: false, error: true }
              : m
          );
          break;
        }
      }
    } catch (err) {
      const aborted =
        abort.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError");

      if (!aborted) {
        messages = messages.map((m) =>
          m.id === msgId
            ? {
                ...m,
                content: err instanceof Error ? err.message : "Unexpected error.",
                streaming: false,
                error: true,
              }
            : m
        );
      } else {
        // Treat abort as a complete — keep whatever was streamed
        messages = messages.map((m) =>
          m.id === msgId ? { ...m, streaming: false } : m
        );
      }
    } finally {
      streaming = false;
      initialStreaming = false;
      abortController = null;
      await scrollToBottom();
    }
  }

  async function sendUserMessage() {
    const text = userInput.trim();
    if (!text || streaming) return;

    userInput = "";

    const userMsg: Message = {
      id: uid(),
      role: "user",
      content: text,
      timestamp: now(),
    };
    messages = [...messages, userMsg];
    await scrollToBottom();

    await streamAssistantReply(text, false);
  }

  function stopStream() {
    abortController?.abort();
  }

  function handleInputKeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendUserMessage();
    }
  }

  // ── Export / Copy ──
  function buildExportText(): string {
    const header = [
      `AI Explanation — ${payload?.tableName ?? tableName}`,
      `Generated: ${new Date().toLocaleString()}`,
      payload?.tableDetails
        ? `Table: ${payload.tableDetails.schema}.${payload.tableDetails.name} (${payload.tableDetails.kind})`
        : "",
      "─".repeat(60),
      "",
    ]
      .filter(Boolean)
      .join("\n");

    const conversation = messages
      .filter((m) => !m.streaming)
      .map((m) => {
        const role = m.role === "user" ? "YOU" : "AI";
        const time = fmtTime(m.timestamp);
        return `[${role}] ${time}\n${m.content}`;
      })
      .join("\n\n" + "─".repeat(40) + "\n\n");

    return header + conversation;
  }

  function exportAsText() {
    const text = buildExportText();
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-explanation-${payload?.tableName ?? tableName}-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let copyState = $state<"idle" | "copied">("idle");

  async function copyAll() {
    const text = buildExportText();
    await navigator.clipboard.writeText(text);
    copyState = "copied";
    setTimeout(() => (copyState = "idle"), 2000);
  }

  // ── Init ──
  onMount(async () => {
    // Load payload from sessionStorage
    try {
      const raw = sessionStorage.getItem("ai_explain_payload");
      if (raw) {
        const parsed = JSON.parse(raw) as ExplainPayload;
        // Validate that this payload is for the right table
        if (
          parsed.tableName === tableName &&
          parsed.connectionId === connId
        ) {
          payload = parsed;
        }
      }
    } catch {
      // ignore parse errors
    }

    if (!payload) {
      payloadMissing = true;
      return;
    }

    // Auto-start the initial explanation stream
    await streamAssistantReply(payload.intent, true);
  });

  onDestroy(() => {
    abortController?.abort();
  });

  const hasMessages = $derived(messages.length > 0);
  const lastMessage = $derived(messages[messages.length - 1]);
  const isLastStreaming = $derived(lastMessage?.streaming === true);
  const scopeLabel = $derived(
    payload?.scope === "all"
      ? "Full schema"
      : Array.isArray(payload?.scope)
        ? (payload.scope as string[]).join(", ")
        : (payload?.scope ?? "")
  );
</script>

<svelte:head>
  <title>AI Explanation — {tableName}</title>
</svelte:head>

<div class="result-page">

  <!-- ── Header ── -->
  <div class="result-header">
    <div class="result-header__left">
      <button
        class="back-btn"
        onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}`)}
        aria-label="Back to table"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>

      <div class="result-identity">
        <div class="result-identity__icon">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
            <circle cx="7.5" cy="7.5" r="6" stroke="var(--pulse)" stroke-width="1.2"/>
            <path d="M7.5 4.5v3.5M7.5 10v.5" stroke="var(--pulse)" stroke-width="1.4" stroke-linecap="round"/>
            <circle cx="7.5" cy="7.5" r="2.5" fill="none" stroke="var(--pulse)" stroke-width="0.7" stroke-dasharray="2 1.5"/>
          </svg>
        </div>
        <div class="result-identity__text">
          <h1 class="result-title">AI Explanation</h1>
          <p class="result-meta">
            <span class="mono">{tableName}</span>
            {#if scopeLabel}
              <span class="meta-sep">·</span>
              <span>{scopeLabel}</span>
            {/if}
          </p>
        </div>
      </div>
    </div>

    <div class="result-header__actions">
      {#if hasMessages && !isLastStreaming}
        <button class="action-btn" onclick={copyAll} title="Copy conversation">
          {#if copyState === "copied"}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 7l3.5 3.5 7-7" stroke="var(--success)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Copied
          {:else}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="4.5" y="0.5" width="9" height="9" rx="1.5" stroke="currentColor" stroke-width="1"/>
              <rect x="0.5" y="4.5" width="9" height="9" rx="1.5" stroke="currentColor" stroke-width="1" fill="var(--surface)"/>
            </svg>
            Copy
          {/if}
        </button>

        <button class="action-btn" onclick={exportAsText} title="Export as text file">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M7 2v7M4.5 6.5L7 9l2.5-2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M1.5 11.5h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
          Export
        </button>
      {/if}

      {#if streaming}
        <button class="stop-btn" onclick={stopStream}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor"/>
          </svg>
          Stop
        </button>
      {/if}
    </div>
  </div>

  <!-- ── Body ── -->
  <div class="result-body">

    <!-- Messages area -->
    <div class="messages-area" bind:this={messagesEl}>

      <!-- Payload missing -->
      {#if payloadMissing}
        <div class="empty-state">
          <div class="empty-state__icon">
            <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
              <circle cx="22" cy="22" r="19" stroke="var(--border-strong)" stroke-width="1.5"/>
              <path d="M22 14v8M22 26v2" stroke="var(--border-strong)" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <h2 class="empty-state__title">No explanation context found</h2>
          <p class="empty-state__sub">
            This page expects to be reached via the AI Explain panel on the Schema tab.
            Page refresh clears the context.
          </p>
          <button
            class="back-link"
            onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}`)}
          >
            ← Back to table
          </button>
        </div>

      <!-- Messages -->
      {:else}
        <div class="messages-inner">
          {#each messages as msg (msg.id)}
            <div class="message message--{msg.role}" class:message--error={msg.error}>

              <!-- Avatar -->
              <div class="message__avatar">
                {#if msg.role === "assistant"}
                  <div class="avatar avatar--ai">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
                      <path d="M7 4v3.5M7 9.5v.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                    </svg>
                  </div>
                {:else}
                  <div class="avatar avatar--user">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <circle cx="7" cy="5" r="2.5" stroke="currentColor" stroke-width="1.1"/>
                      <path d="M1.5 12.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
                    </svg>
                  </div>
                {/if}
              </div>

              <!-- Bubble -->
              <div class="message__bubble">
                <div class="message__meta">
                  <span class="message__role">{msg.role === "assistant" ? "AI" : "You"}</span>
                  <span class="message__time">{fmtTime(msg.timestamp)}</span>
                </div>
                <div class="message__content">
                  {#if msg.streaming && msg.content === ""}
                    <!-- Typing indicator -->
                    <div class="typing-dots">
                      <span class="typing-dot"></span>
                      <span class="typing-dot"></span>
                      <span class="typing-dot"></span>
                    </div>
                  {:else}
                    <!-- Render content — preserve newlines and code blocks -->
                    {#each msg.content.split('\n') as line, li (li)}
                      {#if line.startsWith('```') || line.endsWith('```')}
                        <!-- skip fence markers -->
                      {:else if li > 0}
                        <br/>{line}
                      {:else}
                        {line}
                      {/if}
                    {/each}
                    {#if msg.streaming}
                      <span class="cursor-blink">▋</span>
                    {/if}
                  {/if}
                </div>

                {#if msg.error}
                  <div class="message__error-tag">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <circle cx="5.5" cy="5.5" r="4.5" stroke="currentColor" stroke-width="1"/>
                      <path d="M5.5 3.5v2.5M5.5 7.5v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                    </svg>
                    AI response failed
                  </div>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <!-- ── Input area ── -->
    {#if !payloadMissing}
      <div class="input-area">
        <div class="input-area__inner">
          {#if messages.length > 0 && !initialStreaming}
            <div class="conversation-hint">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                <circle cx="5.5" cy="5.5" r="4.5" stroke="currentColor" stroke-width="0.9"/>
                <path d="M3.5 5.5l1.5 1.5 2.5-2.5" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Multi-turn conversation — context is preserved. Refresh to start over.
            </div>
          {/if}

          <div class="input-row">
            <textarea
              bind:this={inputEl}
              bind:value={userInput}
              onkeydown={handleInputKeydown}
              placeholder={initialStreaming
                ? "Generating initial explanation…"
                : streaming
                  ? "Waiting for AI response…"
                  : "Ask a follow-up question about this table…"}
              disabled={streaming}
              class="message-input"
              rows="1"
            ></textarea>
            <button
              class="send-btn"
              onclick={sendUserMessage}
              disabled={!userInput.trim() || streaming}
              aria-label="Send message"
            >
              {#if streaming}
                <span class="send-spinner"></span>
              {:else}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M1 7h12M8 2l5 5-5 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              {/if}
            </button>
          </div>
          <p class="input-hint">Enter to send · Shift+Enter for new line</p>
        </div>
      </div>
    {/if}

  </div>
</div>

<style>
  /* ── Page shell ── */
  .result-page {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg);
  }

  /* ── Header ── */
  .result-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1.25rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    flex-wrap: wrap;
    min-height: 56px;
  }

  .result-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    min-width: 0;
  }

  .back-btn {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.12s;
  }

  .back-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .result-identity {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-width: 0;
  }

  .result-identity__icon {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: color-mix(in oklab, var(--pulse) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--pulse) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .result-title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.01em;
  }

  .result-meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 1px 0 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .meta-sep { opacity: 0.4; }

  .result-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    transition: all 0.12s;
  }

  .action-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .stop-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.75rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--error);
    cursor: pointer;
    transition: all 0.12s;
  }

  .stop-btn:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  /* ── Body ── */
  .result-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* ── Messages ── */
  .messages-area {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scroll-behavior: smooth;
  }

  .messages-inner {
    max-width: 760px;
    margin: 0 auto;
    padding: 1.5rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Individual message ── */
  .message {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    animation: msg-in 0.18s ease both;
  }

  @keyframes msg-in {
    from { opacity: 0; transform: translateY(6px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .message--user {
    flex-direction: row-reverse;
  }

  /* Avatar */
  .avatar {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .avatar--ai {
    background: color-mix(in oklab, var(--pulse) 12%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--pulse) 30%, transparent);
    color: var(--pulse);
  }

  .avatar--user {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-secondary);
  }

  /* Bubble */
  .message__bubble {
    flex: 1;
    min-width: 0;
    max-width: 680px;
  }

  .message--user .message__bubble {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }

  .message__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 0.375rem;
  }

  .message--user .message__meta {
    flex-direction: row-reverse;
  }

  .message__role {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .message__time {
    font-size: 0.6875rem;
    color: var(--text-muted);
    opacity: 0.6;
    font-family: var(--font-mono);
  }

  .message__content {
    display: inline-block;
    padding: 0.875rem 1rem;
    border-radius: 12px;
    font-size: 0.875rem;
    line-height: 1.7;
    color: var(--text-primary);
    max-width: 100%;
    word-break: break-word;
  }

  .message--assistant .message__content {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 4px 12px 12px 12px;
    display: block;
    white-space: pre-wrap;
  }

  .message--user .message__content {
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    color: var(--brand);
    border-radius: 12px 4px 12px 12px;
    font-size: 0.875rem;
    white-space: pre-wrap;
  }

  .message--error .message__content {
    border-color: var(--error-border);
    background: var(--error-subtle);
    color: var(--error);
  }

  .message__error-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-top: 0.375rem;
    font-size: 0.6875rem;
    color: var(--error);
    opacity: 0.8;
  }

  /* Typing dots */
  .typing-dots {
    display: flex;
    gap: 4px;
    align-items: center;
    height: 20px;
  }

  .typing-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--pulse);
    opacity: 0.4;
    animation: typing-bounce 1.2s ease-in-out infinite;
  }

  .typing-dot:nth-child(2) { animation-delay: 0.2s; }
  .typing-dot:nth-child(3) { animation-delay: 0.4s; }

  @keyframes typing-bounce {
    0%, 100% { transform: translateY(0); opacity: 0.4; }
    50% { transform: translateY(-5px); opacity: 1; }
  }

  /* Cursor blink */
  .cursor-blink {
    display: inline-block;
    color: var(--pulse);
    animation: cursor-blink 1s step-end infinite;
    margin-left: 1px;
  }

  @keyframes cursor-blink {
    0%, 100% { opacity: 1; }
    50% { opacity: 0; }
  }

  /* ── Empty state ── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 5rem 2rem;
    text-align: center;
    min-height: 60vh;
  }

  .empty-state__icon { opacity: 0.5; }

  .empty-state__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-state__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 36ch;
    line-height: 1.6;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.5rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
    margin-top: 0.5rem;
  }

  .back-link:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  /* ── Input area ── */
  .input-area {
    border-top: 1px solid var(--border);
    background: var(--surface);
    flex-shrink: 0;
    padding: 0.875rem 1.25rem 1rem;
  }

  .input-area__inner {
    max-width: 760px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .conversation-hint {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    color: var(--text-muted);
    opacity: 0.7;
  }

  .input-row {
    display: flex;
    gap: 0.625rem;
    align-items: flex-end;
  }

  .message-input {
    flex: 1;
    padding: 0.625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-lg);
    outline: none;
    resize: none;
    line-height: 1.5;
    transition: border-color 0.15s;
    min-height: 42px;
    max-height: 160px;
    overflow-y: auto;
    field-sizing: content;
  }

  .message-input:focus {
    border-color: var(--pulse);
    background: var(--surface);
  }

  .message-input::placeholder { color: var(--text-muted); }
  .message-input:disabled { opacity: 0.5; cursor: not-allowed; }

  .send-btn {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-md);
    background: var(--pulse);
    border: none;
    color: #fff;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: opacity 0.12s, transform 0.1s;
    box-shadow: 0 2px 8px color-mix(in oklab, var(--pulse) 30%, transparent);
  }

  .send-btn:hover:not(:disabled) {
    opacity: 0.88;
    transform: translateY(-1px);
  }

  .send-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
    transform: none;
    box-shadow: none;
  }

  .send-spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.65s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  .input-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 0;
    opacity: 0.6;
  }

  .mono { font-family: var(--font-mono); font-size: 0.875em; }

  @media (max-width: 640px) {
    .result-header { padding: 0.625rem 1rem; }
    .messages-inner { padding: 1rem; }
    .input-area { padding: 0.75rem 1rem; }
    .result-meta { display: none; }
  }
</style>
