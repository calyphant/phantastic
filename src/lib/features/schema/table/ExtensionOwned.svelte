<script lang="ts">
  import PuzzleIcon from "@lucide/svelte/icons/puzzle";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";

  // An extension's table takes no structural change (D8): the server refuses it, since
  // `ALTER EXTENSION UPDATE` would undo it. Security and comments stay editable.

  let {
    workspaceId,
    connectionId,
    name,
  }: { workspaceId: string; connectionId: string; name: string } = $props();

  const EXTENSIONS: RouteId = "/w/[workspaceId]/c/[connectionId]/extensions";
  const href = $derived(
    pageExists(EXTENSIONS) ? pathOf(EXTENSIONS, { workspaceId, connectionId }) : null
  );
</script>

<Alert.Root class="mb-4" data-testid="extension-owned">
  <PuzzleIcon aria-hidden="true" />
  <Alert.Description>
    <p>{m.table_page_extension_owned({ name })}</p>
    {#if href}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
      <a {href} class="text-primary underline-offset-2 hover:underline"
        >{m.table_page_extension_owned_link()}</a
      >
    {/if}
  </Alert.Description>
</Alert.Root>
