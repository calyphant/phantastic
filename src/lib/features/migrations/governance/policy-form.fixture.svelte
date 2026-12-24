<script lang="ts">
  import type { GovernancePolicyReadResponse } from "#lib/api/index.ts";
  import PolicyForm from "./PolicyForm.svelte";

  // The policy form alone, as the Governance page holds it for the workspace owner.

  let props: {
    workspaceId: string;
    connectionId: string;
    read: GovernancePolicyReadResponse;
    onSaved: () => Promise<unknown>;
  } = $props();
</script>

<PolicyForm {...props} />
