<!-- Keep a page component here so SvelteKit preserves this legacy URL while +page.ts performs the canonical 308 redirect. -->
<script lang="ts">
  import { page } from "$app/stores";

  const slug = $derived($page.params.workspaceSlug);
  const connId = $derived($page.params.connectionId);
  const tableName = $derived($page.params.tableName);
  const canonicalHref = $derived(`/w/${slug}/connections/${connId}/tables/${tableName}`);
</script>

<svelte:head>
  <title>Redirecting to table editor…</title>
</svelte:head>

<p>
  Redirecting to the canonical table editor. If you are not redirected,
  <a href={canonicalHref}>open {tableName}</a>.
</p>
