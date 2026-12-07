<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { createQuery } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    browserClient,
    diffAgainstBackup,
    diffAgainstSql,
    getDiffJob,
    isApiError,
    listConnections,
    MAX_BACKUP_BYTES,
    startConnectionDiff,
    workspace,
    zDiffRequestPayload,
    type ConnectionResponse,
    type DiffJobResponse,
  } from "#lib/api/index.ts";
  import SqlEditor from "#lib/components/code/SqlEditor.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import type { AreaMessages } from "#lib/features/errors/messages.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { scopedKey } from "#lib/features/query/keys.ts";
  import { m } from "#paraglide/messages.js";
  import DiffResult from "./DiffResult.svelte";
  import { DiffRun, type DiffSource } from "./diff-run.svelte.ts";
  import SaveDiffDialog from "./SaveDiffDialog.svelte";

  // Compare (Phase 5 task 76, D28): this connection against another connection, pasted SQL or a
  // backup file. One `DiffRun` serves the three tabs, so a `429` on any of them holds back all
  // three, and leaving the page stops its poll. Reading needs `schema.read`; saving the SQL as a
  // migration needs `migration.create`, which the dialog checks.

  const CONNECTIONS_PAGE = 100;

  let {
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    schema: string;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const run = new DiffRun((jobId, signal) => getDiffJob(browserClient(scope), jobId, signal));
  $effect(() => () => run.destroy());

  // The open source tab lives in `?source=`, so a link or a reload opens the same one.
  const SOURCES: readonly DiffSource[] = ["connection", "sql", "backup"];
  const source = $derived<DiffSource>(
    SOURCES.find((s) => s === page.url.searchParams.get("source")) ?? "connection"
  );

  function chooseSource(next: string) {
    if (next === source) return;
    const url = new URL(page.url.href);
    if (next === "connection") url.searchParams.delete("source");
    else url.searchParams.set("source", next);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }
  // The schema compared, editable since the target may name it differently; starts as this one.
  // svelte-ignore state_referenced_locally
  let schemaName = $state(schema);
  let target = $state("");
  let sql = $state("");
  let file = $state<File | null>(null);
  let fileProblem = $state<string | null>(null);
  let lastStart: {
    source: DiffSource;
    begin: (signal: AbortSignal) => Promise<DiffJobResponse>;
  } | null = null;

  const connections = createQuery(() => ({
    queryKey: scopedKey(scope, "connections", "list", { limit: CONNECTIONS_PAGE, offset: 0 }),
    queryFn: ({ signal }) =>
      listConnections(browserClient(scope), { limit: CONNECTIONS_PAGE }, signal),
  }));
  const targets = $derived((connections.data?.items ?? []).filter((c) => c.id !== connection.id));
  const targetName = $derived(targets.find((c) => c.id === target)?.name);

  const schemaValid = $derived(
    zDiffRequestPayload.shape.schema_name.safeParse(schemaName.trim()).success
  );
  const saveAccess = $derived(
    can("migration.create", {
      role,
      guest,
      impersonating,
      connection: connectionAccess(connection),
    })
  );

  const current = $derived(run.state);
  const busy = $derived(current.status === "running");
  const paused = $derived(run.pausedUntil !== null);

  const ready = $derived(
    schemaValid &&
      (source === "connection"
        ? target !== ""
        : source === "sql"
          ? sql.trim() !== ""
          : file !== null && fileProblem === null)
  );

  function chooseFile(event: Event & { currentTarget: HTMLInputElement }) {
    const chosen = event.currentTarget.files?.[0] ?? null;
    file = null;
    fileProblem = null;
    if (!chosen) return;
    // The server reads only gzip files up to 64 MiB; a larger one is refused here, before upload.
    if (!chosen.name.toLowerCase().endsWith(".gz")) {
      fileProblem = m.compare_file_not_gz();
    } else if (chosen.size > MAX_BACKUP_BYTES) {
      fileProblem = m.compare_file_too_large({ limit: "64 MiB" });
    } else {
      file = chosen;
    }
  }

  function begin(): (signal: AbortSignal) => Promise<DiffJobResponse> {
    const client = browserClient(scope);
    const name = schemaName.trim();
    if (source === "connection") {
      const to = target;
      return (signal) => startConnectionDiff(client, connection.id, to, name, signal);
    }
    if (source === "sql") {
      const text = sql;
      return (signal) =>
        diffAgainstSql(client, connection.id, { schema_name: name, schema_sql: text }, signal);
    }
    const backup = file as File;
    return (signal) =>
      diffAgainstBackup(client, connection.id, { schema_name: name, backup_file: backup }, signal);
  }

  function compare(event: SubmitEvent) {
    event.preventDefault();
    if (busy || paused || !ready) return;
    lastStart = { source, begin: begin() };
    void run.start(lastStart.source, lastStart.begin);
  }

  function again() {
    if (!lastStart || paused) return;
    void run.start(lastStart.source, lastStart.begin);
  }

  // The diff routes' own codes (schema-intelligence.md, 2026-12-07), in their words rather than
  // "Something went wrong" or "Too large to send in one request".
  const refusals: AreaMessages = {
    BACKUP_FILE_EMPTY: m.compare_refusal_backup_empty,
    BACKUP_FILE_INVALID: m.compare_refusal_backup_invalid,
    SCHEMA_NAME_INVALID: m.compare_refusal_schema_name,
    CONNECTION_URL_REJECTED: m.conn_error_url_rejected,
  };

  const failure = $derived(
    current.status === "failed"
      ? current.message !== null
        ? current.message
        : isApiError(current.error) && current.error.status === 429
          ? null
          : errorText(presentError(current.error, refusals, { operation: "read" }))
      : null
  );
  const pausedAt = $derived(
    run.pausedUntil === null
      ? null
      : new Date(run.pausedUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  );
</script>

<div class="grid gap-6">
  <form class="grid gap-4" onsubmit={compare} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`} class="sr-only">{m.compare_title()}</h2>
    <p class="text-sm text-text-secondary">{m.compare_lead()}</p>
    <Tabs.Root value={source} onValueChange={chooseSource}>
      <Tabs.List aria-label={m.compare_sources_label()}>
        <Tabs.Trigger value="connection" data-testid="compare-tab-connection"
          >{m.compare_source_connection()}</Tabs.Trigger
        >
        <Tabs.Trigger value="sql" data-testid="compare-tab-sql"
          >{m.compare_source_sql()}</Tabs.Trigger
        >
        <Tabs.Trigger value="backup" data-testid="compare-tab-backup"
          >{m.compare_source_backup()}</Tabs.Trigger
        >
      </Tabs.List>
      <Tabs.Content value="connection" class="grid gap-1 pt-3">
        <Label for={`${id}-target`}>{m.compare_target()}</Label>
        {#if connections.isPending}
          <p class="text-sm text-text-secondary">{m.compare_targets_loading()}</p>
        {:else if connections.isError}
          <p role="alert" class="text-sm text-destructive">
            {errorText(presentError(connections.error, {}, { operation: "read" }))}
            <Button variant="link" size="sm" onclick={() => void connections.refetch()}
              >{m.compare_retry()}</Button
            >
          </p>
        {:else if targets.length === 0}
          <p class="text-sm text-text-secondary" data-testid="compare-no-targets">
            {m.compare_no_targets()}
          </p>
        {:else}
          <Select.Root type="single" bind:value={target}>
            <Select.Trigger id={`${id}-target`} class="w-72" data-testid="compare-target"
              >{targetName ?? m.compare_target_placeholder()}</Select.Trigger
            >
            <Select.Content>
              {#each targets as option (option.id)}
                <Select.Item value={option.id} label={option.name}>{option.name}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
          {#if connections.data && connections.data.total > connections.data.items.length}
            <p class="text-xs text-text-secondary">
              {m.compare_targets_more({ count: connections.data.items.length })}
            </p>
          {/if}
        {/if}
      </Tabs.Content>
      <Tabs.Content value="sql" class="grid gap-1 pt-3">
        <SqlEditor
          bind:value={sql}
          label={m.compare_sql_label()}
          placeholder={m.compare_sql_placeholder()}
        />
      </Tabs.Content>
      <Tabs.Content value="backup" class="grid gap-1 pt-3">
        <Label for={`${id}-file`}>{m.compare_file()}</Label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".gz,application/gzip"
          class="text-sm"
          onchange={chooseFile}
          aria-invalid={fileProblem ? true : undefined}
          aria-describedby={`${id}-file-hint`}
          data-testid="compare-file"
        />
        <p id={`${id}-file-hint`} class="text-xs text-text-secondary">
          {m.compare_file_hint({ limit: "64 MiB" })}
        </p>
        {#if fileProblem}
          <p role="alert" class="text-sm text-destructive" data-testid="compare-file-problem">
            {fileProblem}
          </p>
        {/if}
      </Tabs.Content>
    </Tabs.Root>

    <div class="grid max-w-xs gap-1">
      <Label for={`${id}-schema`}>{m.compare_schema()}</Label>
      <Input
        id={`${id}-schema`}
        bind:value={schemaName}
        maxlength={63}
        autocomplete="off"
        aria-invalid={schemaValid ? undefined : true}
      />
      {#if !schemaValid}
        <p class="text-xs text-destructive">{m.compare_schema_invalid()}</p>
      {/if}
    </div>

    {#if paused}
      <Alert.Root data-testid="compare-paused">
        <Alert.Title>{m.compare_paused()}</Alert.Title>
        <Alert.Description>{m.compare_paused_until({ time: pausedAt ?? "" })}</Alert.Description>
      </Alert.Root>
    {/if}

    <div>
      <Button type="submit" disabled={busy || paused || !ready} data-testid="compare-run"
        >{m.compare_run()}</Button
      >
    </div>
  </form>

  <div aria-live="polite">
    {#if current.status === "running"}
      <p class="flex items-center gap-2 text-sm" role="status" data-testid="compare-running">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />{m.compare_running()}
      </p>
    {:else if current.status === "failed" && failure !== null}
      <Alert.Root variant="destructive" data-testid="compare-failed">
        <Alert.Title>{m.compare_failed()}</Alert.Title>
        <Alert.Description>{failure}</Alert.Description>
      </Alert.Root>
    {:else if current.status === "too_large"}
      <Alert.Root variant="destructive" data-testid="compare-too-large">
        <Alert.Title>{m.compare_too_large()}</Alert.Title>
        <Alert.Description>{m.compare_too_large_hint()}</Alert.Description>
      </Alert.Root>
    {:else if current.status === "timeout"}
      <Alert.Root variant="destructive" data-testid="compare-timeout">
        <Alert.Title>{m.compare_timeout()}</Alert.Title>
        <Alert.Description>
          {m.compare_timeout_hint()}
          <Button size="sm" variant="outline" disabled={paused} onclick={again}
            >{m.compare_retry()}</Button
          >
        </Alert.Description>
      </Alert.Root>
    {:else if current.status === "expired_job"}
      <Alert.Root data-testid="compare-expired">
        <Alert.Title>{m.compare_expired()}</Alert.Title>
        <Alert.Description>
          <Button size="sm" variant="outline" disabled={paused} onclick={again}
            >{m.compare_again()}</Button
          >
        </Alert.Description>
      </Alert.Root>
    {:else if current.status === "done"}
      {@const result = current.result}
      <DiffResult {result} partial={current.partial}>
        {#snippet actions()}
          <SaveDiffDialog
            {workspaceId}
            connectionId={connection.id}
            sql={result.sql}
            target={result.target_label}
            access={saveAccess}
          />
        {/snippet}
      </DiffResult>
    {/if}
  </div>
</div>
