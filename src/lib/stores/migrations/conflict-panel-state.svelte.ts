import type {
  ApiFailure,
  ApiResult,
  MigrationAffectedObject,
  MigrationConflictDiffResponse,
  MigrationConflictStrategy,
  MigrationExplainConflictsRequest,
  MigrationExplainConflictsResponse,
  MigrationResponse,
  MigrationSplitDetail,
  MigrationSplitRequest,
  MigrationSplitResponse,
  MigrationSuggestRenameResolutionResponse,
  ResolveMigrationRequest,
  ResolveMigrationResponse,
} from "#lib/api/types.ts";
import type { MigrationsApi } from "#lib/api/engine/migrations.ts";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Conflict panel state module (surface map § 4.2.2).
 *
 * Only strategies present in `resolution_options` are available. Tabs:
 * diff (with schema selector per § 4.7.5), explain (AI), rename suggestions
 * (§ 4.7.4 handoff), split (§ 4.7.3 statement partitioner), resolve.
 *
 * The panel never generates SQL client-side — the backend owns all rewrites.
 * Split groups use zero-based `statement_indexes` from the API doc.
 */

export type ConflictPanelTab = "diff" | "explain" | "rename" | "split" | "resolve";

export type ConflictLoadStatus<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; message: string };

export type ExplainLoadStatus =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: MigrationExplainConflictsResponse }
  | { status: "error"; message: string; kind: ExplainFailureKind };

export type ConflictSubmitPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; result: ResolveMigrationResponse }
  | { kind: "error"; message: string };

export type SplitSubmitPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; result: MigrationSplitResponse }
  | { kind: "error"; message: string };

export type RenameApplyPhase =
  | { kind: "idle" }
  | { kind: "submitting"; suggestionIndex: number }
  | { kind: "success"; result: MigrationResponse }
  | { kind: "error"; message: string; suggestionIndex: number };

/**
 * Doc-mandated messaging for the explain-conflicts AI route: 429 is quota
 * exhaustion, 503 is AI-feature/quota-service unavailable. Every other
 * failure falls through to the raw domain message.
 */
export type ExplainFailureKind = "quota_exhausted" | "ai_unavailable" | "generic";

export interface SplitGroup {
  label: string;
  statementIndexes: ReadonlySet<number>;
}

export interface ConflictPanelSnapshot {
  migrationId: string | null;
  tab: ConflictPanelTab;
  /** Strategies the backend says are available — tabs filter from this. */
  availableStrategies: readonly MigrationConflictStrategy[];
  diff: ConflictLoadStatus<MigrationConflictDiffResponse>;
  /** § 4.7.5: selected schema for conflictDiff — null = all schemas. */
  diffSchemaName: string | null;
  /** Distinct schemas from affected_objects when >1. */
  diffSchemaOptions: readonly string[];
  explain: ExplainLoadStatus;
  /** Doc: `use_thinking_model` toggles the extended-thinking AI path. */
  explainUseThinkingModel: boolean;
  renameSuggestions: ConflictLoadStatus<MigrationSuggestRenameResolutionResponse>;
  renameApply: RenameApplyPhase;
  /** § 4.7.3: split partitioner state. */
  splitGroups: readonly SplitGroup[];
  splitStatementCount: number;
  splitComment: string;
  splitSubmit: SplitSubmitPhase;
  /** Selected strategy for the resolve tab. */
  resolveStrategy: MigrationConflictStrategy | null;
  resolveComment: string;
  /**
   * Doc: `target_migration_id` is required for `rebase` and `squash`. The
   * modal captures a raw UUID string here — trimmed and sent verbatim; empty
   * blocks submit when the strategy needs it.
   */
  resolveTargetMigrationId: string;
  resolveSubmit: ConflictSubmitPhase;
}

