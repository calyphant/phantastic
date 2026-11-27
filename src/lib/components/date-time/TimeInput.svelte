<script lang="ts">
  import { Time } from "@internationalized/date";
  import ClockIcon from "@lucide/svelte/icons/clock";
  import { TimeField, type TimeValue } from "bits-ui";
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { SEGMENT, SEGMENTS_BOX } from "./segments.ts";

  // A time of day in 24-hour segments (hour, minute, second) or picked from a clock: a column of
  // hours, of minutes and of seconds. Each segment takes digits only and holds only a real time,
  // so `25:99` or a letter never reaches the value. The value is set once every segment is
  // filled; until then it stays `undefined`. Fractions of a second and a zone are not part of a
  // time of day here: the field that uses this adds them beside it.

  let {
    value = $bindable(),
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    now,
    locale = getLocale(),
  }: {
    value?: Time;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** The time "Now" picks: the viewer's wall clock in the zone the field is in. */
    now: () => Time;
    locale?: string;
  } = $props();

  let open = $state(false);
  let clock = $state<HTMLDivElement>();

  const HOURS = Array.from({ length: 24 }, (_, i) => i);
  const SIXTY = Array.from({ length: 60 }, (_, i) => i);
  const pad = (n: number) => String(n).padStart(2, "0");

  type Part = "hour" | "minute" | "second";
  const COLUMNS: { part: Part; label: () => string; items: number[] }[] = [
    { part: "hour", label: m.time_input_hours, items: HOURS },
    { part: "minute", label: m.time_input_minutes, items: SIXTY },
    { part: "second", label: m.time_input_seconds, items: SIXTY },
  ];

  /** Set one part from the clock; the others keep what they hold, or start at zero. */
  function choose(part: Part, amount: number) {
    const from = value ?? new Time(0, 0, 0);
    value = from.set({ [part]: amount });
  }

  // On opening, bring each column's chosen item into view.
  $effect(() => {
    if (!open) return;
    void tick().then(() =>
      clock
        ?.querySelectorAll<HTMLElement>("[aria-pressed='true']")
        .forEach((item) => item.scrollIntoView({ block: "center" }))
    );
  });

  const setFromField = (next: TimeValue | undefined) => {
    value = next ? new Time(next.hour, next.minute, next.second) : undefined;
  };
</script>

<div class="flex items-center gap-1">
  <TimeField.Root
    bind:value={() => value, setFromField}
    granularity="second"
    hourCycle={24}
    {locale}
    {disabled}
  >
    <TimeField.Label class="sr-only">{label}</TimeField.Label>
    <TimeField.Input
      {id}
      class={cn(SEGMENTS_BOX, "w-28")}
      aria-describedby={describedby}
      aria-invalid={invalid ? "true" : undefined}
      data-testid="time-input"
    >
      {#snippet children({ segments })}
        {#each segments as { part, value: text }, index (index)}
          <TimeField.Segment {part} class={SEGMENT}>{text}</TimeField.Segment>
        {/each}
      {/snippet}
    </TimeField.Input>
  </TimeField.Root>
  <Popover.Root bind:open>
    <Popover.Trigger {disabled}>
      {#snippet child({ props })}
        <Button {...props} variant="outline" size="icon" aria-label={m.time_input_choose()}>
          <ClockIcon aria-hidden="true" />
        </Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content class="w-auto p-2" align="start">
      <div bind:this={clock} class="flex gap-1" data-testid="clock">
        {#each COLUMNS as column (column.part)}
          <div role="group" aria-label={column.label()} class="flex flex-col">
            <span class="px-2 pb-1 text-center text-xs text-text-secondary" aria-hidden="true"
              >{column.label()}</span
            >
            <div class="flex h-48 w-14 flex-col overflow-y-auto overscroll-contain">
              {#each column.items as amount (amount)}
                {@const chosen = value?.[column.part] === amount}
                <button
                  type="button"
                  class={cn(
                    "shrink-0 rounded px-2 py-1 font-mono text-sm tabular-nums hover:bg-muted",
                    chosen && "bg-primary text-primary-foreground hover:bg-primary"
                  )}
                  aria-pressed={chosen}
                  onclick={() => choose(column.part, amount)}>{pad(amount)}</button
                >
              {/each}
            </div>
          </div>
        {/each}
      </div>
      <div class="mt-2 flex justify-between gap-2 border-t pt-2">
        <Button size="sm" variant="ghost" onclick={() => (value = now())}>
          {m.time_input_now()}
        </Button>
        <Button size="sm" onclick={() => (open = false)}>{m.time_input_done()}</Button>
      </div>
    </Popover.Content>
  </Popover.Root>
</div>
