<script lang="ts">
  import SparkleLockIcon from "@lucide/svelte/icons/lock";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { RequiredMonitoringPlan } from "#lib/api/index.ts";
  import { m } from "#paraglide/messages.js";

  let {
    workspaceId,
    requiredPlan,
  }: {
    workspaceId: string;
    requiredPlan: RequiredMonitoringPlan | null;
  } = $props();
</script>

<Alert.Root data-testid="monitoring-plan-gate">
  <SparkleLockIcon class="size-4" aria-hidden="true" />
  <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
    <span>
      {requiredPlan === "team" ? m.monitoring_upgrade_team() : m.monitoring_upgrade_business()}
    </span>
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
    <Button size="sm" variant="outline" href={`/w/${workspaceId}/settings/billing`}>
      {m.settings_billing()}
    </Button>
  </Alert.Description>
</Alert.Root>
