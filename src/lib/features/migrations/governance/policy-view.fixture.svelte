<script lang="ts">
  import type { GovernancePolicyReadResponse } from "#lib/api/index.ts";
  import PolicyView from "./PolicyView.svelte";

  // The policy view alone, as the Governance page holds it.

  let { read }: { read: GovernancePolicyReadResponse } = $props();
</script>

<PolicyView {read} />
