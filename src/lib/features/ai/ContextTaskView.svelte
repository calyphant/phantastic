<script lang="ts">
  import {
    classifyAiFailure,
    runAiTask,
    streamAiTask,
    type AiContextTaskResponse,
    type Client,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { buildAiContext, READ_ONLY_AI_SAFETY } from "#lib/domain/ai/context.ts";
  import { formatBytes, formatDuration } from "#lib/domain/format/quantity.ts";
  import { m } from "#paraglide/messages.js";
  import AiMarkdown from "./AiMarkdown.svelte";
  import type { AiState } from "./state.svelte.ts";
  import { AiStreamRunner } from "./stream.svelte.ts";

  type ContextTaskName =
    | "query_explain"
    | "query_optimize"
    | "table_explain"
    | "schema_assist"
    | "result_analyze"
    | "error_fix";

  let {
    client,
    connectionId,
    ai,
    locale = "en-US",
    task = "result_analyze",
    intent = "Summarize and explain what matters here.",
    onQuotaChanged,
    onOpenExplain,
    onApplyRewrite,
  }: {
    client: Client;
    connectionId: string;
    ai: AiState;
    locale?: string;
    task?: ContextTaskName;
    intent?: string;
    onQuotaChanged?: () => void;
    onOpenExplain?: () => void;
    onApplyRewrite?: (sql: string) => void;
  } = $props();

  let status = $state<"idle" | "loading" | "ready" | "error">("idle");
  let error = $state<string | null>(null);
  let tooLarge = $state(false);
  let result = $state<AiContextTaskResponse | null>(null);
  let controller: AbortController | null = null;
  const streamRunner = new AiStreamRunner();

  const built = $derived(
    buildAiContext(
      (ai.pageContext?.context ?? { sql: ai.pageContext?.sql }) as Record<string, unknown>
    )
  );

  $effect(() => {
    return () => {
      controller?.abort();
      streamRunner.stop();
    };
  });

  function runStreamTask() {
    if (!ai.canSendRequest || streamRunner.active) return;
    result = null;
    error = null;
    tooLarge = false;
    status = "idle";
    void streamRunner.run(
      (signal) =>
        streamAiTask(
          client,
          connectionId,
          {
            task,
            intent,
            context: built.payload,
            safety: READ_ONLY_AI_SAFETY,
            use_thinking_model: ai.activeThinking,
          },
          signal
        ),
      {
        onComplete: onQuotaChanged,
        onRateLimit: (s) => ai.startCooldown(s),
      }
    );
  }

  async function runTask() {
    if (!ai.canSendRequest || status === "loading") return;
    streamRunner.reset();
    controller?.abort();
    const ac = new AbortController();
    controller = ac;
    status = "loading";
    error = null;
    tooLarge = false;
    try {
      const res = await runAiTask(
        client,
        connectionId,
        {
          task,
          intent,
          context: built.payload,
          safety: READ_ONLY_AI_SAFETY,
          use_thinking_model: ai.activeThinking,
        },
        ac.signal
      );
      if (ac.signal.aborted) return;
      result = res;
      status = "ready";
      onQuotaChanged?.();
    } catch (err) {
      if (ac.signal.aborted) return;
      const failure = classifyAiFailure(err);
      if (failure.kind === "context_too_large") {
        tooLarge = true;
      } else {
        error = failure.message;
        if (failure.kind === "rate_limited" && failure.retryAfter) {
          ai.startCooldown(failure.retryAfter);
        } else if (failure.kind === "quota_exhausted") {
          onQuotaChanged?.();
        }
      }
      status = "error";
    } finally {
      if (controller === ac) controller = null;
    }
  }
</script>

<div class="grid gap-3" data-slot="ai-context-task-view" aria-busy={status === "loading"}>
  {#if built.serializationFailed}
    <Alert.Root role="status">
      <Alert.Description>{m.ai_context_estimate_failed()}</Alert.Description>
    </Alert.Root>
  {:else if built.nearLimit}
    <Alert.Root role="status">
      <Alert.Description>
        {m.ai_context_near_limit_fmt({
          size: formatBytes(built.byteEstimate, locale) ?? m.query_unknown(),
        })}
      </Alert.Description>
    </Alert.Root>
  {/if}

  <div class="flex flex-wrap gap-2">
    <Button
      size="sm"
      variant="outline"
      class="w-fit"
      disabled={!ai.canSendRequest || status === "loading" || streamRunner.active}
      onclick={runTask}
    >
      {task === "error_fix"
        ? m.ai_suggest_fix()
        : task === "table_explain"
          ? m.ai_explain_table()
          : task === "schema_assist"
            ? m.ai_ask_schema()
            : m.ai_analyze_results()}
    </Button>
    {#if streamRunner.active}
      <Button size="sm" variant="outline" onclick={() => streamRunner.stop()}>
        {m.ai_stop()}
      </Button>
    {:else}
      <Button
        size="sm"
        variant="ghost"
        disabled={!ai.canSendRequest || status === "loading"}
        onclick={runStreamTask}
      >
        {m.ai_stream_task()}
      </Button>
    {/if}
  </div>

  {#if streamRunner.text}
    <div class="rounded-md border p-3" data-slot="ai-context-task-stream">
      <AiMarkdown text={streamRunner.text} onInsertSql={ai.pageContext?.onInsertSql} />
    </div>
  {/if}

  {#if streamRunner.failure?.kind === "context_too_large"}
    <Alert.Root role="status">
      <Alert.Description>{m.ai_context_too_large()}</Alert.Description>
    </Alert.Root>
  {:else if streamRunner.status === "torn"}
    <Alert.Root role="status">
      <Alert.Title>{m.ai_stream_torn()}</Alert.Title>
      <Button size="sm" variant="outline" onclick={runStreamTask}>{m.ai_retry()}</Button>
    </Alert.Root>
  {:else if streamRunner.failure}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{streamRunner.failure.message}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if tooLarge}
    <Alert.Root role="status">
      <Alert.Description>{m.ai_context_too_large()}</Alert.Description>
    </Alert.Root>
  {:else if status === "error" && error}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if result}
    <div class="grid gap-3 rounded-md border p-3 text-xs">
      <div class="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{m.ai_safety_no_execution()}</Badge>
        <Badge variant="secondary">{m.ai_confidence({ level: result.confidence.level })}</Badge>
        <span class="font-mono text-muted-foreground">
          {result.meta.model_used || m.query_unknown()}
        </span>
        <span class="font-mono text-muted-foreground">
          {formatDuration(result.meta.latency_ms, locale) ?? m.query_unknown()}
        </span>
      </div>

      {#if result.safety.destructive_possible}
        <Alert.Root>
          <Alert.Description>{m.ai_safety_destructive_warning()}</Alert.Description>
        </Alert.Root>
      {/if}

      {#if result.warnings && result.warnings.length > 0}
        <Alert.Root>
          <Alert.Title>{m.ai_optimize_warnings()}</Alert.Title>
          <Alert.Description>
            <ul class="list-disc pl-4">
              {#each result.warnings as w, i (i)}
                <li>{w}</li>
              {/each}
            </ul>
          </Alert.Description>
        </Alert.Root>
      {/if}

      <p class="text-sm font-medium">{result.summary}</p>
      <AiMarkdown text={result.analysis} onInsertSql={ai.pageContext?.onInsertSql} />

      {#if result.assumptions.length > 0}
        <div class="grid gap-1">
          <h4 class="font-semibold">{m.ai_assumptions()}</h4>
          <ul class="list-disc pl-4 text-muted-foreground">
            {#each result.assumptions as item, i (i)}
              <li>{item}</li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if result.suggested_actions.length > 0}
        <div class="grid gap-2">
          <h4 class="font-semibold">{m.ai_suggested_actions()}</h4>
          {#each result.suggested_actions as action, i (i)}
            <div class="grid gap-1 rounded border p-2">
              <p class="text-muted-foreground">{action.rationale}</p>
              {#if action.type === "validation_check" && onOpenExplain}
                <Button size="sm" variant="outline" class="w-fit" onclick={onOpenExplain}>
                  {m.ai_run_explain_action()}
                </Button>
              {:else if action.type === "sql_rewrite" && action.payload.rewrites[0]}
                {#each action.payload.rewrites as rw, rIdx (rIdx)}
                  <div class="grid gap-1 rounded bg-muted/50 p-2">
                    <p class="text-muted-foreground">{rw.reason}</p>
                    <pre class="overflow-x-auto rounded bg-muted p-2 font-mono"><code
                        >{rw.original}</code
                      ></pre>
                    <pre class="overflow-x-auto rounded border bg-background p-2 font-mono"><code
                        >{rw.improved}</code
                      ></pre>
                    {#if onApplyRewrite}
                      <Button
                        size="sm"
                        variant="outline"
                        class="w-fit"
                        onclick={() => onApplyRewrite(rw.improved)}
                      >
                        {m.ai_apply_rewrite_action()}
                      </Button>
                    {/if}
                  </div>
                {/each}
                {#if action.payload.indexes?.length}
                  <div class="grid gap-1">
                    <span class="font-medium">{m.ai_optimize_indexes()}</span>
                    {#each action.payload.indexes as idxSql, idxI (idxI)}
                      <pre class="overflow-x-auto rounded bg-muted p-2 font-mono"><code
                          >{idxSql}</code
                        ></pre>
                    {/each}
                  </div>
                {/if}
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>
