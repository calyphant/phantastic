<!-- src/lib/components/TemporalField.svelte -->
<!-- Picker-only temporal editor: calendar day buttons + shadcn Select dropdowns.
  No keyboard text entry anywhere — every value is produced by the structured
  picker, so the stored string always matches the backend format. NULL is an
  explicit empty state; any picker interaction after NULL writes a fresh value. -->
<script lang="ts">
  import Button from "#lib/components/ui/button/button.svelte";
  import SearchSelect from "#lib/components/SearchSelect.svelte";
  import type { TableCellValue } from "#lib/api/index.ts";
  import {
    daysInMonth,
    firstWeekday,
    formatTemporalParts,
    monthName,
    nowParts,
    pad2,
    parseTemporalParts,
    yearOptions,
    type TemporalKind,
    type TemporalParts,
  } from "#lib/utils/temporal-columns.ts";

  interface Props {
    kind: TemporalKind;
    // TableCellValue so parents can bind row fields directly; only strings are
    // read, and only backend-format strings (or "" for NULL) are written back.
    value: TableCellValue;
    id: string;
    describedby?: string;
  }

  let { kind, value = $bindable(), id, describedby }: Props = $props();

  const today = new Date();
  const years = yearOptions(today.getFullYear());

  const textValue = $derived(typeof value === "string" ? value : "");

  // One-time init from the incoming prop (reading $props directly here is
  // fine — only $derived reads warn). After mount, `parts` is owned solely by
  // picker commits + the external-change effect below.
  const initialText = typeof value === "string" ? value : "";
  const initial = parseTemporalParts(initialText);

  // Explicit selection state. `null` renders as NULL. Only re-parsed when the
  // parent hands us a different external value (row switch) — never derived
  // continuously — so clear-then-reselect always produces a fresh write.
  let parts = $state<TemporalParts | null>(initial);
  let lastWritten = $state<string>(initialText);
  let viewYear = $state(initial?.year ?? today.getFullYear());
  let viewMonth = $state(initial?.month ?? today.getMonth() + 1);

  $effect(() => {
    if (textValue !== lastWritten) {
      parts = parseTemporalParts(textValue);
      lastWritten = textValue;
      if (parts) {
        viewYear = parts.year;
        viewMonth = parts.month;
      }
    }
  });

  const needsDate = $derived(kind === "date" || kind === "timestamp" || kind === "timestamptz");
  const needsTime = $derived(kind !== "date");

  const displayText = $derived.by(() => {
    if (!parts) return "NULL";
    const d = `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
    if (kind === "date") return d;
    return `${d} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
  });

  const sendsText = $derived(textValue.trim() !== "" ? textValue : "NULL");

  function commit(next: TemporalParts | null) {
    parts = next;
    const s = next ? formatTemporalParts(kind, next) : "";
    lastWritten = s;
    value = s;
  }

  function baseParts(): TemporalParts {
    if (parts) return { ...parts };
    const day = Math.min(today.getDate(), daysInMonth(viewYear, viewMonth));
    return { year: viewYear, month: viewMonth, day, hour: 0, minute: 0, second: 0 };
  }

  function pickDay(day: number) {
    const p = baseParts();
    p.year = viewYear;
    p.month = viewMonth;
    p.day = day;
    commit(p);
  }

  function setNow() {
    const n = nowParts();
    if (kind === "date") {
      const p = baseParts();
      p.year = n.year;
      p.month = n.month;
      p.day = n.day;
      viewYear = n.year;
      viewMonth = n.month;
      commit(p);
    } else if (!needsDate) {
      const p = baseParts();
      p.hour = n.hour;
      p.minute = n.minute;
      p.second = n.second;
      commit(p);
    } else {
      viewYear = n.year;
      viewMonth = n.month;
      commit(n);
    }
  }

  function clear() {
    commit(null);
  }

  function setMonth(v: string) {
    const mo = Number(v);
    if (!mo) return;
    viewMonth = mo;
    if (parts && needsDate) {
      const p = { ...parts };
      p.month = mo;
      p.day = Math.min(p.day, daysInMonth(p.year, mo));
      commit(p);
    }
  }

  function setYear(v: string) {
    const y = Number(v);
    if (!y) return;
    viewYear = y;
    if (parts && needsDate) {
      const p = { ...parts };
      p.year = y;
      p.day = Math.min(p.day, daysInMonth(y, p.month));
      commit(p);
    }
  }

  function setTimeUnit(unit: "hour" | "minute" | "second", v: string) {
    if (v === "" || v == null) return;
    const p = baseParts();
    p[unit] = Number(v);
    commit(p);
  }

  const hours = Array.from({ length: 24 }, (_, i) => pad2(i));
  const sixties = Array.from({ length: 60 }, (_, i) => pad2(i));
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  const leadingBlanks = $derived(firstWeekday(viewYear, viewMonth));
  const days = $derived(daysInMonth(viewYear, viewMonth));
  const selectedDay = $derived(parts && needsDate ? parts.day : null);
