<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { page } from "$app/state";
  import { replaceState } from "$app/navigation";
  import { SvelteURLSearchParams } from "svelte/reactivity";
  import {
    browserClient,
    driftCheck,
    getBundle,
    listSchemas,
    workspace,
    type PromotionRunResponse,
    type WorkspaceRole,
  } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // The drift-check step (Phase 6 task 68, D27): the target schema, the check, the report
  // (status, findings, epoch and checksums) and the bundle (checksum and expiry). A hard block
  // stops the wizard here: the step stays the drift check until the target is fixed and the
  // check runs again. The chosen schema rides in `?schema=` through import and apply.

  let {
    workspaceId,
    run,
    targetSchema,
    role,
    onChanged,
  }: {
    workspaceId: string;
    run: PromotionRunResponse;
    /** The schema from `?schema=`, if the drift check already chose one. */
    targetSchema: string | null;
    /** Who is reading: the drift check needs an admin (C12). */
    role: WorkspaceRole | null;
    /** After the check, so the page re-reads the run. */
    onChanged: () => Promise<unknown>;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const isAdmin = $derived(role === "owner" || role === "admin");
  const locale = $derived(getLocale());
  const report = $derived(run.drift_report ?? null);
  const blocked = $derived(report?.status === "hard_block");

  // svelte-ignore state_referenced_locally
  let schema = $state(targetSchema ?? "public");
  let error = $state<string | null>(null);

  // The schemas live on the target connection: the check compares against its live schema.
  const schemas = createQuery(() => ({
    queryKey: tablesKeys.schemas(scope, run.target_connection_id),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listSchemas(browserClient(scope), run.target_connection_id, signal),
  }));
  const schemaOptions = $derived([...new Set(["public", ...(schemas.data?.schemas ?? [])])].sort());

  // The bundle is only readable once a drift check has staged one.
  const bundle = createQuery(() => ({
    queryKey: migrationsKeys.bundle(scope, run.id),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getBundle(browserClient(scope), run.id, signal),
    enabled: run.bundle_export_id != null,
  }));

  const check = createIntentMutation(
    () => driftCheck(browserClient(scope), run.id, { target_schema: schema }),
    {
      idempotent: false,
      onSuccess: async () => {
        // The chosen schema rides in `?schema=` through import and apply (D27). A path-only
        // URL keeps the change on this page; an absolute URL is treated as external.
        const params = new SvelteURLSearchParams(page.url.search);
        params.set("schema", schema);
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- same page, only the query changes
        replaceState(`${page.url.pathname}?${params}`, {});
        await onChanged();
      },
    }
  );

  async function runCheck() {
    error = null;
    try {
      await check.submit(undefined);
    } catch (failure) {
      error =
        errorText(presentError(failure, {}, { operation: "mutation", fields: [] })) ??
        m.promote_failed();
    }
  }
</script>

<section aria-labelledby="promotion-drift-heading" class="grid gap-4" data-testid="promotion-drift">
  <h3 id="promotion-drift-heading" class="text-base font-semibold">
    {m.promote_run_step_drift()}
  </h3>

  <div class="grid gap-2">
    <Label for="promotion-drift-schema">{m.promote_drift_target_schema()}</Label>
    <Select.Root type="single" bind:value={() => schema, (next) => (schema = next || "public")}>
      <Select.Trigger
        id="promotion-drift-schema"
        class="w-full"
        data-testid="promotion-drift-schema"
      >
        {schema}
      </Select.Trigger>
      <Select.Content>
        {#each schemaOptions as name (name)}
          <Select.Item value={name} label={name}>{name}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
    <p class="text-xs text-text-secondary">{m.promote_drift_target_schema_hint()}</p>
  </div>

  <div>
    {#if isAdmin}
      <Button
        onclick={() => void runCheck()}
        disabled={check.pending}
        data-testid="promotion-drift-run"
      >
        {check.pending ? m.promote_drift_running() : m.promote_drift_run()}
      </Button>
    {/if}
  </div>

  {#if error}
    <p class="text-sm text-destructive" role="alert" data-testid="promotion-drift-error">{error}</p>
  {/if}

  {#if report}
    <div class="grid gap-3" data-testid="promotion-drift-report">
      <div class="flex flex-wrap items-center gap-2">
        <StatusBadge kind="drift" value={report.status} />
        <span class="text-sm text-text-secondary">
          {m.promote_run_drift_findings({ count: report.findings.length })}
        </span>
        <span class="text-sm text-text-secondary">
          {m.promote_run_drift_checked({
            when: formatAbsolute(report.introspection_timestamp, undefined, locale) ?? "",
          })}
        </span>
      </div>
      {#if blocked}
        <p class="text-sm text-destructive" role="alert" data-testid="promotion-drift-blocked">
          {m.promote_drift_blocked()}
        </p>
      {/if}
      <dl class="grid gap-1 text-sm">
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.promote_drift_epoch()}:</dt>
          <dd>
            {report.target_schema_epoch ?? m.promote_drift_epoch_unknown()}
          </dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.promote_drift_expected_checksum()}:</dt>
          <dd><code>{report.expected_schema_checksum}</code></dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-secondary">{m.promote_drift_target_checksum()}:</dt>
          <dd><code>{report.target_schema_checksum}</code></dd>
        </div>
      </dl>
      <div class="grid gap-2">
        <h4 class="text-sm font-medium">{m.promote_drift_findings()}</h4>
        {#if report.findings.length === 0}
          <p class="text-sm text-text-secondary">{m.promote_drift_no_findings()}</p>
        {:else}
          <ul class="grid gap-2">
            {#each report.findings as finding (finding.object_key ?? finding.message)}
              <li class="grid gap-1 rounded-md border p-3" data-testid="promotion-drift-finding">
                <div class="flex flex-wrap items-center gap-2">
                  <StatusBadge kind="finding" value={finding.severity} />
                  <code class="text-xs text-text-secondary">{finding.code}</code>
                </div>
                <p class="text-sm">{finding.message}</p>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </div>
  {:else}
    <p class="text-sm text-text-secondary">{m.promote_run_drift_none()}</p>
  {/if}

  {#if run.bundle_export_id}
    <div class="grid gap-2" data-testid="promotion-bundle">
      <h4 class="text-sm font-medium">{m.promote_bundle_title()}</h4>
      {#if bundle.isPending}
        <p class="text-sm text-text-secondary" role="status">{m.promote_drift_running()}</p>
      {:else if bundle.isError}
        <p class="text-sm text-destructive" role="alert">{m.promote_bundle_failed()}</p>
      {:else if bundle.data}
        <dl class="grid gap-1 text-sm">
          <div class="flex gap-2">
            <dt class="text-text-secondary">{m.promote_bundle_checksum()}:</dt>
            <dd><code>{bundle.data.bundle_checksum}</code></dd>
          </div>
          {#if bundle.data.expires_at}
            <div class="flex gap-2">
              <dt class="text-text-secondary">{m.promote_bundle_expires()}:</dt>
              <dd>{formatAbsolute(bundle.data.expires_at, undefined, locale)}</dd>
            </div>
          {/if}
        </dl>
      {/if}
    </div>
  {/if}
</section>
