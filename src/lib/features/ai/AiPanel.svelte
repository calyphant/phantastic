<script lang="ts">
  import { untrack } from "svelte";
  import { useQueryClient } from "@tanstack/svelte-query";
  import { ACCOUNT, type Client, type Scope } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { m } from "#paraglide/messages.js";
  import AiSchemaChangeView from "./AiSchemaChangeView.svelte";
  import AiSqlMigrationForm from "./AiSqlMigrationForm.svelte";
  import ChatTab from "./ChatTab.svelte";
  import ContextTaskView from "./ContextTaskView.svelte";
  import { aiKeys } from "./keys.ts";
  import OptimizeView from "./OptimizeView.svelte";
  import SqlAssistTab from "./SqlAssistTab.svelte";
  import type { AiPageSurface, AiState } from "./state.svelte.ts";

  // Shared AI assistant content rendered inside the shell's SlidePanelHost (Phase 7 D18–D22).
  // Hides Chat completely when `ai.chatEnabled` is false (Q96) and hides Changes below `ai.register`
  // (Q97). Quota refreshes once when opened and after each completed AI request — no polling timer.
  let {
    workspaceClient,
    accountClient,
    quotaScope = ACCOUNT,
    workspaceScope,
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
    quotaScope?: Scope;
    workspaceScope?: Scope;
    connectionId: string;
    ai: AiState;
    canRegister?: boolean;
    locale?: string;
    zone?: string | undefined;
    migrationHref?: (id: string) => string;
    onOpenInQuery?: (sql: string) => void;
  } = $props();

  const quotaClient = $derived(quotaScope.kind === "workspace" ? workspaceClient : accountClient);
  let activeTab = $state<"ask" | "chat" | "changes">("ask");
  let migrationSqlDraft = $state("");

  const shownTab = $derived.by<"ask" | "chat" | "changes">(() => {
    if (activeTab === "chat" && !ai.chatEnabled) return "ask";
    if (activeTab === "changes" && !canRegister) return "ask";
    return activeTab;
  });

  function surfaceLabel(surface: AiPageSurface): string {
    switch (surface) {
      case "query":
        return m.query_title();
      case "results":
        return m.query_results_tab();
      case "error":
        return m.query_batch_status_error();
      case "table":
        return m.ai_surface_table();
      case "schema":
        return m.ai_surface_schema();
      case "overview":
        return m.ai_surface_overview();
      case "migrations":
        return m.ai_surface_migrations();
      default:
        return surface;
    }
  }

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
    const client = quotaClient;
    const ac = new AbortController();
    untrack(() => void ai.refreshQuota(client, ac.signal));
    return () => ac.abort();
  });

  const queryClient = useQueryClient();
  const refreshQuota = () => {
    void queryClient.invalidateQueries({ queryKey: aiKeys.quota(quotaScope) });
    void ai.refreshQuota(quotaClient);
  };
</script>

<div class="grid gap-4" data-slot="ai-panel">
  <div
    class="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-2.5 text-xs"
  >
    <div class="flex flex-wrap items-center gap-2">
      <Badge variant="outline">{m.ai_context_read_only()}</Badge>
      {#if ai.pageContext}
        <Badge variant="secondary">
          {m.ai_context_label()}: {surfaceLabel(ai.pageContext.surface)}
        </Badge>
      {/if}
    </div>
    {#if ai.quotaLoading && !ai.quota}
      <span class="text-muted-foreground" role="status">{m.ai_quota_loading()}</span>
    {:else if ai.quotaError}
      <div class="flex items-center gap-2 text-destructive" role="alert">
        <span>{ai.quotaError}</span>
        <Button size="sm" variant="ghost" class="h-6 px-2 text-xs" onclick={refreshQuota}>
          {m.ai_retry()}
        </Button>
      </div>
    {:else if ai.quota}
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
            time: formatRelative(ai.quota.resets_at, Date.now(), locale) ?? m.query_unknown(),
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
      <span class="text-xs text-muted-foreground">{m.ai_thinking_disabled_hint()}</span>
    {/if}
  </div>

  <Tabs.Root
    value={shownTab}
    onValueChange={(next) => {
      if (next === "ask" || next === "chat" || next === "changes") activeTab = next;
    }}
  >
    <Tabs.List aria-label={m.ai_panel_title()}>
      <Tabs.Trigger value="ask">{m.ai_tab_ask()}</Tabs.Trigger>
      {#if ai.chatEnabled}
        <Tabs.Trigger value="chat">{m.ai_tab_chat()}</Tabs.Trigger>
      {/if}
      {#if canRegister}
        <Tabs.Trigger value="changes">{m.ai_tab_changes()}</Tabs.Trigger>
      {/if}
    </Tabs.List>

    <Tabs.Content value="ask" class="mt-3 grid gap-5">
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
        {locale}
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
    </Tabs.Content>

    {#if ai.chatEnabled}
      <Tabs.Content value="chat" class="mt-3">
        <ChatTab
          client={workspaceClient}
          {connectionId}
          {ai}
          {locale}
          {zone}
          onQuotaChanged={refreshQuota}
        />
      </Tabs.Content>
    {/if}

    {#if canRegister}
      <Tabs.Content value="changes" class="mt-3 grid gap-6">
        <AiSchemaChangeView
          client={workspaceClient}
          {connectionId}
          baseSchemaEpoch={ai.pageContext?.baseSchemaEpoch ?? null}
          {migrationHref}
        />
        <AiSqlMigrationForm
          client={workspaceClient}
          scope={workspaceScope}
          {connectionId}
          bind:sql={migrationSqlDraft}
          {migrationHref}
        />
      </Tabs.Content>
    {/if}
  </Tabs.Root>
</div>
