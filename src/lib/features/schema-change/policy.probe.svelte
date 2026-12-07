<script lang="ts">
  import { workspace } from "#lib/api/index.ts";
  import { governancePolicy } from "./policy.svelte.ts";

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();
  const policy = governancePolicy(
    () => workspace(workspaceId),
    () => connectionId
  );
  const shown = $derived(
    policy.current === undefined
      ? "loading"
      : policy.current === null
        ? "unread"
        : policy.current.review_required_risk_levels.join(",")
  );
</script>

<output data-testid="policy">{shown}</output>
