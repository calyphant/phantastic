<script lang="ts">
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { CellInput } from "#lib/domain/values/encode.ts";
  import type { EditorSpec } from "#lib/domain/values/editor-kind.ts";
  import { m } from "#paraglide/messages.js";
  import type { FieldContext } from "../context.ts";
  import { blankFor } from "./defaults.ts";
  import KindEditor from "./KindEditor.svelte";
  import Self from "./ArrayEditor.svelte";

  // Arrays (task 34): a list of the element's editor, nested for more dimensions. Items are added,
  // removed and moved with buttons or Alt with the arrows; an item can be NULL. Each item is
  // checked as the element by the field (`checkField`).

  let {
    value = $bindable([]),
    element,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    context,
  }: {
    value?: readonly CellInput[];
    element: EditorSpec;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    context?: FieldContext;
  } = $props();

  const set = (index: number, next: CellInput) =>
    (value = value.map((item, i) => (i === index ? next : item)));

  function move(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    [next[index], next[to]] = [next[to], next[index]];
    value = next;
    // Focus follows the item, so a run of Alt+Arrow keeps moving the same one.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-array-item="${id}:${to}"] [data-move]`)?.focus()
    );
  }

  function onkeydown(event: KeyboardEvent, index: number) {
    if (!event.altKey) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      move(index, event.key === "ArrowUp" ? -1 : 1);
    }
  }
</script>

<fieldset
  class="flex flex-col gap-1.5"
  aria-describedby={describedby}
  {disabled}
  data-testid="array-editor"
>
  <legend class="sr-only">{label}</legend>
  {#if value.length === 0}
    <p class="text-xs text-text-secondary">{m.field_array_empty()}</p>
  {/if}
  <ol class="flex flex-col gap-1.5">
    {#each value as entry, index (index)}
      {@const name = m.field_array_item({ index: index + 1 })}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Alt+Arrow moves the item; the buttons do the same) -->
      <li
        class="flex flex-wrap items-start gap-1.5 rounded-md border p-1.5"
        data-array-item="{id}:{index}"
        onkeydown={(event) => onkeydown(event, index)}
      >
        <div class="min-w-0 flex-1">
          {#if entry === null}
            <span class="text-xs tracking-wide text-text-muted uppercase">NULL</span>
          {:else if Array.isArray(entry)}
            <Self
              bind:value={() => entry as readonly CellInput[], (next) => set(index, next)}
              {element}
              id="{id}-{index}"
              label={name}
              {invalid}
              {disabled}
              {context}
            />
          {:else}
            <KindEditor
              spec={element}
              bind:value={() => value[index], (next) => set(index, next)}
              id="{id}-{index}"
              label={name}
              {invalid}
              {disabled}
              {context}
            />
          {/if}
        </div>
        <div class="flex items-center gap-0.5">
          <label class="flex items-center gap-1 px-1 text-xs text-text-secondary">
            <input
              type="checkbox"
              class="size-3.5 accent-brand"
              checked={entry === null}
              onchange={(event) =>
                set(index, event.currentTarget.checked ? null : blankFor(element.editor))}
              aria-label={m.field_array_null({ index: index + 1 })}
              {disabled}
            />NULL
          </label>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-7"
            data-move
            aria-label={m.field_array_up({ index: index + 1 })}
            aria-keyshortcuts="Alt+ArrowUp"
            disabled={disabled || index === 0}
            onclick={() => move(index, -1)}><ArrowUpIcon aria-hidden="true" /></Button
          >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-7"
            aria-label={m.field_array_down({ index: index + 1 })}
            aria-keyshortcuts="Alt+ArrowDown"
            disabled={disabled || index === value.length - 1}
            onclick={() => move(index, 1)}><ArrowDownIcon aria-hidden="true" /></Button
          >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-7"
            aria-label={m.field_array_remove({ index: index + 1 })}
            {disabled}
            onclick={() => (value = value.filter((_, i) => i !== index))}
            ><XIcon aria-hidden="true" /></Button
          >
        </div>
      </li>
    {/each}
  </ol>
  <div class="flex gap-1.5">
    <Button
      type="button"
      variant="outline"
      size="sm"
      {disabled}
      onclick={() => (value = [...value, blankFor(element.editor)])}
    >
      <PlusIcon aria-hidden="true" />{m.field_array_add()}
    </Button>
    <Button
      type="button"
      variant="ghost"
      size="sm"
      {disabled}
      onclick={() => (value = [...value, []])}
    >
      {m.field_array_add_list()}
    </Button>
  </div>
</fieldset>
