<!-- src/lib/components/ui/BackLink.svelte -->
<script lang="ts">
  interface Props {
    href: string;
    label: string;
  }

  let { href, label }: Props = $props();
</script>

<a {href} class="back-link" data-sveltekit-preload-data="hover">
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"
    ><path
      d="M9 2.5L4.5 7 9 11.5"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    /></svg
  >
  {label}
</a>

<style>
  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    margin-bottom: 1rem;
    width: fit-content;
  }

  .back-link:hover {
    color: var(--brand);
  }
</style>
