<script lang="ts">
  import { page } from "$app/state";
  import { m } from "#paraglide/messages.js";
</script>

{#if page.status === 404}
  <h1 class="text-2xl font-semibold">{m.not_found_title()}</h1>
  <p class="mt-2 text-muted-foreground">{m.not_found_body()}</p>
{:else}
  <h1 class="text-2xl font-semibold">{page.status}</h1>
  <p class="mt-2 text-muted-foreground">{page.error?.message}</p>
{/if}
