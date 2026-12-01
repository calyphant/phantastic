<script lang="ts">
  import type { TableDetailResponse } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { m } from "#paraglide/messages.js";

  // The Security tab, read side (Phase 5 D20): row-level security, policies, grants and masked
  // columns, all from the one detail read (D7). `known: false` and `grants_known: false` are
  // Unknown, never off or empty (C43).

  let { detail, masked }: { detail: TableDetailResponse; masked: readonly string[] } = $props();
  const rls = $derived(detail.rls ?? { known: false });
  const policies = $derived(detail.policies ?? []);
  const grants = $derived(detail.grants ?? []);
</script>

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
</section>

<section class="mb-6" aria-labelledby="sec-policies">
  <h3 id="sec-policies" class="mb-2 text-sm font-medium">{m.table_page_policies_heading()}</h3>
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
  <h3 id="sec-grants" class="mb-2 text-sm font-medium">{m.table_page_grants_heading()}</h3>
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
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  {/if}
</section>

<section aria-labelledby="sec-masked">
  <h3 id="sec-masked" class="mb-2 text-sm font-medium">{m.table_page_masked_heading()}</h3>
  {#if masked.length === 0}
    <p class="text-sm text-text-secondary">{m.table_page_masked_none()}</p>
  {:else}
    <p class="font-mono text-sm" data-testid="masked-list">{masked.join(", ")}</p>
  {/if}
</section>
