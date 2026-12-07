<script lang="ts">
  import Combobox, { type ComboboxItem } from "#lib/components/combobox/Combobox.svelte";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { COLUMN_TYPES, typeByName, typeShape } from "#lib/domain/schema/column-types.ts";
  import { m } from "#paraglide/messages.js";

  // The column type picker (Phase 5 task 39, D15): the catalogue constant, never a request. A type
  // whose extension is not installed is still offered, marked "Needs {extension}", since the
  // preview's `extensions_required` says the same and the person may enable it first.

  export interface TypeChoice {
    name: string;
    length: number | null;
    precision: number | null;
    scale: number | null;
    dimensions: number | null;
    array: boolean;
  }

  let {
    value = $bindable(),
    installed = null,
    extensionsHref,
    onchange,
    id,
  }: {
    value: TypeChoice;
    /** The installed extensions, when known; `null` marks every extension type. */
    installed?: ReadonlySet<string> | null;
    extensionsHref?: string;
    onchange?: () => void;
    id: string;
  } = $props();

  const items = $derived<ComboboxItem[]>(
    COLUMN_TYPES.map((entry) => {
      const needs = entry.requires_extension;
      return needs && !installed?.has(needs)
        ? {
            value: entry.name,
            label: entry.name,
            hint: m.schema_edit_type_needs({ extension: needs }),
          }
        : { value: entry.name, label: entry.name };
    })
  );
  const entry = $derived(typeByName(value.name));
  const shape = $derived(typeShape(value.name));
  const needs = $derived(
    entry?.requires_extension && !installed?.has(entry.requires_extension)
      ? entry.requires_extension
      : null
  );
  const presets = $derived(Object.entries(entry?.vector_dimension_presets ?? {}));

  function set(patch: Partial<TypeChoice>) {
    value = { ...value, ...patch };
    onchange?.();
  }
  const numberOf = (text: string): number | null => {
    const n = Number.parseInt(text, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
</script>

<div class="grid gap-3">
  <Combobox
    {items}
    {id}
    value={value.name || undefined}
    label={m.schema_edit_type_label()}
    placeholder={m.schema_edit_type_placeholder()}
    onValueChange={(name) =>
      set({ name, length: null, precision: null, scale: null, dimensions: null })}
  />
  {#if needs}
    <p class="text-xs text-text-secondary" data-testid="type-needs">
      {m.schema_edit_type_needs_link({ extension: needs })}
      {#if extensionsHref}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localised it -->
        <a
          href={`${extensionsHref}?extension=${encodeURIComponent(needs)}`}
          class="text-primary underline">{m.table_page_extension_owned_link()}</a
        >
      {/if}
    </p>
  {/if}
  {#if shape === "length"}
    <div class="grid gap-1">
      <Label for={`${id}-length`}>{m.schema_edit_type_length()}</Label>
      <Input
        id={`${id}-length`}
        type="number"
        min="1"
        value={value.length ?? ""}
        oninput={(e) => set({ length: numberOf(e.currentTarget.value) })}
      />
    </div>
  {:else if shape === "precision"}
    <div class="grid grid-cols-2 gap-2">
      <div class="grid gap-1">
        <Label for={`${id}-precision`}>{m.schema_edit_type_precision()}</Label>
        <Input
          id={`${id}-precision`}
          type="number"
          min="1"
          value={value.precision ?? ""}
          oninput={(e) => set({ precision: numberOf(e.currentTarget.value) })}
        />
      </div>
      <div class="grid gap-1">
        <Label for={`${id}-scale`}>{m.schema_edit_type_scale()}</Label>
        <Input
          id={`${id}-scale`}
          type="number"
          min="0"
          value={value.scale ?? ""}
          oninput={(e) => {
            const n = Number.parseInt(e.currentTarget.value, 10);
            set({ scale: Number.isFinite(n) && n >= 0 ? n : null });
          }}
        />
      </div>
    </div>
  {:else if shape === "dimensions"}
    <div class="grid grid-cols-2 gap-2">
      <div class="grid gap-1">
        <Label for={`${id}-preset`}>{m.schema_edit_type_preset()}</Label>
        <Select.Root
          type="single"
          value=""
          onValueChange={(name) => {
            const preset = presets.find(([key]) => key === name);
            if (preset) set({ dimensions: preset[1] });
          }}
        >
          <Select.Trigger id={`${id}-preset`}>{m.schema_edit_type_preset_none()}</Select.Trigger>
          <Select.Content>
            {#each presets as [key, dims] (key)}
              <Select.Item value={key} label={`${key} (${dims})`} />
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
      <div class="grid gap-1">
        <Label for={`${id}-dimensions`}>{m.schema_edit_type_dimensions()}</Label>
        <Input
          id={`${id}-dimensions`}
          type="number"
          min={entry?.vector_dimensions_min ?? 1}
          max={entry?.vector_dimensions_max ?? undefined}
          value={value.dimensions ?? ""}
          oninput={(e) => set({ dimensions: numberOf(e.currentTarget.value) })}
        />
      </div>
    </div>
  {/if}
  <div class="flex items-center gap-2">
    <Checkbox id={`${id}-array`} bind:checked={() => value.array, (array) => set({ array })} />
    <Label for={`${id}-array`}>{m.schema_edit_type_array()}</Label>
  </div>
</div>
