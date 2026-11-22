<!-- Verification stub for Phase 0 tasks 93 and 99, deleted once they pass. Phase 1 builds the real page. -->
<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";

  const panels = usePanelHost();
</script>

{#snippet details()}
  <p>Stub panel content.</p>
{/snippet}

<h1 class="text-2xl font-semibold">Connections</h1>
<Button
  class="mt-4"
  onclick={() => panels?.open({ id: "stub", title: "Stub details", content: details })}
>
  Open details
</Button>
