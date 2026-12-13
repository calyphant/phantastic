<script lang="ts">
  import type { RollbackSimulationResponse } from "#lib/api/index.ts";
  import SimulationView from "./SimulationView.svelte";

  // The simulation alone, from the fixture.

  let { simulation }: { simulation: RollbackSimulationResponse } = $props();
</script>

<SimulationView {simulation} />
