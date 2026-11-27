<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { m } from "#paraglide/messages.js";
  import { decimal, wholeNumber } from "#lib/domain/values/typing.ts";
  import { acceptOnly } from "../accept-only.ts";

  // `interval` (task 32): amounts for each unit, sent as an ISO 8601 duration. Months stay months
  // and days stay days: Postgres keeps them apart, since a month has no fixed number of days.
  // Each amount may be negative, as Postgres allows (`P-1DT-2H`).

  let {
    value = $bindable(""),
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
  }: {
    value?: string;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
  } = $props();

  const UNITS = [
    { key: "years", label: m.field_interval_years, part: "date", suffix: "Y" },
    { key: "months", label: m.field_interval_months, part: "date", suffix: "M" },
    { key: "days", label: m.field_interval_days, part: "date", suffix: "D" },
    { key: "hours", label: m.field_interval_hours, part: "time", suffix: "H" },
    { key: "minutes", label: m.field_interval_minutes, part: "time", suffix: "M" },
    { key: "seconds", label: m.field_interval_seconds, part: "time", suffix: "S" },
  ] as const;
  type Unit = (typeof UNITS)[number]["key"];

  /** An ISO duration as amounts; a whole negative (`-P1D`) negates every part. */
  function amountsOf(text: string): Record<Unit, string> {
    const empty = { years: "", months: "", days: "", hours: "", minutes: "", seconds: "" };
    const match =
      /^(-)?P(?:(-?\d+)Y)?(?:(-?\d+)M)?(?:(-?\d+)W)?(?:(-?\d+)D)?(?:T(?:(-?\d+)H)?(?:(-?\d+)M)?(?:(-?\d+(?:\.\d+)?)S)?)?$/i.exec(
        text.trim()
      );
    if (!match) return empty;
    const [, sign, y, mo, w, d, h, mi, s] = match;
    const flip = (part: string | undefined) =>
      part === undefined ? "" : sign ? String(-Number(part)) : part;
    const days = w !== undefined ? String(Number(w) * 7 + Number(d ?? 0)) : d;
    return {
      years: flip(y),
      months: flip(mo),
      days: flip(days),
      hours: flip(h),
      minutes: flip(mi),
      seconds: flip(s),
    };
  }

  let drafts = $state<Record<Unit, string> | null>(null);
  const amounts = $derived(drafts ?? amountsOf(value));

  function set(unit: Unit, text: string) {
    const next = { ...amounts, [unit]: text.trim() };
    drafts = next;
    const part = (kind: "date" | "time") =>
      UNITS.filter((u) => u.part === kind && next[u.key] !== "" && Number(next[u.key]) !== 0)
        .map((u) => `${next[u.key]}${u.suffix}`)
        .join("");
    const date = part("date");
    const time = part("time");
    value = date || time ? `P${date}${time ? `T${time}` : ""}` : "PT0S";
  }
</script>

<fieldset class="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-describedby={describedby} {disabled}>
  <legend class="sr-only">{label}</legend>
  {#each UNITS as unit (unit.key)}
    <div class="flex flex-col gap-1">
      <Label for="{id}-{unit.key}" class="text-xs text-text-secondary">{unit.label()}</Label>
      <Input
        id="{id}-{unit.key}"
        value={amounts[unit.key]}
        oninput={(event) => set(unit.key, event.currentTarget.value)}
        onblur={() => (drafts = null)}
        inputmode={unit.key === "seconds" ? "decimal" : "numeric"}
        {@attach unit.key === "seconds"
          ? acceptOnly(decimal(null, 6), m.field_typing_interval_seconds())
          : acceptOnly(wholeNumber, m.field_typing_interval_whole())}
        autocomplete="off"
        class="font-mono tabular-nums"
        aria-invalid={invalid ? "true" : undefined}
      />
    </div>
  {/each}
</fieldset>
