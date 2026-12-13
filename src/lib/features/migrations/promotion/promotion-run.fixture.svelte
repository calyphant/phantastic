<script lang="ts">
  import type { PromotionRunResponse } from "#lib/api/index.ts";
  import PromotionRun from "./PromotionRun.svelte";

  // One promotion run's wizard alone.

  let { run }: { run: PromotionRunResponse } = $props();
</script>

<PromotionRun {run} />
