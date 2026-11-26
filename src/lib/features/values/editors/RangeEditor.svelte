<script lang="ts">
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { encodeValue, type CellInput } from "#lib/domain/values/encode.ts";
  import type { EditorKind, EditorSpec } from "#lib/domain/values/editor-kind.ts";
  import { formatRange, parseRange, type RangeParts } from "#lib/domain/values/range-text.ts";
  import { m } from "#paraglide/messages.js";
  import type { FieldContext } from "../context.ts";
  import KindEditor from "./KindEditor.svelte";

  // A range (task 35): each bound with the bound type's editor (text for a custom range, whose
  // bound type `ColumnInfo` does not give), inclusive or exclusive, either end unbounded, or the
  // empty range. The lower bound may not be above the upper; Postgres parses the text itself.

  let {
    value = $bindable(""),
    editor,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    context,
  }: {
    value?: string;
    editor: Extract<EditorKind, { kind: "range" }>;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    context?: FieldContext;
  } = $props();

  const EMPTY_PARTS: RangeParts = {
    empty: false,
    lower: null,
    upper: null,
    lowerInclusive: true,
    upperInclusive: false,
  };
  const parts = $derived(parseRange(value) ?? EMPTY_PARTS);
  const bound = $derived<EditorSpec | null>(
    editor.bound && editor.boundType ? { editor: editor.bound, pgType: editor.boundType } : null
  );

  /** A temporal bound as read (`2026-01-01 00:00:00+00`) in the ISO form the editor takes. */
  const asIso = (text: string) => text.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");

  /**
   * An end the person made bounded but has not typed yet. Range text has no form for "bounded,
   * no value yet" (`[,5)` reads as unbounded), so the choice is held here until a value comes.
   */
  let bounded = $state({ lower: false, upper: false });

  function update(change: Partial<RangeParts>) {
    value = formatRange({ ...parts, ...change });
  }

  /** The bounds compared in their own type; `null` when they cannot be compared. */
  const order = $derived.by((): boolean | null => {
    if (parts.empty || parts.lower === null || parts.upper === null || !editor.boundType)
      return null;
    const a = encodeValue(editor.boundType, normal(parts.lower));
    const b = encodeValue(editor.boundType, normal(parts.upper));
    if (!a.ok || !b.ok) return null;
    if (typeof a.wire === "number" && typeof b.wire === "number") return a.wire <= b.wire;
    if (typeof a.wire === "string" && typeof b.wire === "string") {
      if (/^-?\d+$/.test(a.wire) && /^-?\d+$/.test(b.wire)) return BigInt(a.wire) <= BigInt(b.wire);
      if (/^-?\d*\.?\d+$/.test(a.wire) && /^-?\d*\.?\d+$/.test(b.wire)) {
        return Number(a.wire) <= Number(b.wire);
      }
      return a.wire <= b.wire;
    }
    return null;
  });

  const normal = (text: string): string =>
    bound?.editor.kind === "timestamp" ? asIso(text) : text;

  const boundValue = (which: "lower" | "upper"): CellInput => normal(parts[which] ?? "");
  /**
   * A bound typed into an end that was unbounded starts as Postgres writes ranges: the lower end
   * included and the upper excluded, since an unbounded end read back has lost its bracket.
   */
  function setBound(which: "lower" | "upper", next: CellInput) {
    const text = typeof next === "string" ? next : String(next);
    const fresh = parts[which] === null;
    update(
      which === "lower"
        ? { lower: text, ...(fresh ? { lowerInclusive: true } : {}) }
        : { upper: text, ...(fresh ? { upperInclusive: false } : {}) }
    );
  }
</script>

<fieldset class="flex flex-col gap-2" aria-describedby={describedby} {disabled}>
  <legend class="sr-only">{label}</legend>
  <div class="flex items-center gap-2">
    <Checkbox
      id="{id}-empty"
      checked={parts.empty}
      onCheckedChange={(checked) => (value = checked ? "empty" : formatRange(EMPTY_PARTS))}
      {disabled}
    />
    <Label for="{id}-empty" class="text-sm">{m.field_range_empty()}</Label>
  </div>
  {#if !parts.empty}
    {#each ["lower", "upper"] as const as which (which)}
      {@const unbounded = parts[which] === null && !bounded[which]}
      {@const inclusive = which === "lower" ? parts.lowerInclusive : parts.upperInclusive}
      {@const name = which === "lower" ? m.field_range_lower() : m.field_range_upper()}
      <div
        class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-2"
        role="group"
        aria-label={name}
      >
        <span class="w-24 text-xs font-medium text-text-secondary">{name}</span>
        <div class="min-w-0 flex-1">
          {#if !unbounded}
            {#if bound}
              <KindEditor
                spec={bound}
                bind:value={() => boundValue(which), (next) => setBound(which, next)}
                id="{id}-{which}"
                label={name}
                invalid={invalid || order === false}
                {disabled}
                {context}
              />
            {:else}
              <Input
                id="{id}-{which}"
                value={parts[which] ?? ""}
                oninput={(event) => setBound(which, event.currentTarget.value)}
                class="font-mono"
                aria-label={name}
                aria-invalid={invalid ? "true" : undefined}
              />
            {/if}
          {/if}
        </div>
        <label class="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            class="size-3.5 accent-brand"
            checked={inclusive}
            disabled={disabled || unbounded}
            onchange={(event) =>
              update(
                which === "lower"
                  ? { lowerInclusive: event.currentTarget.checked }
                  : { upperInclusive: event.currentTarget.checked }
              )}
          />{m.field_range_inclusive()}
        </label>
        <label class="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            class="size-3.5 accent-brand"
            checked={unbounded}
            {disabled}
            onchange={(event) => {
              const off = event.currentTarget.checked;
              bounded = { ...bounded, [which]: !off };
              if (off) update({ [which]: null });
            }}
          />{m.field_range_unbounded()}
        </label>
      </div>
    {/each}
    {#if order === false}
      <p role="alert" class="text-xs text-destructive" data-testid="range-order">
        {m.field_range_order()}
      </p>
    {/if}
  {/if}
</fieldset>
