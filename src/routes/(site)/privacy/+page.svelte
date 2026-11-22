<script lang="ts">
  import { PRIVACY } from "#lib/features/site/legal/legal.ts";
  import LegalPage from "#lib/features/site/legal/LegalPage.svelte";
  import { m } from "#paraglide/messages.js";
</script>

<LegalPage docs={PRIVACY} title={m.privacy_heading()} description={m.privacy_description()} />
