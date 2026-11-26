<script lang="ts">
  import { CalendarDate, parseDate } from "@internationalized/date";
  import DatePicker from "#lib/components/date-picker/DatePicker.svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import type { EditorKind } from "#lib/domain/values/editor-kind.ts";
  import {
    browserZone,
    offsetAt,
    offsetText,
    wallClock,
    zonedIso,
  } from "#lib/domain/values/zone.ts";
  import { m } from "#paraglide/messages.js";

  // Dates and times (task 32), over the shared DatePicker. A `timestamptz` is shown and entered as
  // the viewer's wall clock, with the zone visible, and sent with that zone's offset at that
  // moment; a `timestamp` has no zone and is the clock as typed. `datetime_precision` digits are
  // allowed after the seconds, and the field's check refuses more.

  let {
    value = $bindable(""),
    editor,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    zone = browserZone(),
  }: {
    value?: string;
    editor: Extract<EditorKind, { kind: "date" | "timestamp" | "time" }>;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** The viewer's IANA zone; the browser's by default. */
    zone?: string;
  } = $props();

  const zoned = $derived(editor.kind !== "date" && editor.zone);

  /** The value split into what the two inputs show. */
  const parts = $derived.by(() => {
    if (editor.kind === "date") return { date: value, time: "" };
    if (editor.kind === "time") return { date: "", time: value };
    if (!value) return { date: "", time: "" };
    if (editor.zone) return wallClock(value, zone) ?? { date: "", time: "" };
    const [date = "", time = ""] = value.split(/[T ]/);
    return { date, time };
  });

  let timeDraft = $state<string | null>(null);

  const calendarValue = $derived.by((): CalendarDate | undefined => {
    try {
      return parts.date ? parseDate(parts.date) : undefined;
    } catch {
      return undefined;
    }
  });

  const pad = (n: number) => String(n).padStart(2, "0");
  const dateText = (date: CalendarDate) => `${date.year}-${pad(date.month)}-${pad(date.day)}`;

  function write(date: string, time: string) {
    if (editor.kind === "date") value = date;
    else if (editor.kind === "time") value = time;
    else if (!date || !time) value = date && !time ? `${date}T00:00:00` : "";
    else if (editor.zone) value = zonedIso(date, time, zone) ?? `${date}T${time}`;
    else value = `${date}T${time}`;
  }

  function setDate(next: CalendarDate | undefined) {
    write(next ? dateText(next) : "", timeDraft ?? parts.time);
  }

  function setTime(text: string) {
    timeDraft = text;
    if (editor.kind === "time") {
      value = text;
      return;
    }
    if (/^\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text.trim()) && parts.date) {
      write(parts.date, text.trim().length === 5 ? `${text.trim()}:00` : text.trim());
    }
  }

  const offsetNow = $derived(offsetText(offsetAt(Date.now(), zone)));
  const timePlaceholder = $derived(
    editor.kind === "time" && editor.zone
      ? `05:06:07${offsetNow}`
      : editor.kind !== "date" && editor.precision > 0
        ? `05:06:07.${"1".repeat(Math.min(3, editor.precision))}`
        : "05:06:07"
  );
</script>

<div class="flex flex-wrap items-end gap-2" role="group" aria-label={label}>
  {#if editor.kind !== "time"}
    <div class="w-44">
      <DatePicker
        id="{id}-date"
        label={editor.kind === "date" ? label : `${label}: ${m.field_date()}`}
        bind:value={() => calendarValue, setDate}
        {disabled}
      />
    </div>
  {/if}
  {#if editor.kind !== "date"}
    <Input
      id={editor.kind === "time" ? id : `${id}-time`}
      value={timeDraft ?? parts.time}
      oninput={(event) => setTime(event.currentTarget.value)}
      onblur={() => (timeDraft = null)}
      class="w-40 font-mono"
      inputmode="numeric"
      autocomplete="off"
      placeholder={timePlaceholder}
      aria-label={editor.kind === "time" ? label : `${label}: ${m.field_time()}`}
      aria-describedby={describedby}
      aria-invalid={invalid ? "true" : undefined}
      {disabled}
    />
  {/if}
  {#if zoned && editor.kind === "timestamp"}
    <span class="pb-2 text-xs text-text-secondary" data-testid="field-zone"
      >{m.field_zone({ zone })}</span
    >
  {/if}
</div>