</script>

<div
  class="temporal-field"
  role="group"
  aria-label="Structured date and time picker"
  aria-describedby={describedby}
>
  <div {id} class="temporal-display mono" data-null={!parts} aria-live="polite">
    {displayText}
  </div>

  {#if needsDate}
    <div class="temporal-cal">
      <div class="temporal-cal__nav">
        <SearchSelect
          options={months.map((m) => ({ value: String(m), label: monthName(m) }))}
          value={String(viewMonth)}
          placeholder="Month"
          ariaLabel="Month"
          id={id ? `${id}-month` : undefined}
          visibleValue={String(today.getMonth() + 1)}
          onselect={setMonth}
        />
        <SearchSelect
          options={years.map((y) => ({ value: String(y), label: String(y) }))}
          value={String(viewYear)}
          placeholder="Year"
          ariaLabel="Year"
          id={id ? `${id}-year` : undefined}
          visibleValue={String(today.getFullYear())}
          onselect={setYear}
        />
      </div>
      <div class="temporal-grid" role="grid" aria-label={`${monthName(viewMonth)} ${viewYear}`}>
        {#each weekdays as w (w)}
          <span class="temporal-grid__dow">{w}</span>
        {/each}
        {#each { length: leadingBlanks } as _, i (i)}
          <span class="temporal-grid__blank"></span>
        {/each}
        {#each { length: days } as _, i (i)}
          {@const d = i + 1}
          <button
            type="button"
            class="temporal-day"
            class:temporal-day--selected={selectedDay === d}
            aria-pressed={selectedDay === d}
            aria-label={`${d} ${monthName(viewMonth)} ${viewYear}`}
            onclick={() => pickDay(d)}
          >
            {d}
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if needsTime}
    <div class="temporal-time">
      <span class="temporal-time__label" id={`${id}-time-label`}>Time</span>
      <div class="temporal-time__selects" role="group" aria-labelledby={`${id}-time-label`}>
        <SearchSelect
          options={hours.map((h) => ({ value: h, label: h }))}
          value={parts ? pad2(parts.hour) : ""}
          placeholder="HH"
          ariaLabel="Hour"
          id={id ? `${id}-hour` : undefined}
          visibleValue={pad2(today.getHours())}
          onselect={(v) => setTimeUnit("hour", v)}
        />
        <span class="temporal-time__sep">:</span>
        <SearchSelect
          options={sixties.map((m) => ({ value: m, label: m }))}
          value={parts ? pad2(parts.minute) : ""}
          placeholder="MM"
          ariaLabel="Minute"
          id={id ? `${id}-minute` : undefined}
          visibleValue={pad2(today.getMinutes())}
          onselect={(v) => setTimeUnit("minute", v)}
        />
        <span class="temporal-time__sep">:</span>
        <SearchSelect
          options={sixties.map((s) => ({ value: s, label: s }))}
          value={parts ? pad2(parts.second) : ""}
          placeholder="SS"
          ariaLabel="Second"
          id={id ? `${id}-second` : undefined}
          visibleValue={pad2(today.getSeconds())}
          onselect={(v) => setTimeUnit("second", v)}
        />
      </div>
    </div>
  {/if}

  <div class="temporal-actions">
    <Button variant="outline" size="xs" onclick={setNow}>{kind === "date" ? "Today" : "Now"}</Button
    >
    <Button variant="ghost" size="xs" onclick={clear}>NULL</Button>
  </div>
  <p class="temporal-sends mono">Sends: {sendsText}</p>
</div>

<style>
  .temporal-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .temporal-display {
    padding: 0.4375rem 0.625rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .temporal-display[data-null="true"] {
    color: var(--text-muted);
    font-style: italic;
  }

  .temporal-cal {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .temporal-cal__nav {
    display: flex;
    gap: 6px;
  }

  .temporal-grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 2px;
  }
  .temporal-grid__dow {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    text-align: center;
    padding: 4px 0;
  }
  .temporal-grid__blank {
    min-height: 28px;
  }
  .temporal-day {
    min-height: 28px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    background: none;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    cursor: pointer;
    transition: all 0.1s;
  }
  .temporal-day:hover {
    border-color: var(--brand);
    color: var(--brand);
    background: var(--brand-subtle);
  }
  .temporal-day--selected {
    background: var(--brand);
    border-color: var(--brand);
    color: #fff;
    font-weight: 700;
  }
  .temporal-day--selected:hover {
    background: var(--brand-hover);
    color: #fff;
  }

  .temporal-time {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .temporal-time__label {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .temporal-time__selects {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .temporal-time__sep {
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .temporal-actions {
    display: flex;
    gap: 6px;
  }

  .temporal-sends {
    margin: 0;
    font-size: 0.6875rem;
    color: var(--text-muted);
    line-height: 1.35;
    overflow-wrap: anywhere;
  }
</style>
