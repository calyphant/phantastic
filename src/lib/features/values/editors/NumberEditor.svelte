<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import type { EditorKind } from "#lib/domain/values/editor-kind.ts";
  import { m } from "#paraglide/messages.js";
  import { typingRule } from "#lib/domain/values/typing.ts";
  import { acceptOnly } from "../accept-only.ts";
  import { typingHint } from "../messages.ts";

  // Numbers (task 30). Integers and `numeric` stay strings from keystroke to wire, so a 19-digit
  // `bigint` or a high-precision decimal is never rounded through a JS number; the field's check
  // holds them to the column's range, precision and scale. Floats add NaN and ±Infinity.

  let {
    value = $bindable(""),
    editor,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    compact = false,
  }: {
    value?: string;
    editor: Extract<EditorKind, { kind: "integer" | "numeric" | "float" }>;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** Sized to sit in a grid cell. */
    compact?: boolean;
  } = $props();

  const SPECIAL = [
    { value: "NaN", label: m.field_nan },
    { value: "Infinity", label: m.field_infinity },
    { value: "-Infinity", label: m.field_minus_infinity },
  ];
</script>

<div class="flex flex-wrap items-center gap-2">
  <Input
    {id}
    bind:value
    inputmode={editor.kind === "integer" ? "numeric" : "decimal"}
    {@attach acceptOnly(typingRule(editor), typingHint(editor))}
    autocomplete="off"
    spellcheck={false}
    class={compact
      ? "h-7 w-full rounded-none border-0 bg-transparent px-0 text-right font-mono text-[13px] tabular-nums shadow-none focus-visible:ring-0 dark:bg-transparent"
      : "max-w-56 font-mono tabular-nums"}
    aria-label={label}
    aria-describedby={describedby}
    aria-invalid={invalid ? "true" : undefined}
    {disabled}
  />
  {#if editor.kind === "float" && !compact}
    <div class="flex gap-1" role="group" aria-label={m.field_float_special()}>
      {#each SPECIAL as special (special.value)}
        <Button
          type="button"
          size="sm"
          variant={value === special.value ? "secondary" : "ghost"}
          aria-pressed={value === special.value}
          onclick={() => (value = special.value)}
          {disabled}>{special.label()}</Button
        >
      {/each}
    </div>
  {/if}
</div>
