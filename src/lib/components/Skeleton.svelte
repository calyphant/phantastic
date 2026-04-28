<script lang="ts">
  let {
    width = "100%",
    height = "1rem",
    rounded = "rounded-md",
    class: className = "",
  }: {
    width?: string;
    height?: string;
    rounded?: string;
    class?: string;
  } = $props();
</script>

<div
  class="animate-pulse {rounded} {className}"
  style="background: var(--surface-hover, rgba(160, 160, 160, 0.15)); width: {width}; height: {height};"
></div>