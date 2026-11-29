<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { float } from "#lib/domain/values/typing.ts";
  import { acceptOnly } from "../accept-only.ts";
  import { m } from "#paraglide/messages.js";

  // pgvector `vector(n)` and `halfvec(n)` (task 34): one number per dimension, held as the text
  // form `[1,2,3]`, which the field encodes as a JSON array of finite numbers and checks for
  // exactly `n` of them. A vector with no declared dimension can grow and shrink.

  let {
    value = $bindable(""),
    dimensions,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
  }: {
    value?: string;
    dimensions: number | null;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
  } = $props();

  const itemsOf = (text: string): string[] => {
    const inner = text.trim().replace(/^\[|\]$/g, "");
    const items = inner === "" ? [] : inner.split(",").map((part) => part.trim());
    if (dimensions === null) return items;
    return Array.from({ length: Math.max(dimensions, items.length) }, (_, i) => items[i] ?? "");
  };
  const items = $derived(itemsOf(value));

  const write = (next: string[]) => (value = `[${next.join(",")}]`);
</script>

<fieldset class="flex flex-col gap-1.5" aria-describedby={describedby} {disabled}>
  <legend class="sr-only">{label}</legend>
  <div class="flex flex-wrap gap-1.5">
    {#each items as item, index (index)}
      <div class="flex items-center gap-0.5">
        <Input
          id={index === 0 ? id : `${id}-${index}`}
          value={item}
          oninput={(event) =>
            write(items.map((v, i) => (i === index ? event.currentTarget.value.trim() : v)))}
          inputmode="decimal"
          {@attach acceptOnly(float, m.field_typing_float())}
          autocomplete="off"
          class="w-20 font-mono tabular-nums"
          aria-label={m.field_vector_value({ index: index + 1 })}
          aria-invalid={invalid ? "true" : undefined}
        />
        {#if dimensions === null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            class="size-7"
            aria-label={m.field_array_remove({ index: index + 1 })}
            onclick={() => write(items.filter((_, i) => i !== index))}
          >
            <XIcon aria-hidden="true" />
          </Button>
        {/if}
      </div>
    {/each}
  </div>
  {#if dimensions === null}
    <Button
      type="button"
      variant="outline"
      size="sm"
      class="self-start"
      onclick={() => write([...items, "0"])}
    >
      <PlusIcon aria-hidden="true" />{m.field_vector_add()}
    </Button>
  {/if}
</fieldset>
