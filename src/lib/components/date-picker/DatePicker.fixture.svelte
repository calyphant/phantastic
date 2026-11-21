<script lang="ts">
  import type { CalendarDate } from "@internationalized/date";
  import DatePicker from "./DatePicker.svelte";

  let { value = $bindable(), locale = "en-US" }: { value?: CalendarDate; locale?: string } =
    $props();
</script>

<DatePicker id="apply-on" label="Apply on" bind:value {locale} />
<output>{value?.toString() ?? "none"}</output>
