<script lang="ts">
  import { untrack } from "svelte";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { ACCOUNT, type Client } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { m } from "#paraglide/messages.js";
  import AiSchemaChangeView from "./AiSchemaChangeView.svelte";
  import AiSqlMigrationForm from "./AiSqlMigrationForm.svelte";
  import ChatTab from "./ChatTab.svelte";
  import ContextTaskView from "./ContextTaskView.svelte";
  import { aiKeys } from "./keys.ts";
  import OptimizeView from "./OptimizeView.svelte";
  import SqlAssistTab from "./SqlAssistTab.svelte";
  import type { AiState } from "./state.svelte.ts";

  // Shared AI assistant content rendered inside the shell's SlidePanelHost (Phase 7 D18–D22).
  // Hides Chat completely when `ai.chatEnabled` is false (Q96) and hides Changes below `ai.register`
  // (Q97). Quota refreshes once when opened and after each completed AI request — no polling timer.
  let {
    workspaceClient,
    accountClient,
    connectionId,
    ai,
    canRegister = false,
    locale = "en-US",
    zone = undefined,
    migrationHref,
    onOpenInQuery,
  }: {
    workspaceClient: Client;
    accountClient: Client;
    connectionId: string;
    ai: AiState;
    canRegister?: boolean;
    locale?: string;
    zone?: string | undefined;
    migrationHref?: (id: string) => string;
    onOpenInQuery?: (sql: string) => void;
  } = $props();

  let activeTab = $state<"ask" | "chat" | "changes">("ask");
  let migrationSqlDraft = $state("");

  $effect(() => {
    const reqTab = ai.requestedTab;
    const nonce = ai.openNonce;
    void nonce;
    untrack(() => {
      if (reqTab === "chat" && !ai.chatEnabled) activeTab = "ask";
      else if (reqTab === "changes" && !canRegister) activeTab = "ask";
      else activeTab = reqTab;
    });
  });

  $effect(() => {
    const ac = new AbortController();
    untrack(() => void ai.refreshQuota(accountClient, ac.signal));
    return () => ac.abort();
  });

  const queryClient = useQueryClient();
  const refreshQuota = () => {
    void queryClient.invalidateQueries({ queryKey: aiKeys.quota(ACCOUNT) });
    void ai.refreshQuota(accountClient);
  };
</script>

<div class="grid gap-4" data-slot="ai-panel">
  <div
    class="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-2.5 text-xs"
  >
    <div class="flex flex-wrap items-center gap-2">
      <Badge variant="outline">{m.ai_context_read_only()}</Badge>
      {#if ai.pageContext}
        <Badge variant="secondary">{m.ai_context_label()}: {ai.pageContext.surface}</Badge>
      {/if}
    </div>
    {#if ai.quota}
      <div class="flex flex-wrap items-center gap-2 text-muted-foreground">
        <span>
          {#if ai.quota.unlimited}
            {m.ai_quota_unlimited()}
          {:else}
            {m.ai_quota_remaining({
              remaining: ai.quota.remaining,
              limit: ai.quota.daily_limit,
            })}
          {/if}
        </span>
        <time datetime={ai.quota.resets_at}>
          {m.ai_quota_resets({
            time: formatRelative(ai.quota.resets_at, Date.now(), locale) ?? ai.quota.resets_at,
          })}
        </time>
      </div>
    {/if}
  </div>

  <div class="flex items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <Switch
        id="ai-thinking-toggle"
        bind:checked={ai.useThinkingModel}
        disabled={!ai.canUseThinking}
      />
      <Label for="ai-thinking-toggle" class="text-xs">{m.ai_thinking_model()}</Label>
    </div>
    {#if ai.retryAfterSeconds > 0}
      <span class="text-xs text-destructive">
        {m.query_rate_limited({ seconds: ai.retryAfterSeconds })}
      </span>
    {:else if ai.quota && !ai.canUseThinking}
      <span class="text-[11px] text-muted-foreground">{m.ai_thinking_disabled_hint()}</span>
    {/if}
  </div>

  <div class="flex gap-1.5 border-b pb-2" role="tablist" aria-label={m.ai_panel_title()}>
    <Button
      role="tab"
      size="sm"
      variant={activeTab === "ask" ? "default" : "ghost"}
      aria-selected={activeTab === "ask"}
      onclick={() => (activeTab = "ask")}
    >
      {m.ai_tab_ask()}
    </Button>
    {#if ai.chatEnabled}
      <Button
        role="tab"
        size="sm"
        variant={activeTab === "chat" ? "default" : "ghost"}
        aria-selected={activeTab === "chat"}
        onclick={() => (activeTab = "chat")}
      >
        {m.ai_tab_chat()}
      </Button>
    {/if}
    {#if canRegister}
      <Button
        role="tab"
        size="sm"
        variant={activeTab === "changes" ? "default" : "ghost"}
        aria-selected={activeTab === "changes"}
        onclick={() => (activeTab = "changes")}
      >
        {m.ai_tab_changes()}
      </Button>
    {/if}
  </div>

  {#if activeTab === "ask"}
    <div class="grid gap-5">
      <SqlAssistTab
        client={workspaceClient}
        {connectionId}
        {ai}
        autoExplain={ai.requestedTask === "explain"}
        onQuotaChanged={refreshQuota}
        {onOpenInQuery}
      />
      {#if ai.pageContext?.sql}
        <OptimizeView
          client={workspaceClient}
          {connectionId}
          {ai}
          sql={ai.pageContext.sql}
          {canRegister}
          onQuotaChanged={refreshQuota}
          {onOpenInQuery}
          onSaveMigration={(indexSql) => {
            migrationSqlDraft = indexSql;
            activeTab = "changes";
          }}
        />
      {/if}
      <ContextTaskView
        client={workspaceClient}
        {connectionId}
        {ai}
        task={ai.requestedTask === "error_fix" ||
        ai.requestedTask === "table_explain" ||
        ai.requestedTask === "schema_assist" ||
        ai.requestedTask === "result_analyze"
          ? ai.requestedTask
          : "result_analyze"}
        onQuotaChanged={refreshQuota}
        onOpenExplain={ai.pageContext?.onOpenExplain}
        onApplyRewrite={ai.pageContext?.onReplaceSql}
      />
    </div>
  {:else if activeTab === "chat" && ai.chatEnabled}
    <ChatTab
      client={workspaceClient}
      {connectionId}
      {ai}
      {locale}
      {zone}
      onQuotaChanged={refreshQuota}
    />
  {:else if activeTab === "changes" && canRegister}
    <div class="grid gap-6">
      <AiSchemaChangeView
        client={workspaceClient}
        {connectionId}
        baseSchemaEpoch={ai.pageContext?.baseSchemaEpoch ?? null}
        {migrationHref}
      />
      <AiSqlMigrationForm
        client={workspaceClient}
        {connectionId}
        bind:sql={migrationSqlDraft}
        {migrationHref}
      />
    </div>
  {/if}
</div>
