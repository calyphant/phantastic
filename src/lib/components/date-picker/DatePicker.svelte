<script lang="ts" module>
  import { CalendarDate } from "@internationalized/date";

  // A fixed sample date for the placeholder and the error, in the viewer's own format.
  const SAMPLE = new CalendarDate(2026, 3, 18);
</script>

<script lang="ts">
  import { toCalendarDate, type DateValue } from "@internationalized/date";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Calendar } from "#lib/components/ui/calendar/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { formatLocalDate, parseLocalDate } from "./local-date.ts";

  let {
    value = $bindable(),
    label,
    id,
    locale = getLocale(),
    disabled = false,
  }: {
    /** The chosen date, or `undefined` when there is none. It is never an empty string. */
    value?: CalendarDate;
    label: string;
    id: string;
    /** Defaults to the Paraglide locale, which is how the date is shown and read. */
    locale?: string;
    disabled?: boolean;
  } = $props();

  // `value` is the single source of truth. `draft` holds text only while the person is typing,
  // so clearing and then choosing the same date again always shows it (archive entry
  // `native-datetime-clear-reselect-desync.md`).
  let draft = $state<string | null>(null);
  let open = $state(false);
  // The last date held, so after a clear the calendar reopens on that month, not today's.
  let lastHeld = $state<CalendarDate | undefined>(value);
  $effect.pre(() => {
    if (value) lastHeld = value;
  });

  const shown = $derived(draft ?? (value ? formatLocalDate(value, locale) : ""));
  const invalid = $derived(draft !== null && draft.trim() !== "" && !parseLocalDate(draft, locale));
  const errorId = $derived(`${id}-error`);
  const example = $derived(formatLocalDate(SAMPLE, locale));

  function commit() {
    if (draft === null) return;
    if (draft.trim() === "") {
      value = undefined;
      draft = null;
      return;
    }
    const parsed = parseLocalDate(draft, locale);
    // Invalid text stays in the field with its error, and `value` keeps the last good date.
    if (parsed) {
      value = parsed;
      draft = null;
    }
  }

  function clear() {
    value = undefined;
    draft = null;
  }

  function pick(next: DateValue | undefined) {
    value = next ? toCalendarDate(next) : undefined;
    draft = null;
    open = false;
  }
</script>

<div class="flex items-center gap-1">
  <Input
    {id}
    {disabled}
    value={shown}
    aria-label={label}
    aria-invalid={invalid || undefined}
    aria-describedby={invalid ? errorId : undefined}
    placeholder={example}
    oninput={(event) => (draft = event.currentTarget.value)}
    onblur={commit}
    onkeydown={(event) => {
      if (event.key === "Enter" && !event.isComposing) commit();
    }}
  />
  {#if value}
    <Button
      variant="ghost"
      size="icon"
      {disabled}
      aria-label={m.date_picker_clear()}
      onclick={clear}
    >
      <XIcon aria-hidden="true" />
    </Button>
  {/if}
  <Popover.Root bind:open>
    <Popover.Trigger {disabled}>
      {#snippet child({ props })}
        <Button {...props} variant="outline" size="icon" aria-label={m.date_picker_choose()}>
          <CalendarIcon aria-hidden="true" />
        </Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content class="w-auto p-0" align="end">
      <Calendar
        type="single"
        {value}
        placeholder={value ?? lastHeld}
        onValueChange={pick}
        {locale}
      />
    </Popover.Content>
  </Popover.Root>
</div>
{#if invalid}
  <p id={errorId} class="mt-1 text-sm text-destructive">
    {m.date_picker_invalid({ example })}
  </p>
{/if}
