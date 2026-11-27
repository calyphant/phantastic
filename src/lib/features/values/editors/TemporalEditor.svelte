<script lang="ts">
  import { CalendarDate, parseDate, Time } from "@internationalized/date";
  import DateInput from "#lib/components/date-time/DateInput.svelte";
  import TimeInput from "#lib/components/date-time/TimeInput.svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import type { EditorKind } from "#lib/domain/values/editor-kind.ts";
  import { fraction as fractionRule, utcOffset } from "#lib/domain/values/typing.ts";
  import {
    browserZone,
    offsetAt,
    offsetText,
    wallClock,
    zonedIso,
  } from "#lib/domain/values/zone.ts";
  import { m } from "#paraglide/messages.js";
  import { acceptOnly } from "../accept-only.ts";

  // Dates and times (task 32): a date in segments with a calendar, a time in 24-hour segments
  // with a clock. Segments take digits only and hold only real dates and times, so a letter,
  // `31/02` or `25:99` never becomes the value. Fractions of a second have their own digits box,
  // no longer than the column's `datetime_precision`. A `timestamptz` is shown and entered as the
  // viewer's wall clock, with the zone named, and sent with that zone's offset at that moment; a
  // `timestamp` has no zone and is the clock as entered; a `timetz` carries its own offset, which
  // starts at the viewer's current one.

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

  const CLOCK = /^(\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d+))?(.*)$/;
  const OFFSET = /^[+-]\d{2}(?::\d{2})?$/;
  const pad = (n: number) => String(n).padStart(2, "0");

  /** The value in its parts: the date, the time of day, its fraction digits and a `timetz` offset. */
  const parts = $derived.by(() => {
    const empty = { date: "", clock: "" };
    const wall =
      editor.kind === "timestamp" && editor.zone && value ? wallClock(value, zone) : null;
    const split =
      editor.kind === "date"
        ? { date: value, clock: "" }
        : editor.kind === "time"
          ? { date: "", clock: value }
          : !value
            ? empty
            : editor.zone
              ? wall
                ? { date: wall.date, clock: wall.time }
                : empty
              : (() => {
                  const [date = "", clock = ""] = value.split(/[T ]/);
                  return { date, clock };
                })();
    const clock = CLOCK.exec(split.clock.trim());
    return {
      date: split.date,
      time: clock ? { h: clock[1], m: clock[2], s: clock[3] ?? "00" } : null,
      fraction: clock?.[4] ?? "",
      offset: clock?.[5] ?? "",
    };
  });

  const readDate = $derived.by((): CalendarDate | undefined => {
    try {
      return parts.date ? parseDate(parts.date) : undefined;
    } catch {
      return undefined;
    }
  });
  // 24:00:00, which `time` and `timetz` hold and a `Time` cannot: it would clamp to 23:00:00.
  const endOfDay = $derived(
    editor.kind === "time" &&
      parts.time?.h === "24" &&
      parts.time.m === "00" &&
      parts.time.s === "00" &&
      !/[1-9]/.test(parts.fraction)
  );
  const readTime = $derived(
    parts.time && !endOfDay
      ? new Time(Number(parts.time.h), Number(parts.time.m), Number(parts.time.s))
      : undefined
  );

  // What the inputs last gave, handed back to them as is while the value is still the one written
  // from it. The segmented date gives a value at each digit of the year (2, 20, 202, 2026), and
  // reading that back through the zone would rewrite the segments under the person's fingers.
  let held = $state<{
    written: string;
    date: CalendarDate | undefined;
    time: Time | undefined;
  } | null>(null);
  const own = $derived(held !== null && held.written === value ? held : null);
  const date = $derived(own ? own.date : readDate);
  const time = $derived(own ? own.time : readTime);

  const offsetNow = $derived(offsetText(offsetAt(Date.now(), zone)));
  // While an offset or fraction is half typed it is held here, not written.
  let offsetDraft = $state<string | null>(null);
  const offset = $derived(offsetDraft ?? (parts.offset || offsetNow));

  const clockText = (t: Time, digits: string) =>
    `${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}${digits ? `.${digits}` : ""}`;

  // The segmented inputs report "no value" on every keystroke until each segment is filled.
  // Writing that would turn an untouched field into an empty one (and so reset the segments
  // being typed), so only a real change is written.
  function put(next: string, from: { date: CalendarDate | undefined; time: Time | undefined }) {
    held = { written: next, ...from };
    if (next !== value) value = next;
  }

  /** Write the value from its parts; a missing date or time leaves it empty, never guessed. */
  function write(next: {
    date?: CalendarDate;
    time?: Time;
    fraction?: string;
    offset?: string;
    endOfDay?: boolean;
  }) {
    const d = "date" in next ? next.date : date;
    const t = "time" in next ? next.time : time;
    const digits = next.fraction ?? parts.fraction;
    const dateText = d ? d.toString() : "";
    if (editor.kind === "date") {
      put(dateText, { date: d, time: undefined });
      return;
    }
    if (editor.kind === "time") {
      const zoneText = editor.zone ? (next.offset ?? offset) : "";
      // The end of the day has no fraction: 24:00:00.5 is past it.
      const atEnd = next.endOfDay ?? ("time" in next ? false : endOfDay);
      if (atEnd) {
        put(`24:00:00${zoneText}`, { date: undefined, time: undefined });
        return;
      }
      put(t ? `${clockText(t, digits)}${zoneText}` : "", { date: undefined, time: t });
      return;
    }
    // A timestamp needs both: a date chosen first starts the time at midnight, shown in the
    // time field, so nothing is filled in that the person cannot see.
    const at = t ?? (d ? new Time(0, 0, 0) : undefined);
    if (!d || !at) {
      put("", { date: d, time: t });
      return;
    }
    const clock = clockText(at, digits);
    put(
      editor.zone
        ? (zonedIso(dateText, clock, zone) ?? `${dateText}T${clock}`)
        : `${dateText}T${clock}`,
      { date: d, time: at }
    );
  }

  /** "Now" on the clock: the wall time in the field's zone. */
  function now(): Time {
    const wall = wallClock(new Date().toISOString(), zone);
    const [h = 0, mi = 0, s = 0] = (wall?.time ?? "00:00:00")
      .split(":")
      .map((p) => Math.trunc(Number(p)));
    return new Time(h, mi, s);
  }
