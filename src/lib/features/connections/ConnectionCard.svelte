<script lang="ts">
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import type { ConnectionResponse } from "#lib/api/index.ts";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { connectionAccess } from "#lib/domain/access/can.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { blockerOf } from "./blocker.ts";
  import { providerLabel, sslModeLabel, tlsModeOf } from "./labels.ts";
  import WakeButton from "./WakeButton.svelte";

  // One connection on the list (task 12): what it is, where it points, its state, and at most one
  // line on what stands in the way (D13). Wake up only where the viewer may ping (D14).

  let {
    connection,
    workspaceId,
    canWake,
  }: { connection: ConnectionResponse; workspaceId: string; canWake: boolean } = $props();

  const href = $derived(
    pageExists("/w/[workspaceId]/c/[connectionId]")
      ? pathOf("/w/[workspaceId]/c/[connectionId]", { workspaceId, connectionId: connection.id })
      : null
  );
  const provider = $derived(providerLabel(connection.cloud_provider));
  const mode = $derived(tlsModeOf(connection));
  const blocker = $derived(blockerOf(connection));
  const sleepy = $derived(connection.status === "sleeping" || connection.status === "unreachable");
  /** The last Wake up answer, kept here because the button goes once the database is awake. */
  let woke = $state<string | null>(null);
  const access = $derived(connectionAccess(connection));
</script>

<article
  class="flex flex-col gap-3 rounded-xl border bg-surface p-4"
  data-testid="connection-card"
  aria-labelledby="conn-{connection.id}"
>
  <header class="flex items-start justify-between gap-3">
    <div class="flex min-w-0 items-center gap-2">
      <DatabaseIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <h2 id="conn-{connection.id}" class="truncate font-medium">
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
        {#if href}<a class="underline-offset-4 hover:underline" {href}>{connection.name}</a
          >{:else}{connection.name}{/if}
      </h2>
    </div>
    <span class="shrink-0 text-xs text-text-secondary" data-testid="provider">
      {#if provider}{provider}{:else}<Unknown />{/if}
    </span>
  </header>

  <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
    <dt class="text-text-secondary">{m.conn_card_endpoint()}</dt>
    <dd class="min-w-0 truncate font-mono text-xs leading-5" data-testid="endpoint">
      {#if connection.host}{connection.host}{:else}<Unknown
        />{/if}{#if connection.port !== null}:{connection.port}{/if}{#if connection.database}/{connection.database}{/if}
    </dd>
    <dt class="text-text-secondary">{m.conn_card_tls()}</dt>
    <dd data-testid="tls-mode">
      {#if mode}{sslModeLabel(mode)}{:else}<Unknown />{/if}
    </dd>
  </dl>

  <div class="flex flex-wrap items-center gap-2">
    <StatusBadge kind="connection" value={connection.status} />
    <StatusBadge kind="baseline" value={connection.lifecycle_state} />
    {#if access.write === "unknown"}
      <Badge variant="outline" data-testid="privileges-unknown"
        >{m.conn_card_privileges_unknown()}</Badge
      >
    {:else if access.write === "no"}
      <Badge variant="outline" data-testid="read-only">{m.conn_card_read_only()}</Badge>
    {/if}
  </div>

  {#if blocker}
    <p class="text-sm text-text-secondary" data-testid="blocker">{blocker}</p>
  {/if}

  {#if sleepy && canWake}
    <WakeButton {workspaceId} connectionId={connection.id} onresult={(text) => (woke = text)} />
  {/if}
  {#if woke}
    <p role="status" class="text-xs text-text-secondary" data-testid="wake-result">{woke}</p>
  {/if}
</article>