export interface ConflictPanelFetchers {
  conflictDiff: (
    connectionId: string,
    migrationId: string,
    schemaName: string | null,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationConflictDiffResponse>>;
  explainConflicts: (
    connectionId: string,
    migrationId: string,
    body: MigrationExplainConflictsRequest,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationExplainConflictsResponse>>;
  suggestRenameResolution: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationSuggestRenameResolutionResponse>>;
  resolve: (
    connectionId: string,
    migrationId: string,
    body: ResolveMigrationRequest,
    signal: AbortSignal
  ) => Promise<ApiResult<ResolveMigrationResponse>>;
  split: (
    connectionId: string,
    migrationId: string,
    body: MigrationSplitRequest,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationSplitResponse>>;
}

export interface ConflictPanelOptions {
  connectionId: string;
  fetchers: ConflictPanelFetchers;
  /** The migration's `resolution_options` from the list/detail response. */
  resolutionOptions?: readonly MigrationConflictStrategy[];
  /** Statement count from the migration's `up_sql` (`;`-delimited). */
  statementCount?: number;
  /** Affected objects from the migration — drives § 4.7.5 schema selector. */
  affectedObjects?: readonly MigrationAffectedObject[];
  guard?: MigrationIdempotentSubmitGuard;
  onResolveSuccess?: (result: ResolveMigrationResponse) => void;
  onSplitSuccess?: (result: MigrationSplitResponse) => void;
  onRenameApplySuccess?: (result: MigrationResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ConflictPanelState {
  readonly snapshot: ConflictPanelSnapshot;
  selectMigration(migrationId: string | null): void;
  setTab(tab: ConflictPanelTab): void;
  /** § 4.7.5: change schema filter for conflict diff. */
  setDiffSchema(schemaName: string | null): void;
  requestExplain(): void;
  requestRenameSuggestions(): void;
  /** § 4.7.4: apply a rename suggestion via resolve with convert_to_rename. */
  applyRenameSuggestion(index: number): Promise<void>;
  /** § 4.7.3: split group manipulation. */
  addSplitGroup(): void;
  removeSplitGroup(groupIndex: number): void;
  setSplitGroupLabel(groupIndex: number, label: string): void;
  toggleSplitStatement(groupIndex: number, statementIndex: number): void;
  setSplitComment(comment: string): void;
  submitSplit(): Promise<void>;
  /** Resolve tab: pick strategy and submit. */
  setResolveStrategy(strategy: MigrationConflictStrategy): void;
  setResolveComment(comment: string): void;
  setResolveTargetMigrationId(id: string): void;
  setExplainUseThinkingModel(enabled: boolean): void;
  submitResolve(): Promise<void>;
  readonly canSubmitSplit: boolean;
  readonly splitValidation: SplitValidation;
  dispose(): void;
}

export interface SplitValidation {
  valid: boolean;
  unassignedStatements: readonly number[];
  emptyGroups: readonly number[];
  tooFewGroups: boolean;
  tooManyGroups: boolean;
}

const IDLE_LOAD: ConflictLoadStatus<never> = { status: "idle" };
const IDLE_EXPLAIN: ExplainLoadStatus = { status: "idle" };

const MIN_SPLIT_GROUPS = 2;
const MAX_SPLIT_GROUPS = 100;
const MAX_STATEMENTS_PER_GROUP = 500;

/**
 * Extract distinct schema names from affected objects (§ 4.7.5).
 * Returns an empty array when 0–1 schemas → the selector is hidden.
 */
export function extractSchemaOptions(
  objects: readonly MigrationAffectedObject[]
): readonly string[] {
  // Local dedupe in a pure function — never consumed reactively, so SvelteSet
  // would add tracking overhead for no gain.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const schemas = new Set<string>();
  for (const obj of objects) {
    if (obj.schema && obj.schema.length > 0) schemas.add(obj.schema);
  }
  return schemas.size > 1 ? [...schemas].sort() : [];
}

/**
 * § 4.7.3: validate split groups against the API constraints.
 * - 2–100 groups
 * - Each statement in exactly one group
 * - 1–500 statements per group
 * - All statements assigned
 */
export function validateSplitGroups(
  groups: readonly SplitGroup[],
  statementCount: number
): SplitValidation {
  const tooFewGroups = groups.length < MIN_SPLIT_GROUPS;
  const tooManyGroups = groups.length > MAX_SPLIT_GROUPS;

  // Pure-function accumulator — not observed reactively.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const assigned = new Set<number>();
  const emptyGroups: number[] = [];
  for (let i = 0; i < groups.length; i++) {
    if (groups[i].statementIndexes.size === 0) {
      emptyGroups.push(i);
    }
    for (const idx of groups[i].statementIndexes) assigned.add(idx);
  }

  const unassignedStatements: number[] = [];
  for (let i = 0; i < statementCount; i++) {
    if (!assigned.has(i)) unassignedStatements.push(i);
  }

  return {
    valid:
      !tooFewGroups &&
      !tooManyGroups &&
      emptyGroups.length === 0 &&
      unassignedStatements.length === 0,
    unassignedStatements,
    emptyGroups,
    tooFewGroups,
    tooManyGroups,
  };
}

function toReadonlySet<T>(items: readonly T[]): ReadonlySet<T> {
  const set: ReadonlySet<T> = new Set(items);
  return set;
}

function initialSplitGroups(): SplitGroup[] {
  return [
    { label: "Group 1", statementIndexes: toReadonlySet([]) },
    { label: "Group 2", statementIndexes: toReadonlySet([]) },
  ];
}

function emptySnapshot(): ConflictPanelSnapshot {
  return {
    migrationId: null,
    tab: "diff",
    availableStrategies: [],
    diff: IDLE_LOAD,
    diffSchemaName: null,
    diffSchemaOptions: [],
    explain: IDLE_EXPLAIN,
    renameSuggestions: IDLE_LOAD,
    renameApply: { kind: "idle" },
    splitGroups: initialSplitGroups(),
    splitStatementCount: 0,
    splitComment: "",
    splitSubmit: { kind: "idle" },
    resolveStrategy: null,
    resolveComment: "",
    resolveTargetMigrationId: "",
    resolveSubmit: { kind: "idle" },
    explainUseThinkingModel: false,
  };
}

/**
 * Adapt a `MigrationsApi` instance to the injected-fetcher shape the state
 * module consumes. Matches the pattern used by `createDetailFetchersFromApi`
 * and `createTimelineFetchersFromApi` so callers can wire the panel with one
 * line. `explainConflicts` propagates `use_thinking_model` from the body arg.
 */
export function createConflictPanelFetchersFromApi(api: MigrationsApi): ConflictPanelFetchers {
  return {
    conflictDiff: (connectionId, migrationId, schemaName) =>
      api.conflictDiff(connectionId, migrationId, schemaName ? { schema_name: schemaName } : {}),
    explainConflicts: (connectionId, migrationId, body) =>
      api.explainConflicts(connectionId, migrationId, body),
    suggestRenameResolution: (connectionId, migrationId) =>
      api.suggestRenameResolution(connectionId, migrationId),
    resolve: (connectionId, migrationId, body) => api.resolve(connectionId, migrationId, body),
    split: (connectionId, migrationId, body) => api.split(connectionId, migrationId, body),
  };
}

export function createConflictPanelState(options: ConflictPanelOptions): ConflictPanelState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const strategies: readonly MigrationConflictStrategy[] = options.resolutionOptions ?? [];
  const schemaOptions = extractSchemaOptions(options.affectedObjects ?? []);
  const statementCount = options.statementCount ?? 0;

  let snapshot = $state<ConflictPanelSnapshot>({
    ...emptySnapshot(),
    availableStrategies: strategies,
    diffSchemaOptions: schemaOptions,
    splitStatementCount: statementCount,
  });

  let disposed = false;
  let idGeneration = 0;

  type SlotKey = "diff" | "explain" | "renameSuggestions";
  const slotGeneration: Record<SlotKey, number> = {
    diff: 0,
    explain: 0,
    renameSuggestions: 0,
  };
  const slotController: Record<SlotKey, AbortController | null> = {
    diff: null,
    explain: null,
    renameSuggestions: null,
  };

  let resolveController: AbortController | null = null;
  let splitController: AbortController | null = null;
  let renameController: AbortController | null = null;
  let resolveInFlight = false;
  let splitInFlight = false;
  let renameInFlight = false;

  function abortSlot(key: SlotKey): void {
    slotController[key]?.abort();
    slotController[key] = null;
  }

  function abortAll(): void {
    for (const key of Object.keys(slotController) as SlotKey[]) abortSlot(key);
    resolveController?.abort();
    resolveController = null;
    splitController?.abort();
    splitController = null;
    renameController?.abort();
    renameController = null;
  }

  async function runSlotLoad<T>(
    key: SlotKey,
    migrationId: string,
    idAtStart: number,
    run: (signal: AbortSignal) => Promise<ApiResult<T>>,
    snapshotKey: "diff" | "explain" | "renameSuggestions",
    buildError?: (failure: ApiFailure) => Record<string, unknown>
  ): Promise<void> {
    slotGeneration[key]++;
    const slotGenAtStart = slotGeneration[key];
    abortSlot(key);
    const controller = new AbortController();
    slotController[key] = controller;
    snapshot = { ...snapshot, [snapshotKey]: { status: "loading" } };

    try {
      const result = await run(controller.signal);
      if (disposed || idAtStart !== idGeneration || slotGenAtStart !== slotGeneration[key]) return;
      if (snapshot.migrationId !== migrationId) return;
      if (result.ok) {
        snapshot = { ...snapshot, [snapshotKey]: { status: "loaded", data: result.data } };
      } else {
        const message = extractErrorMessage(result);
        const extra = buildError ? buildError(result) : {};
        snapshot = { ...snapshot, [snapshotKey]: { status: "error", message, ...extra } };
      }
    } catch (err) {
      if (controller.signal.aborted || disposed) return;
      if (idAtStart !== idGeneration || slotGenAtStart !== slotGeneration[key]) return;
      const extra = key === "explain" ? { kind: "generic" as ExplainFailureKind } : {};
      snapshot = {
        ...snapshot,
        [snapshotKey]: { status: "error", message: extractThrowMessage(err), ...extra },
      };
      options.onError?.(err);
    } finally {
      if (slotController[key] === controller) slotController[key] = null;
    }
  }

  function classifyExplainFailure(failure: ApiFailure): { kind: ExplainFailureKind } {
    const status = failure.meta.status;
    if (status === 429) return { kind: "quota_exhausted" };
    if (status === 503) return { kind: "ai_unavailable" };
    return { kind: "generic" };
  }

  function loadDiff(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSlotLoad(
      "diff",
      migrationId,
      idAtStart,
      (signal) =>
        options.fetchers.conflictDiff(
          options.connectionId,
          migrationId,
          snapshot.diffSchemaName,
          signal
        ),
      "diff"
    );
  }

  function loadExplain(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    const body: MigrationExplainConflictsRequest = snapshot.explainUseThinkingModel
      ? { use_thinking_model: true }
      : {};
    void runSlotLoad(
      "explain",
      migrationId,
      idAtStart,
      (signal) =>
        options.fetchers.explainConflicts(options.connectionId, migrationId, body, signal),
      "explain",
      classifyExplainFailure
    );
  }

  function loadRenameSuggestions(): void {
    const migrationId = snapshot.migrationId;
    if (!migrationId) return;
    const idAtStart = idGeneration;
    void runSlotLoad(
      "renameSuggestions",
      migrationId,
      idAtStart,
      (signal) =>
        options.fetchers.suggestRenameResolution(options.connectionId, migrationId, signal),
      "renameSuggestions"
    );
  }

  function selectMigration(migrationId: string | null): void {
    if (disposed) return;
    idGeneration++;
    abortAll();
    guard.clear();
    resolveInFlight = false;
    splitInFlight = false;
    renameInFlight = false;
    snapshot = {
      ...emptySnapshot(),
      migrationId,
      availableStrategies: strategies,
      diffSchemaOptions: schemaOptions,
      splitStatementCount: statementCount,
    };
    if (migrationId) loadDiff();
  }

  function setTab(tab: ConflictPanelTab): void {
    if (disposed || snapshot.tab === tab) return;
    snapshot = { ...snapshot, tab };
    if (!snapshot.migrationId) return;
    if (tab === "diff" && snapshot.diff.status === "idle") loadDiff();
    if (tab === "rename" && snapshot.renameSuggestions.status === "idle") loadRenameSuggestions();
  }

  function setDiffSchema(schemaName: string | null): void {
    if (disposed || snapshot.diffSchemaName === schemaName) return;
    snapshot = { ...snapshot, diffSchemaName: schemaName };
    if (snapshot.migrationId) loadDiff();
  }

  async function applyRenameSuggestion(index: number): Promise<void> {
    const migrationId = snapshot.migrationId;
    if (disposed || renameInFlight || !migrationId) return;

    renameInFlight = true;
    renameController?.abort();
    const controller = new AbortController();
    renameController = controller;
    const idAtStart = idGeneration;
    snapshot = { ...snapshot, renameApply: { kind: "submitting", suggestionIndex: index } };

    try {
      const result = await options.fetchers.resolve(
        options.connectionId,
        migrationId,
        { strategy: "convert_to_rename", rename_suggestion_index: index },
        controller.signal
      );
      if (disposed || controller.signal.aborted || idAtStart !== idGeneration) return;
      if (result.ok) {
        const migration = isSplitResponse(result.data) ? result.data.migrations[0] : result.data;
        guard.clear();
        snapshot = { ...snapshot, renameApply: { kind: "success", result: migration } };
        options.onRenameApplySuccess?.(migration);
      } else {
        snapshot = {
          ...snapshot,
          renameApply: {
            kind: "error",
            message: extractErrorMessage(result),
            suggestionIndex: index,
          },
        };
      }
    } catch (err) {
      if (controller.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        renameApply: {
          kind: "error",
          message: extractThrowMessage(err),
          suggestionIndex: index,
        },
      };
      options.onError?.(err);
    } finally {
      renameInFlight = false;
    }
  }

  function addSplitGroup(): void {
    if (disposed) return;
    const groups = [...snapshot.splitGroups];
    if (groups.length >= MAX_SPLIT_GROUPS) return;
    groups.push({
      label: `Group ${groups.length + 1}`,
      statementIndexes: toReadonlySet([]),
    });
    snapshot = { ...snapshot, splitGroups: groups };
  }

  function removeSplitGroup(groupIndex: number): void {
    if (disposed) return;
    const groups = [...snapshot.splitGroups];
    if (groups.length <= MIN_SPLIT_GROUPS) return;
    if (groupIndex < 0 || groupIndex >= groups.length) return;
    groups.splice(groupIndex, 1);
    snapshot = { ...snapshot, splitGroups: groups };
  }

  function setSplitGroupLabel(groupIndex: number, label: string): void {
    if (disposed) return;
    const groups = [...snapshot.splitGroups];
    if (groupIndex < 0 || groupIndex >= groups.length) return;
    groups[groupIndex] = { ...groups[groupIndex], label };
    snapshot = { ...snapshot, splitGroups: groups };
  }

  /**
   * Toggle a statement in a group. § 4.7.3 enforces "each statement in
   * exactly one group": selecting in group N unchecks it from every other.
   */
  function toggleSplitStatement(groupIndex: number, statementIndex: number): void {
    if (disposed) return;
    if (statementIndex < 0 || statementIndex >= snapshot.splitStatementCount) return;
    const groups = [...snapshot.splitGroups];
    if (groupIndex < 0 || groupIndex >= groups.length) return;

    const target = groups[groupIndex];
    // Transient mutable copy — the frozen ReadonlySet on the snapshot is what
    // gets observed reactively via `toReadonlySet` below.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const targetSet = new Set(target.statementIndexes);

    if (targetSet.has(statementIndex)) {
      targetSet.delete(statementIndex);
      groups[groupIndex] = { ...target, statementIndexes: toReadonlySet([...targetSet]) };
    } else {
      if (targetSet.size >= MAX_STATEMENTS_PER_GROUP) return;
      targetSet.add(statementIndex);
      groups[groupIndex] = { ...target, statementIndexes: toReadonlySet([...targetSet]) };
      for (let i = 0; i < groups.length; i++) {
        if (i === groupIndex) continue;
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const otherSet = new Set(groups[i].statementIndexes);
        if (otherSet.has(statementIndex)) {
          otherSet.delete(statementIndex);
          groups[i] = { ...groups[i], statementIndexes: toReadonlySet([...otherSet]) };
        }
      }
    }
    snapshot = { ...snapshot, splitGroups: groups };
  }

  function setSplitComment(comment: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, splitComment: comment };
  }

  function computeSplitValidation(): SplitValidation {
    return validateSplitGroups(snapshot.splitGroups, snapshot.splitStatementCount);
  }

  async function submitSplit(): Promise<void> {
    const migrationId = snapshot.migrationId;
    if (disposed || splitInFlight || !migrationId) return;
    const validation = computeSplitValidation();
    if (!validation.valid) return;

    splitInFlight = true;
    splitController?.abort();
    const controller = new AbortController();
    splitController = controller;
    const idAtStart = idGeneration;
    const key = guard.keyForAttempt();
    snapshot = { ...snapshot, splitSubmit: { kind: "submitting" } };

    const body: MigrationSplitRequest = {
      groups: snapshot.splitGroups.map((g) => ({
        label: g.label,
        statement_indexes: [...g.statementIndexes].sort((a, b) => a - b),
      })),
      idempotency_key: key,
    };
    if (snapshot.splitComment.trim()) body.comment = snapshot.splitComment.trim();

    try {
      const result = await options.fetchers.split(
        options.connectionId,
        migrationId,
        body,
        controller.signal
      );
      if (disposed || controller.signal.aborted || idAtStart !== idGeneration) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, splitSubmit: { kind: "success", result: result.data } };
        options.onSplitSuccess?.(result.data);
      } else {
        snapshot = {
          ...snapshot,
          splitSubmit: { kind: "error", message: extractErrorMessage(result) },
        };
      }
    } catch (err) {
      if (controller.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        splitSubmit: { kind: "error", message: extractThrowMessage(err) },
      };
      options.onError?.(err);
    } finally {
      splitInFlight = false;
    }
  }

  function setResolveStrategy(strategy: MigrationConflictStrategy): void {
    if (disposed) return;
    if (!strategies.includes(strategy)) return;
    snapshot = { ...snapshot, resolveStrategy: strategy };
  }

  function setResolveComment(comment: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, resolveComment: comment };
  }

