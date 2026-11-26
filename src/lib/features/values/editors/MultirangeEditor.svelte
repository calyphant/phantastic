<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { EditorKind } from "#lib/domain/values/editor-kind.ts";
  import { formatMultirange, parseMultirange } from "#lib/domain/values/range-text.ts";
  import { m } from "#paraglide/messages.js";
  import type { FieldContext } from "../context.ts";
  import RangeEditor from "./RangeEditor.svelte";

  // A multirange (task 35): a list of the range editor, sent as one multirange text.

  let {
    value = $bindable("{}"),
    editor,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    context,
  }: {
    value?: string;
    editor: Extract<EditorKind, { kind: "multirange" }>;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    context?: FieldContext;
  } = $props();

  const ranges = $derived(parseMultirange(value) ?? []);
  const write = (next: readonly string[]) => (value = formatMultirange(next));
</script>

<fieldset class="flex flex-col gap-2" aria-describedby={describedby} {disabled}>
  <legend class="sr-only">{label}</legend>
  {#each ranges as range, index (index)}
    {@const name = m.field_multirange_range({ index: index + 1 })}
    <div class="flex items-start gap-1.5">
      <div class="min-w-0 flex-1">
        <RangeEditor
          bind:value={() => range, (next) => write(ranges.map((r, i) => (i === index ? next : r)))}
          editor={editor.range}
          id="{id}-{index}"
          label={name}
          {invalid}
          {disabled}
          {context}
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="size-7"
        aria-label={m.field_multirange_remove({ index: index + 1 })}
        {disabled}
        onclick={() => write(ranges.filter((_, i) => i !== index))}
        ><XIcon aria-hidden="true" /></Button
      >
    </div>
  {/each}
  <Button
    type="button"
    variant="outline"
    size="sm"
    class="self-start"
    {disabled}
    onclick={() => write([...ranges, "(,)"])}
  >
    <PlusIcon aria-hidden="true" />{m.field_multirange_add()}
  </Button>
</fieldset>
