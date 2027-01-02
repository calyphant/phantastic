<script lang="ts">
  import PuzzleIcon from "@lucide/svelte/icons/puzzle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";

  let {
    workspaceId,
    connectionId,
    requiredRole,
    restrictionMessage,
  }: {
    workspaceId: string;
    connectionId: string;
    requiredRole?: string | null;
    restrictionMessage?: string | null;
  } = $props();

  const mentionsPgStatStatements = $derived(
    (restrictionMessage ?? "").toLowerCase().includes("pg_stat_statements")
  );
</script>

<Alert.Root data-testid="monitoring-restricted-notice">
  <ShieldAlertIcon class="size-4 text-warning" aria-hidden="true" />
  <Alert.Title>{m.monitoring_restricted_title()}</Alert.Title>
  <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
    <span>
      {restrictionMessage ?? m.monitoring_restricted_title()}
      {#if requiredRole}
        (<span class="font-mono text-xs">{requiredRole}</span>)
      {/if}
    </span>
    {#if mentionsPgStatStatements}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
      <Button
        size="sm"
        variant="outline"
        href={`/w/${workspaceId}/c/${connectionId}/extensions`}
        data-testid="monitoring-extensions-link"
      >
        <PuzzleIcon class="size-3.5" aria-hidden="true" />
        {m.monitoring_open_extensions()}
      </Button>
    {/if}
  </Alert.Description>
</Alert.Root>
