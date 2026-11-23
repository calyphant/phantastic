<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    updateSecurityPolicy,
    workspace,
    type ConnectionPage,
    type ConnectionResponse,
    type WorkspaceSecurityPolicy,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { boardConnectionsQuery } from "#lib/features/workspace/board/queries.ts";
  import { workspaceKeys } from "#lib/features/workspace/keys.ts";
  import { workspaceErrorText, workspaceMessages } from "#lib/features/workspace/messages.ts";
  import CaBundle from "#lib/features/workspace/settings/CaBundle.svelte";
  import { conformance, type Conformance } from "#lib/features/workspace/settings/conformance.ts";
  import { securityPolicyQuery } from "#lib/features/workspace/settings/queries.ts";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The security policy (task 41, D12). Each toggle sends only its own field (the other `null`),
  // and the answer's `changed_fields` is reported. A policy binds future connection changes only;
  // the lists show which connections would not meet it now, from the connection list itself.
  // That list is one page: past it, the page says what it could not check (C43).

  let { data }: PageProps = $props();

  type Field = "require_verify_full_on_connections" | "require_ca_bundle_pinned";
  const queryClient = useQueryClient();
  const policy = createQuery(() =>
    securityPolicyQuery(
      data.workspaceId,
      seedOf(data.policy as Settled<WorkspaceSecurityPolicy>, data.loadedAt)
    )
  );
  const connections = createQuery(() =>
    boardConnectionsQuery(
      data.workspaceId,
      true,
      seedOf(data.connections as Settled<ConnectionPage>, data.loadedAt)
    )
  );
  let saving = $state<Field | null>(null);
  let problem = $state<string | null>(null);

  const LABELS = {
    require_verify_full_on_connections: m.security_verify_full,
    require_ca_bundle_pinned: m.security_pinned,
  } satisfies Record<Field, () => string>;

  async function toggle(field: Field, next: boolean) {
    if (saving) return;
    saving = field;
    problem = null;
    const other: Field =
      field === "require_ca_bundle_pinned"
        ? "require_verify_full_on_connections"
        : "require_ca_bundle_pinned";
    try {
      const answer = await updateSecurityPolicy(
        browserClient(workspace(data.workspaceId)),
        data.workspaceId,
        { [field]: next, [other]: null }
      );
      const { changed_fields: changed, ...rest } = answer;
      queryClient.setQueryData(workspaceKeys.securityPolicy(data.workspaceId), rest);
      toast.success(
        changed.length === 0
          ? m.security_unchanged()
          : m.security_saved({
              fields: changed.map((f) => (LABELS[f as Field] ?? (() => f))()).join(", "),
            })
      );
    } catch (error) {
      problem = workspaceErrorText(error);
    } finally {
      saving = null;
    }
  }

  /** `sslmode` is not on the connection; the advisory names it when it is weaker (D12). */
  const notVerifyFull = (c: ConnectionResponse) => c.capabilities?.ssl_advisory != null;
  const sslUnknown = (c: ConnectionResponse) => c.capabilities == null;
  const notPinned = (c: ConnectionResponse) => !c.ca_bundle_fingerprint;
  const id = $props.id();
</script>

{#snippet nonconforming(
  result: Conformance<ConnectionResponse>,
  reason: (c: ConnectionResponse) => string | null,
  testid: string
)}
  {@const list = result.failing}
  <div class="flex flex-col gap-1.5" data-testid={testid}>
    <p class="text-xs font-medium text-text-secondary">{m.security_nonconforming()}</p>
    {#if !result.complete}
      <p class="text-sm text-text-secondary" data-testid="{testid}-partial">
        {m.security_partial({ checked: result.checked, total: result.total })}
      </p>
    {/if}
    {#if list.length === 0}
      {#if result.complete}
        <p class="text-sm text-text-secondary">{m.security_all_conform()}</p>
      {/if}
    {:else}
      <ul class="flex flex-col gap-1 text-sm">
        {#each list as connection (connection.id)}
          {@const why = reason(connection)}
          <li class="flex justify-between gap-2">
            <span>{connection.name}</span>
            <span class="text-xs text-text-secondary">
              {#if why}{why}{:else}<Unknown reason={m.security_sslmode_unknown()} />{/if}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/snippet}

<Section title={m.wssec_title()} description={m.wssec_lead()}>
  <AsyncView query={policy} messages={workspaceMessages}>
    {#snippet success(current)}
      <div class="flex flex-col gap-6">
        <Alert.Root>
          <Alert.Description>{m.security_future_only()}</Alert.Description>
        </Alert.Root>
        {#each [{ field: "require_verify_full_on_connections" as const, hint: m.security_verify_full_hint() }, { field: "require_ca_bundle_pinned" as const, hint: m.security_pinned_hint() }] as row (row.field)}
          <div class="flex flex-col gap-3">
            <div class="flex items-start justify-between gap-4">
              <div>
                <Label for="{id}-{row.field}">{LABELS[row.field]()}</Label>
                <p class="mt-1 text-xs text-text-secondary">{row.hint}</p>
              </div>
              <Switch
                id="{id}-{row.field}"
                checked={current[row.field]}
                disabled={saving !== null}
                onCheckedChange={(next) => void toggle(row.field, next)}
              />
            </div>
            {#if connections.status === "error"}
              <p class="text-sm text-text-secondary">{m.security_connections_failed()}</p>
            {:else if connections.data}
              {#if row.field === "require_verify_full_on_connections"}
                {@render nonconforming(
                  conformance(connections.data, (c) => notVerifyFull(c) || sslUnknown(c)),
                  (c) =>
                    c.capabilities?.ssl_advisory
                      ? m.security_sslmode({ mode: c.capabilities.ssl_advisory.sslmode })
                      : null,
                  "nonconforming-verify-full"
                )}
              {:else}
                {@render nonconforming(
                  conformance(connections.data, notPinned),
                  () => m.security_not_pinned(),
                  "nonconforming-pinned"
                )}
              {/if}
            {/if}
          </div>
        {/each}
        {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
      </div>
    {/snippet}
  </AsyncView>
</Section>

<CaBundle workspaceId={data.workspaceId} fingerprint={policy.data?.ca_bundle_fingerprint} />
