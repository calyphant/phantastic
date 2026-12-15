<script lang="ts">
  import type { RewindPlanResponse } from "#lib/api/index.ts";
  import RewindPlanView from "./RewindPlanView.svelte";

  // The plan alone, from the fixture.

  let { plan }: { plan: RewindPlanResponse } = $props();
</script>

<RewindPlanView {plan} />
