<script lang="ts">
  import MoonIcon from "@lucide/svelte/icons/moon";
  import SunIcon from "@lucide/svelte/icons/sun";
  import { toggleMode } from "mode-watcher";
  import { m } from "#paraglide/messages.js";

  // The icon follows the `.dark` class rather than script state, so the server-rendered button
  // already shows the right one before hydration.
</script>

<button
  type="button"
  onclick={toggleMode}
  aria-label={m.site_theme_toggle()}
  class="inline-flex size-8 items-center justify-center rounded-md text-text-secondary outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
>
  <SunIcon class="hidden size-4 dark:block" aria-hidden="true" />
  <MoonIcon class="size-4 dark:hidden" aria-hidden="true" />
</button>
