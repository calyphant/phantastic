<script lang="ts">
  // The Calyphant mark, served from `static/favicon.svg` (the same file the browser tab shows).
  // It is an image rather than inline markup because the file's clip paths carry fixed ids, and
  // the header and footer both show it. Decorative: the name always sits beside it.
  let { class: className }: { class?: string } = $props();
</script>

<img src="/favicon.svg" alt="" width="20" height="22" class={className} />
