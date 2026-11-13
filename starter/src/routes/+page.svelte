<script lang="ts">
  import { m } from "#paraglide/messages.js";

  // The message takes its numbers and names as parameters; the plural rule lives in the message,
  // so a language with more plural forms than English needs no code change.
  let count = $state(2);
</script>

<svelte:head>
  <title>{m.home_title()} | {m.app_name()}</title>
</svelte:head>

<h1 class="text-3xl font-semibold">{m.home_title()}</h1>
<p class="mt-3 text-muted-foreground">{m.home_lead()}</p>
<p class="mt-6">{m.home_greeting({ name: "Ada" })}</p>

<div class="mt-6 flex items-center gap-3">
  <button
    type="button"
    class="rounded-md border px-3 py-1"
    onclick={() => (count = Math.max(0, count - 1))}>−</button
  >
  <output data-testid="count">{m.home_items_count({ count })}</output>
  <button type="button" class="rounded-md border px-3 py-1" onclick={() => (count += 1)}>+</button>
</div>
