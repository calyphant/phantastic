<script lang="ts">
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "./index.ts";

  let { value = $bindable("now") }: { value?: string } = $props();
</script>

<RadioGroup.Root bind:value aria-label="Apply mode">
  {#each [["now", "Apply now"], ["migration", "Save as migration"], ["review", "Send for review"]] as [id, label] (id)}
    <div class="flex items-center gap-2">
      <RadioGroup.Item value={id} id="mode-{id}" />
      <Label for="mode-{id}">{label}</Label>
    </div>
  {/each}
</RadioGroup.Root>
<output>{value}</output>
