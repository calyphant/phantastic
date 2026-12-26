<script lang="ts">
  import { untrack } from "svelte";
  import { streamAiExplain, streamAiSql, type Client } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { m } from "#paraglide/messages.js";
  import AiMarkdown from "./AiMarkdown.svelte";
  import type { AiState } from "./state.svelte.ts";
  import { AiStreamRunner } from "./stream.svelte.ts";

  // NL→SQL (POST /ai/{id}/sql SSE; fences stripped server-side, Q101) and Explain
  // (POST /ai/{id}/explain SSE; replaces deprecated explain-ai, Q100). Never auto-executes SQL.
  let {
    client,
    connectionId,
    ai,
    initialSql = "",
    autoExplain = false,
    onQuotaChanged,
    onOpenInQuery,
  }: {
    client: Client;
    connectionId: string;
    ai: AiState;
    initialSql?: string;
    autoExplain?: boolean;
    onQuotaChanged?: () => void;
    onOpenInQuery?: (sql: string) => void;
  } = $props();

  let prompt = $state("");
  const sqlRunner = new AiStreamRunner();
  const explainRunner = new AiStreamRunner();

  $effect(() => {
    return () => {
      sqlRunner.stop();
      explainRunner.stop();
    };
  });

  function generateSql() {
    const nl = prompt.trim();
    if (!nl || !ai.canSendRequest) return;
    void sqlRunner.run(
      (signal) =>
        streamAiSql(
          client,
          connectionId,
          { natural_language: nl, use_thinking_model: ai.activeThinking },
          signal
        ),
      {
        onComplete: onQuotaChanged,
        onRateLimit: (s) => ai.startCooldown(s),
      }
    );
  }

  function explainSql() {
    const sql = (ai.pageContext?.sql ?? initialSql).trim();
    if (!sql || !ai.canSendRequest) return;
    void explainRunner.run(
      (signal) =>
        streamAiExplain(
          client,
          connectionId,
          { sql, use_thinking_model: ai.activeThinking },
          signal
        ),
      {
        onComplete: onQuotaChanged,
        onRateLimit: (s) => ai.startCooldown(s),
      }
    );
  }

  let lastAutoNonce = -1;
  $effect(() => {
    const nonce = ai.openNonce;
    if (autoExplain && nonce !== lastAutoNonce && (ai.pageContext?.sql ?? initialSql).trim()) {
      lastAutoNonce = nonce;
      untrack(() => explainSql());
    }
  });
</script>

<div class="grid gap-4" data-slot="sql-assist-tab">
  {#if !ai.schemaCacheReady}
    <Alert.Root role="status">
      <Alert.Title>{m.ai_cache_not_ready_title()}</Alert.Title>
      <Alert.Description>{m.ai_cache_not_ready_body()}</Alert.Description>
    </Alert.Root>
  {/if}

  <div class="grid gap-2">
    <Label for="ai-nl-prompt">{m.ai_nl_label()}</Label>
    <Textarea
      id="ai-nl-prompt"
      bind:value={prompt}
      rows={3}
      maxlength={2000}
      placeholder={m.ai_nl_placeholder()}
      disabled={sqlRunner.active}
      onkeydown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) {
          e.preventDefault();
          generateSql();
        }
      }}
    />
    <div class="flex flex-wrap gap-2">
      <Button
        size="sm"
        disabled={!prompt.trim() || !ai.canSendRequest || sqlRunner.active}
        onclick={generateSql}
      >
        {m.ai_generate_sql()}
      </Button>
      {#if sqlRunner.active}
        <Button size="sm" variant="outline" onclick={() => sqlRunner.stop()}>{m.ai_stop()}</Button>
      {/if}
      <Button
        size="sm"
        variant="outline"
        disabled={!(ai.pageContext?.sql ?? initialSql).trim() ||
          !ai.canSendRequest ||
          explainRunner.active}
        onclick={explainSql}
      >
        {m.ai_explain_action()}
      </Button>
      {#if explainRunner.active}
        <Button size="sm" variant="outline" onclick={() => explainRunner.stop()}>
          {m.ai_stop()}
        </Button>
      {/if}
    </div>
  </div>

  {#if sqlRunner.text}
    <div class="grid gap-2 rounded-md border p-3" data-slot="ai-sql-preview">
      <p class="text-xs text-muted-foreground">{m.ai_untrusted_sql_note()}</p>
      <pre class="overflow-x-auto rounded bg-muted p-2 font-mono text-xs"><code
          >{sqlRunner.text}</code
        ></pre>
      <div class="flex flex-wrap gap-2">
        {#if ai.pageContext?.onInsertSql}
          <Button size="sm" onclick={() => ai.pageContext?.onInsertSql?.(sqlRunner.text)}>
            {m.ai_insert_sql()}
          </Button>
        {/if}
        {#if ai.pageContext?.onReplaceSql}
          <Button
            size="sm"
            variant="outline"
            onclick={() => ai.pageContext?.onReplaceSql?.(sqlRunner.text)}
          >
            {m.ai_replace_sql()}
          </Button>
        {:else if onOpenInQuery}
          <Button size="sm" variant="outline" onclick={() => onOpenInQuery(sqlRunner.text)}>
            {m.ai_open_in_query()}
          </Button>
        {/if}
      </div>
    </div>
  {/if}

  {#if sqlRunner.failure?.kind === "schema_cache_not_ready"}
    <Alert.Root role="status">
      <Alert.Title>{m.ai_cache_not_ready_title()}</Alert.Title>
      <Alert.Description>{m.ai_cache_not_ready_body()}</Alert.Description>
    </Alert.Root>
  {:else if sqlRunner.status === "torn"}
    <Alert.Root role="status">
      <Alert.Title>{m.ai_stream_torn()}</Alert.Title>
      <Button size="sm" variant="outline" onclick={generateSql}>{m.ai_retry()}</Button>
    </Alert.Root>
  {:else if sqlRunner.failure}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{sqlRunner.failure.message}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if explainRunner.text}
    <div class="rounded-md border p-3" data-slot="ai-explain-output">
      <AiMarkdown text={explainRunner.text} onInsertSql={ai.pageContext?.onInsertSql} />
    </div>
  {/if}

  {#if explainRunner.failure?.kind === "schema_cache_not_ready"}
    <Alert.Root role="status">
      <Alert.Description>{m.ai_cache_not_ready_title()}</Alert.Description>
    </Alert.Root>
  {:else if explainRunner.status === "torn"}
    <Alert.Root role="status">
      <Alert.Title>{m.ai_stream_torn()}</Alert.Title>
      <Button size="sm" variant="outline" onclick={explainSql}>{m.ai_retry()}</Button>
    </Alert.Root>
  {:else if explainRunner.failure}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{explainRunner.failure.message}</Alert.Description>
    </Alert.Root>
  {/if}
</div>
