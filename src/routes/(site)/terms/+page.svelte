<script lang="ts">
  import { TERMS } from "#lib/features/site/legal/legal.ts";
  import LegalPage from "#lib/features/site/legal/LegalPage.svelte";
  import { m } from "#paraglide/messages.js";
</script>

<LegalPage docs={TERMS} title={m.terms_heading()} description={m.terms_description()} />
