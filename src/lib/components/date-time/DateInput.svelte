<script lang="ts">
  import { toCalendarDate, type CalendarDate, type DateValue } from "@internationalized/date";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import { DateField } from "bits-ui";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Calendar } from "#lib/components/ui/calendar/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { SEGMENT, SEGMENTS_BOX } from "./segments.ts";

  // A date typed in segments (day, month, year, in the locale's order) or picked from a calendar.
  // Each segment takes digits only and cannot hold a day or month that does not exist, so a
  // letter or `31/02` never reaches the value. The value is set only once every segment is
  // filled; until then it stays `undefined`.

  let {
    value = $bindable(),
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    locale = getLocale(),
  }: {
    value?: CalendarDate;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    locale?: string;
  } = $props();

  let open = $state(false);

  function pick(next: DateValue | undefined) {
    value = next ? toCalendarDate(next) : undefined;
    open = false;
  }
</script>

<div class="flex items-center gap-1">
  <DateField.Root
    bind:value={() => value, (next) => (value = next ? toCalendarDate(next) : undefined)}
    granularity="day"
    {locale}
    {disabled}
  >
    <DateField.Label class="sr-only">{label}</DateField.Label>
    <DateField.Input
      {id}
      class={cn(SEGMENTS_BOX, "w-36")}
      aria-describedby={describedby}
      aria-invalid={invalid ? "true" : undefined}
      data-testid="date-input"
    >
      {#snippet children({ segments })}
        {#each segments as { part, value: text }, index (index)}
          <DateField.Segment {part} class={SEGMENT}>{text}</DateField.Segment>
        {/each}
      {/snippet}
    </DateField.Input>
  </DateField.Root>
  <Popover.Root bind:open>
    <Popover.Trigger {disabled}>
      {#snippet child({ props })}
        <Button {...props} variant="outline" size="icon" aria-label={m.date_picker_choose()}>
          <CalendarIcon aria-hidden="true" />
        </Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content class="w-auto p-0" align="start">
      <Calendar type="single" {value} placeholder={value} onValueChange={pick} {locale} />
    </Popover.Content>
  </Popover.Root>
</div>
