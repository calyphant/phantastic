<script lang="ts">
  import AuthShell from "#lib/features/auth/AuthShell.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";

  // Where `/share/<token>` leaves the address bar once the token is in the page's state (D7). A
  // reload here has no token to use, so nothing is redeemed and the person is told why.
</script>

<!-- A plain title only: the shared meta tags would copy the token-bearing URL into the page. -->
<svelte:head>
  <title>{pageTitle(m.share_title())}</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthShell title={m.share_title()}>
  <p class="text-sm text-text-secondary">{m.share_missing()}</p>
</AuthShell>