</script>

<div class="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
  {#if editor.kind !== "time"}
    <DateInput
      id={editor.kind === "date" ? id : `${id}-date`}
      label={editor.kind === "date" ? label : `${label}: ${m.field_date()}`}
      bind:value={() => date, (next) => write({ date: next })}
      {describedby}
      {invalid}
      {disabled}
    />
  {/if}
  {#if editor.kind !== "date"}
    <TimeInput
      id={editor.kind === "time" ? id : `${id}-time`}
      label={editor.kind === "time" ? label : `${label}: ${m.field_time()}`}
      bind:value={() => time, (next) => write({ time: next })}
      bind:endOfDay={() => endOfDay, (on) => on && write({ endOfDay: true })}
      allowEndOfDay={editor.kind === "time"}
      {now}
      {describedby}
      {invalid}
      {disabled}
    />
    {#if editor.precision > 0}
      <span class="flex items-center gap-0.5">
        <span aria-hidden="true" class="font-mono text-text-muted">.</span>
        <Input
          id="{id}-fraction"
          value={parts.fraction}
          oninput={(event) => write({ fraction: event.currentTarget.value })}
          {@attach acceptOnly(
            fractionRule(editor.precision),
            m.field_typing_fraction({ precision: editor.precision })
          )}
          inputmode="numeric"
          autocomplete="off"
          maxlength={editor.precision}
          placeholder={"0".repeat(Math.min(3, editor.precision))}
          class="font-mono tabular-nums"
          style="width: calc({editor.precision}ch + 1.5rem)"
          aria-label={`${label}: ${m.field_fraction()}`}
          aria-invalid={invalid ? "true" : undefined}
          disabled={disabled || !time || endOfDay}
          data-testid="field-fraction"
        />
      </span>
    {/if}
  {/if}
  {#if editor.kind === "time" && editor.zone}
    <Input
      id="{id}-offset"
      value={offset}
      oninput={(event) => {
        const text = event.currentTarget.value;
        offsetDraft = text;
        if (OFFSET.test(text)) write({ offset: text.length === 3 ? `${text}:00` : text });
      }}
      onblur={() => (offsetDraft = null)}
      {@attach acceptOnly(utcOffset, m.field_typing_offset())}
      inputmode="numeric"
      autocomplete="off"
      class="w-20 font-mono tabular-nums"
      aria-label={`${label}: ${m.field_offset()}`}
      aria-invalid={invalid ? "true" : undefined}
      {disabled}
    />
  {/if}
  {#if editor.kind === "timestamp" && editor.zone}
    <span class="text-xs text-text-secondary" data-testid="field-zone"
      >{m.field_zone({ zone })}</span
    >
  {/if}
</div>
