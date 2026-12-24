<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import {
    browserClient,
    getDisplayColumns,
    workspace,
    type RlsAction,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import MaskDialogs from "#lib/features/tables/masking/MaskDialogs.svelte";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { definitionOf } from "#lib/domain/schema/policy-tree.ts";
  import DropPolicyPanel from "../policies/DropPolicyPanel.svelte";
  import PolicyPanel from "../policies/PolicyPanel.svelte";
  import GrantPanel from "../security/GrantPanel.svelte";
  import RlsPanel from "../security/RlsPanel.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { m } from "#paraglide/messages.js";

  // The Security tab, read side (Phase 5 D20): row-level security, policies, grants and masked
  // columns, all from the one detail read (D7). `known: false` and `grants_known: false` are
  // Unknown, never off or empty (C43).

  let {
    detail,
    masked,
    editing,
    host,
  }: {
    detail: TableDetailResponse;
    masked: readonly string[];
    editing?: SchemaEditing;
    host?: PanelHost;
  } = $props();
  const rls = $derived(detail.rls ?? { known: false });

  // The RLS controls (task 55, D20): editors may change security (D12); they stay on for an
  // extension's table (D8), and are disabled while RLS could not be read.
  const access = $derived(editing?.access ?? null);
  const editable = $derived(
    !!host && !!access && (access.allowed || access.presentation === "disabled")
  );
  const reason = $derived(access && !access.allowed ? access.blocker.label : undefined);
  let action = $state<RlsAction | null>(null);
  type Grant = NonNullable<TableDetailResponse["grants"]>[number];
  let grantEditor = $state<{ revoke: Grant | null } | null>(null);
  type Policy = NonNullable<TableDetailResponse["policies"]>[number];
  // The policy editors (task 58, D21): create, edit one built visually, or drop any.
  let policyEditor = $state<{ verb: "create" | "edit" | "drop"; policy: Policy | null } | null>(
    null
  );
  function showPolicy(verb: "create" | "edit" | "drop", policy: Policy | null) {
    if (!host) return;
    action = null;
    grantEditor = null;
    policyEditor = { verb, policy };
    host.open({
      id: `policy:${verb}:${detail.schema}.${detail.name}:${policy?.name ?? "new"}`,
      title:
        verb === "create"
          ? m.policy_create()
          : verb === "edit"
            ? m.policy_edit({ name: policy?.name ?? "" })
            : m.policy_drop({ name: policy?.name ?? "" }),
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) policyEditor = null;
      },
    });
  }
  function showGrant(revoke: Grant | null) {
    if (!host) return;
    action = null;
    policyEditor = null;
    grantEditor = { revoke };
    host.open({
      id: `grant:${detail.schema}.${detail.name}:${revoke ? `${revoke.grantee}.${revoke.privilege}` : "new"}`,
      title: revoke
        ? m.schema_edit_revoke({ privilege: revoke.privilege, grantee: revoke.grantee })
        : m.schema_edit_grant(),
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) grantEditor = null;
      },
    });
  }
  const LABELS: Record<RlsAction, () => string> = {
    enable: m.schema_edit_rls_enable,
    disable: m.schema_edit_rls_disable,
    force: m.schema_edit_rls_force,
    no_force: m.schema_edit_rls_no_force,
  };
  function show(next: RlsAction) {
    if (!host) return;
    grantEditor = null;
    policyEditor = null;
    action = next;
    host.open({
      id: `rls:${next}:${detail.schema}.${detail.name}`,
      title: LABELS[next](),
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) action = null;
      },
    });
  }
  const actions = $derived<RlsAction[]>(
    rls.known === false
      ? []
      : rls.enabled
        ? [rls.forced ? "no_force" : "force", "disable"]
        : ["enable"]
  );
  // Masked columns take the grid's own Mask and Unmask (Phase 5 D20, Phase 4 D20): a console
  // setting for admins, not a schema change, so it has its own access and no preview.
  const maskAccess = $derived(editing?.maskAccess ?? null);
  const maskable = $derived(
    !!editing && !!maskAccess && (maskAccess.allowed || maskAccess.presentation === "disabled")
  );
  const maskReason = $derived(
    maskAccess && !maskAccess.allowed ? maskAccess.blocker.label : undefined
  );
  const queryClient = useQueryClient();
  const scope = $derived(workspace(editing?.input.workspaceId ?? ""));
  const connectionId = $derived(editing?.input.connection.id ?? "");
  // Read only to warn that masking the display column clears it, as the grid's confirm does.
  const display = createQuery(() => ({
    queryKey: tablesKeys.display(scope, connectionId),
    queryFn: ({ signal }) => getDisplayColumns(browserClient(scope), connectionId, signal),
    enabled: maskable,
  }));
  const unmasked = $derived(
    (detail.columns ?? []).map((c) => c.name).filter((name) => !masked.includes(name))
  );
  let dialogs = $state<MaskDialogs | null>(null);
  function masksChanged() {
    const keys = [
      tablesKeys.sensitive(scope, connectionId),
      tablesKeys.display(scope, connectionId),
      tablesKeys.detail(scope, connectionId, detail.schema, detail.name),
    ];
    return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  }

  const policies = $derived(detail.policies ?? []);
  const grants = $derived(detail.grants ?? []);
