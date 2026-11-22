<script lang="ts">
  import logo from "#lib/assets/logo.svg";

  // The Calyphant mark from `src/lib/assets`. It is an image rather than inline markup because
  // the file's clip paths carry fixed ids, and the header and footer both show it. Decorative:
  // the name always sits beside it.
  let { class: className }: { class?: string } = $props();
</script>

<img src={logo} alt="" width="20" height="22" class={className} />