  function setResolveTargetMigrationId(id: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, resolveTargetMigrationId: id };
  }

  function setExplainUseThinkingModel(enabled: boolean): void {
    if (disposed) return;
    snapshot = { ...snapshot, explainUseThinkingModel: enabled };
  }

  /**
   * Doc: `target_migration_id` is required when the resolve strategy is
   * `rebase` or `squash`. Kept as a pure predicate so the UI can pre-emptively
   * disable submit before a round-trip.
   */
  function strategyNeedsTarget(strategy: MigrationConflictStrategy | null): boolean {
    return strategy === "rebase" || strategy === "squash";
  }

  async function submitResolve(): Promise<void> {
    const migrationId = snapshot.migrationId;
    const strategy = snapshot.resolveStrategy;
    if (disposed || resolveInFlight || !migrationId || !strategy) return;
    // Client-side gate mirroring the doc's "required for rebase and squash"
    // rule — the backend would 400, but preempting keeps the audit trail clean
    // and lets the disabled-submit tooltip explain the missing field.
    const target = snapshot.resolveTargetMigrationId.trim();
    if (strategyNeedsTarget(strategy) && !target) return;

    resolveInFlight = true;
    resolveController?.abort();
    const controller = new AbortController();
    resolveController = controller;
    const idAtStart = idGeneration;
    snapshot = { ...snapshot, resolveSubmit: { kind: "submitting" } };

    const body: ResolveMigrationRequest = { strategy };
    if (snapshot.resolveComment.trim()) body.comment = snapshot.resolveComment.trim();
    if (strategyNeedsTarget(strategy)) body.target_migration_id = target;

    try {
      const result = await options.fetchers.resolve(
        options.connectionId,
        migrationId,
        body,
        controller.signal
      );
      if (disposed || controller.signal.aborted || idAtStart !== idGeneration) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, resolveSubmit: { kind: "success", result: result.data } };
        options.onResolveSuccess?.(result.data);
      } else {
        snapshot = {
          ...snapshot,
          resolveSubmit: { kind: "error", message: extractErrorMessage(result) },
        };
      }
    } catch (err) {
      if (controller.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        resolveSubmit: { kind: "error", message: extractThrowMessage(err) },
      };
      options.onError?.(err);
    } finally {
      resolveInFlight = false;
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    idGeneration++;
    abortAll();
  }

  return {
    get snapshot() {
      return snapshot;
    },
    selectMigration,
    setTab,
    setDiffSchema,
    requestExplain: loadExplain,
    requestRenameSuggestions: loadRenameSuggestions,
    applyRenameSuggestion,
    addSplitGroup,
    removeSplitGroup,
    setSplitGroupLabel,
    toggleSplitStatement,
    setSplitComment,
    submitSplit,
    setResolveStrategy,
    setResolveComment,
    setResolveTargetMigrationId,
    setExplainUseThinkingModel,
    submitResolve,
    get canSubmitSplit() {
      if (splitInFlight || !snapshot.migrationId) return false;
      if (snapshot.splitSubmit.kind === "submitting" || snapshot.splitSubmit.kind === "success") {
        return false;
      }
      return computeSplitValidation().valid;
    },
    get splitValidation() {
      return computeSplitValidation();
    },
    dispose,
  };
}

function isSplitResponse(r: ResolveMigrationResponse): r is MigrationSplitDetail {
  return "contract" in r && (r as MigrationSplitDetail).contract === "migration_split.v1";
}

function extractErrorMessage(failure: ApiFailure): string {
  if (typeof failure.error.detail === "string") return failure.error.detail;
  if (
    failure.error.detail &&
    typeof failure.error.detail === "object" &&
    "message" in (failure.error.detail as unknown as Record<string, unknown>)
  ) {
    return (failure.error.detail as { message: string }).message;
  }
  return failure.error.error;
}

function extractThrowMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Network error";
}
