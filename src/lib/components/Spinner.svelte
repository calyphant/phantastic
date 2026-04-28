<!--
  Spinner: size-aware loading indicator.
  Usage: <Spinner size="md" />
-->
<script lang="ts">
  type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg';

  let { size = 'md' }: { size?: SpinnerSize } = $props();

  const dims: Record<SpinnerSize, number> = { xs: 12, sm: 16, md: 24, lg: 36 };
</script>

<span
  class="c-spinner"
  style="width: {dims[size]}px; height: {dims[size]}px;"
  role="status"
  aria-label="Loading"
>
  <span class="c-spinner-sr">Loading…</span>
</span>

<style>
  .c-spinner {
    display: inline-block;
    border: 2px solid var(--border, #333);
    border-top-color: var(--accent, #6366f1);
    border-radius: 50%;
    animation: spinner-rotate 0.6s linear infinite;
  }
  .c-spinner-sr {
    position: absolute;
    width: 1px; height: 1px;
    padding: 0; margin: -1px;
    overflow: hidden;
    clip: rect(0,0,0,0);
    border: 0;
  }
  @keyframes spinner-rotate { to { transform: rotate(360deg); } }
</style>
