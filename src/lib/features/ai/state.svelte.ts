import { getContext, setContext } from "svelte";
import {
  classifyAiFailure,
  getAiQuota,
  getAiStatus,
  type AiContextPayload,
  type AiQuotaResponse,
  type AiStatusResponse,
  type Client,
} from "#lib/api/index.ts";

// Session-level AI state shared across header trigger, SlidePanelHost panel, and page contextual
// actions (Phase 7 D18, D19, Q96, Q98). Never polls on a timer: quota refreshes only when the panel
// opens and after an AI request finishes.

export type AiPageSurface =
  "query" | "table" | "schema" | "results" | "error" | "overview" | "migrations";
export type AiRequestedTask =
  | "nl_sql"
  | "explain"
  | "optimize"
  | "query_explain"
  | "query_optimize"
  | "table_explain"
  | "schema_assist"
  | "result_analyze"
  | "error_fix";

export interface AiPageContext {
  connectionId: string;
  surface: AiPageSurface;
  sql?: string;
  /** Read strictly from GET /connections or GET /connections/{id}, never mutation responses (Q98). */
  schemaCacheReady?: boolean;
  baseSchemaEpoch?: number | null;
  context?: AiContextPayload;
  onInsertSql?: (sql: string) => void;
  onReplaceSql?: (sql: string) => void;
  onOpenInQuery?: (sql: string) => void;
  onOpenExplain?: () => void;
}

export class AiState {
  available = $state(false);
  chatEnabled = $state(false);
  defaultModel = $state<string | null>(null);
  thinkingModel = $state<string | null>(null);
  statusLoaded = $state(false);

  quota = $state<AiQuotaResponse | null>(null);
  quotaLoading = $state(false);
  quotaError = $state<string | null>(null);
  useThinkingModel = $state(false);
  retryAfterSeconds = $state(0);

  pageContext = $state.raw<AiPageContext | null>(null);
  requestedTab = $state<"ask" | "chat" | "changes">("ask");
  requestedTask = $state<AiRequestedTask | null>(null);
  openNonce = $state(0);

  #cooldownTimer: ReturnType<typeof setInterval> | null = null;

  get canUseThinking(): boolean {
    if (!this.quota) return false;
    return this.quota.unlimited || this.quota.remaining >= 3;
  }

  get canSendRequest(): boolean {
    if (!this.available || this.retryAfterSeconds > 0) return false;
    if (!this.quota) return true;
    const cost = this.useThinkingModel && this.canUseThinking ? 3 : 1;
    return this.quota.unlimited || this.quota.remaining >= cost;
  }

  get activeThinking(): boolean {
    return this.useThinkingModel && this.canUseThinking;
  }

  get schemaCacheReady(): boolean {
    return this.pageContext?.schemaCacheReady ?? false;
  }

  applyStatus(status: AiStatusResponse | null): void {
    if (status) {
      this.available = status.available;
      this.chatEnabled = status.available && status.chat_enabled;
      this.defaultModel = status.default_model;
      this.thinkingModel = status.thinking_model;
    } else {
      // Fail closed when status cannot be read (D18).
      this.available = false;
      this.chatEnabled = false;
    }
    this.statusLoaded = true;
  }

  async loadStatus(publicClient: Client, signal?: AbortSignal): Promise<void> {
    try {
      const status = await getAiStatus(publicClient, signal);
      if (signal?.aborted) return;
      this.applyStatus(status);
    } catch {
      if (signal?.aborted) return;
      this.applyStatus(null);
    }
  }

  async refreshQuota(quotaClient: Client, signal?: AbortSignal): Promise<void> {
    if (!this.available || this.quotaLoading) return;
    this.quotaLoading = true;
    this.quotaError = null;
    try {
      const q = await getAiQuota(quotaClient, signal);
      if (signal?.aborted) return;
      this.quota = q;
      if (!q.unlimited && q.remaining < 3) this.useThinkingModel = false;
    } catch (err) {
      if (signal?.aborted) return;
      const failure = classifyAiFailure(err);
      this.quotaError = failure.message;
      if (failure.kind === "rate_limited" && failure.retryAfter) {
        this.startCooldown(failure.retryAfter);
      }
    } finally {
      this.quotaLoading = false;
    }
  }

  startCooldown(seconds: number): void {
    this.clearCooldown();
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const initial = Math.max(1, Math.ceil(seconds));
    this.retryAfterSeconds = initial;
    this.#cooldownTimer = setInterval(() => {
      if (this.retryAfterSeconds <= 1) {
        this.retryAfterSeconds = 0;
        this.clearCooldown();
      } else {
        this.retryAfterSeconds -= 1;
      }
    }, 1000);
  }

  clearCooldown(): void {
    if (this.#cooldownTimer !== null) {
      clearInterval(this.#cooldownTimer);
      this.#cooldownTimer = null;
    }
  }

  requestOpen(options: { tab?: "ask" | "chat" | "changes"; task?: AiRequestedTask } = {}): void {
    this.requestedTab =
      options.tab === "chat" && !this.chatEnabled ? "ask" : (options.tab ?? "ask");
    this.requestedTask = options.task ?? null;
    this.openNonce += 1;
  }

  setContext(ctx: AiPageContext | null): void {
    this.pageContext = ctx;
  }

  dispose(): void {
    this.clearCooldown();
  }
}

const AI_STATE_KEY = Symbol("ai-state");

export function setAiState(instance: AiState = new AiState()): AiState {
  return setContext(AI_STATE_KEY, instance);
}

export function useAiState(): AiState | undefined {
  return getContext<AiState | undefined>(AI_STATE_KEY);
}
