<script lang="ts">
  // The mark: three rising strokes in a rounded square, drawn in the brand colour.
  let { class: className }: { class?: string } = $props();
</script>

<svg viewBox="0 0 24 24" class={className} aria-hidden="true">
  <rect width="24" height="24" rx="6" fill="var(--primary)" />
  <path
    d="M7 16.5 11 12.5M10 17.5 16.5 11M13.5 17.5 17.5 13.5"
    stroke="var(--primary-foreground)"
    stroke-width="2"
    stroke-linecap="round"
  />
</svg>
