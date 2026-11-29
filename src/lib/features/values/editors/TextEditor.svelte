<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import type { EditorKind } from "#lib/domain/values/editor-kind.ts";
  import { m } from "#paraglide/messages.js";
  import { typingRule } from "#lib/domain/values/typing.ts";
  import { acceptOnly } from "../accept-only.ts";
  import { typingHint } from "../messages.ts";

  // Text-like values (task 31): one line, or a text area once the text passes 200 characters; a
  // UUID with "Generate" when the column has no default of its own; addresses as text, checked
  // for their form by the field. `maxlength` is not set: a value over the limit is shown and
  // explained, never cut where the person cannot see it.

  let {
    value = $bindable(""),
    editor,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    compact = false,
    placeholder,
  }: {
    value?: string;
    editor: Extract<EditorKind, { kind: "text" | "uuid" | "address" | "sparsevec" | "unchecked" }>;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** Sized to sit in a grid cell. */
    compact?: boolean;
    placeholder?: string;
  } = $props();

  const LONG = 200;
  const long = $derived(
    !compact && editor.kind !== "uuid" && (value.length > LONG || value.includes("\n"))
  );
  const mono = $derived(editor.kind !== "text" && editor.kind !== "unchecked");
</script>

<div class="flex flex-wrap items-start gap-2">
  {#if long}
    <Textarea
      {id}
      bind:value
      rows={6}
      class="min-w-0 flex-1"
      aria-label={label}
      aria-describedby={describedby}
      aria-invalid={invalid ? "true" : undefined}
      {disabled}
      {placeholder}
    />
  {:else}
    <Input
      {id}
      bind:value
      autocomplete="off"
      spellcheck={editor.kind === "text"}
      {@attach acceptOnly(typingRule(editor), typingHint(editor))}
      class={[
        "min-w-0 flex-1",
        mono && "font-mono",
        compact &&
          "h-7 rounded-none border-0 bg-transparent px-0 text-[13px] shadow-none focus-visible:ring-0 dark:bg-transparent",
      ]}
      aria-label={label}
      aria-describedby={describedby}
      aria-invalid={invalid ? "true" : undefined}
      {disabled}
      {placeholder}
    />
  {/if}
  {#if editor.kind === "uuid" && editor.canGenerate && !compact}
    <Button
      type="button"
      variant="outline"
      size="sm"
      onclick={() => (value = crypto.randomUUID())}
      {disabled}>{m.field_uuid_generate()}</Button
    >
  {/if}
</div>
