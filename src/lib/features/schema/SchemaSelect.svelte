<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import Combobox, { type ComboboxItem } from "#lib/components/combobox/Combobox.svelte";
  import { isIdentifier } from "#lib/domain/tables/identifier.ts";
  import { m } from "#paraglide/messages.js";

  // The schema dropdown Tables, Schema and Query share (routes.md). The choice lives in
  // `?schema=`, so a link or a reload opens the same schema. A name the table routes refuse is
  // listed, so the person sees it exists, but cannot be chosen (D1).

  let {
    schemas,
    value,
    onchoose,
    requireIdentifier = true,
    class: className,
  }: {
    schemas: readonly string[];
    value: string | null;
    /** Where a choice goes. By default it replaces `?schema=` in place, keeping scroll and focus. */
    onchoose?: (schema: string) => void;
    /**
     * Refuse names the table routes refuse. On for Tables; the Schema pages read any name Postgres
     * allows, so they turn it off (Phase 5 D2).
     */
    requireIdentifier?: boolean;
    class?: string;
  } = $props();

  const items = $derived<ComboboxItem[]>(
    schemas.map((name) =>
      !requireIdentifier || isIdentifier(name)
        ? { value: name, label: name }
        : { value: name, label: name, disabled: true, hint: m.schema_select_refused() }
    )
  );

  function choose(schema: string) {
    if (onchoose) return onchoose(schema);
    const url = new URL(page.url.href);
    url.searchParams.set("schema", schema);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }
</script>

<Combobox
  {items}
  value={value ?? undefined}
  label={m.schema_select_label()}
  placeholder={m.schema_select_placeholder()}
  onValueChange={choose}
  class={className}
/>
