<script lang="ts">
  import type { CalendarDate } from "@internationalized/date";
  import { Calendar } from "./index.ts";

  let { value = $bindable() }: { value?: CalendarDate } = $props();
</script>

<Calendar type="single" bind:value />
<output>{value?.toString() ?? "none"}</output>