</script>

{#snippet panel()}
  {#if editing && action}
    {#key action}<RlsPanel {editing} table={detail.name} {action} />{/key}
  {:else if editing && policyEditor}
    {#key policyEditor}
      {#if policyEditor.verb === "drop" && policyEditor.policy}
        <DropPolicyPanel
          {editing}
          table={detail.name}
          policy={policyEditor.policy.name}
          current={definitionOf(policyEditor.policy)}
        />
      {:else}
        <PolicyPanel
          {editing}
          {detail}
          current={policyEditor.policy ? definitionOf(policyEditor.policy) : null}
        />
      {/if}
    {/key}
  {:else if editing && grantEditor}
    {#key grantEditor}
      <GrantPanel
        {editing}
        table={detail.name}
        revoke={grantEditor.revoke
          ? { grantee: grantEditor.revoke.grantee, privilege: grantEditor.revoke.privilege }
          : null}
      />
    {/key}
  {/if}
{/snippet}

<section class="mb-6" aria-labelledby="sec-rls">
  <h3 id="sec-rls" class="mb-2 text-sm font-medium">{m.table_page_rls_heading()}</h3>
  {#if rls.known === false}
    <p data-testid="rls-unknown"><Unknown reason={m.table_page_rls_unknown()} /></p>
  {:else}
    <p class="flex flex-wrap items-center gap-2 text-sm" data-testid="rls-state">
      <Badge variant={rls.enabled ? "default" : "secondary"}
        >{rls.enabled ? m.table_page_rls_enabled() : m.table_page_rls_disabled()}</Badge
      >
      <span class="text-text-secondary"
        >{rls.forced ? m.table_page_rls_forced() : m.table_page_rls_not_forced()}</span
      >
    </p>
  {/if}
  {#if editable && actions.length > 0}
    <div class="mt-2 flex flex-wrap gap-2">
      {#each actions as next (next)}
        <Tooltip.Hint text={reason}>
          <Button
            size="sm"
            variant={next === "disable" || next === "no_force" ? "outline" : "default"}
            disabled={!access?.allowed}
            onclick={() => show(next)}
            data-testid={`rls-${next}`}>{LABELS[next]()}</Button
          >
        </Tooltip.Hint>
      {/each}
    </div>
  {/if}
</section>

<section class="mb-6" aria-labelledby="sec-policies">
  <div class="mb-2 flex items-center justify-between">
    <h3 id="sec-policies" class="text-sm font-medium">{m.table_page_policies_heading()}</h3>
    {#if editable && rls.known !== false}
      <Tooltip.Hint text={reason}>
        <Button
          size="sm"
          disabled={!access?.allowed}
          onclick={() => showPolicy("create", null)}
          data-testid="policy-add">{m.policy_create()}</Button
        >
      </Tooltip.Hint>
    {/if}
  </div>
  {#if policies.length === 0}
    <p class="text-sm text-text-secondary">{m.table_page_no_policies()}</p>
  {:else}
    <ul class="grid gap-3" data-testid="policies-list">
      {#each policies as policy (policy.name)}
        <li class="rounded-lg border border-border p-3">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <span class="font-mono font-medium">{policy.name}</span>
            <Badge variant="outline">{policy.command}</Badge>
            <Badge variant="outline"
              >{policy.permissive === "RESTRICTIVE"
                ? m.table_page_policy_restrictive()
                : m.table_page_policy_permissive()}</Badge
            >
            <span class="text-xs text-text-secondary"
              >{policy.roles?.length
                ? policy.roles.join(", ")
                : m.table_page_policy_everyone()}</span
            >
            {#if editable}
              <span class="ml-auto flex gap-1">
                {#if definitionOf(policy)}
                  <Tooltip.Hint text={reason}>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!access?.allowed}
                      onclick={() => showPolicy("edit", policy)}
                      aria-label={m.policy_edit({ name: policy.name })}
                      data-testid={`policy-edit-${policy.name}`}>{m.schema_edit_edit()}</Button
                    >
                  </Tooltip.Hint>
                {/if}
                <Tooltip.Hint text={reason}>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={!access?.allowed}
                    onclick={() => showPolicy("drop", policy)}
                    aria-label={m.policy_drop({ name: policy.name })}
                    data-testid={`policy-drop-${policy.name}`}>{m.schema_edit_drop()}</Button
                  >
                </Tooltip.Hint>
              </span>
            {/if}
          </div>
          {#if policy.editable_visual === false}
            <p class="mb-1 text-xs text-text-secondary">{m.table_page_policy_database()}</p>
          {/if}
          {#if policy.using}
            <p class="text-xs text-text-secondary">{m.table_page_policy_using()}</p>
            <CodeView code={policy.using} label={`${policy.name} ${m.table_page_policy_using()}`} />
          {/if}
          {#if policy.with_check}
            <p class="mt-1 text-xs text-text-secondary">{m.table_page_policy_with_check()}</p>
            <CodeView
              code={policy.with_check}
              label={`${policy.name} ${m.table_page_policy_with_check()}`}
            />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="mb-6" aria-labelledby="sec-grants">
  <div class="mb-2 flex items-center justify-between">
    <h3 id="sec-grants" class="text-sm font-medium">{m.table_page_grants_heading()}</h3>
    {#if editable && detail.grants_known !== false}
      <Tooltip.Hint text={reason}>
        <Button
          size="sm"
          disabled={!access?.allowed}
          onclick={() => showGrant(null)}
          data-testid="grant-add">{m.schema_edit_grant()}</Button
        >
      </Tooltip.Hint>
    {/if}
  </div>
  {#if detail.grants_known === false}
    <p data-testid="grants-unknown"><Unknown reason={m.table_page_grants_unknown()} /></p>
  {:else if grants.length === 0}
    <p class="text-sm text-text-secondary">{m.table_page_no_grants()}</p>
  {:else}
    <Table.Root data-testid="grants-table">
      <Table.Header>
        <Table.Row>
          <Table.Head>{m.table_page_col_grantee()}</Table.Head>
          <Table.Head>{m.table_page_col_privilege()}</Table.Head>
          <Table.Head>{m.table_page_grant_option()}</Table.Head>
          {#if editable}<Table.Head class="w-24"
              ><span class="sr-only">{m.schema_edit_revoke_action()}</span></Table.Head
            >{/if}
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each grants as grant, index (`${grant.grantee}:${grant.privilege}:${grant.column ?? ""}:${index}`)}
          <Table.Row>
            <Table.Cell class="font-mono">{grant.grantee}</Table.Cell>
            <Table.Cell class="font-mono text-xs"
              >{grant.privilege}{grant.column ? ` (${grant.column})` : ""}</Table.Cell
            >
            <Table.Cell>{grant.is_grantable ? m.table_page_yes() : m.table_page_no()}</Table.Cell>
            {#if editable}
              <Table.Cell>
                <Tooltip.Hint text={reason}>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!access?.allowed}
                    onclick={() => showGrant(grant)}
                    data-testid={`revoke-${grant.grantee}-${grant.privilege}`}
                    >{m.schema_edit_revoke_action()}</Button
                  >
                </Tooltip.Hint>
              </Table.Cell>
            {/if}
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  {/if}
</section>

<section aria-labelledby="sec-masked">
  <div class="mb-2 flex items-center justify-between gap-2">
    <h3 id="sec-masked" class="text-sm font-medium">{m.table_page_masked_heading()}</h3>
    {#if maskable && unmasked.length > 0}
      <DropdownMenu.Root>
        <Tooltip.Hint text={maskReason}>
          <DropdownMenu.Trigger disabled={!maskAccess?.allowed} data-testid="mask-column">
            {#snippet child({ props })}
              <Button {...props} size="sm" variant="outline">{m.table_page_mask_column()}</Button>
            {/snippet}
          </DropdownMenu.Trigger>
        </Tooltip.Hint>
        <DropdownMenu.Content align="end">
          {#each unmasked as name (name)}
            <DropdownMenu.Item class="font-mono" onSelect={() => dialogs?.mask(name)}
              >{name}</DropdownMenu.Item
            >
          {/each}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/if}
  </div>
  {#if masked.length === 0}
    <p class="text-sm text-text-secondary">{m.table_page_masked_none()}</p>
  {:else}
    <ul class="grid gap-1" data-testid="masked-list">
      {#each masked as name (name)}
        <li class="flex items-center justify-between gap-2">
          <span class="font-mono text-sm">{name}</span>
          {#if maskable}
            <Tooltip.Hint text={maskReason}>
              <Button
                size="sm"
                variant="ghost"
                disabled={!maskAccess?.allowed}
                onclick={() => dialogs?.unmask(name)}
                data-testid={`unmask-${name}`}>{m.column_unmask()}</Button
              >
            </Tooltip.Hint>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if editing && maskable}
  <MaskDialogs
    bind:this={dialogs}
    workspaceId={editing.input.workspaceId}
    ref={{ connectionId, schema: detail.schema, table: detail.name }}
    displayColumn={display.data?.display_columns[`${detail.schema}.${detail.name}`] ?? null}
    keyColumns={(detail.columns ?? []).filter((c) => c.is_primary_key).map((c) => c.name)}
    onchanged={masksChanged}
  />
{/if}
