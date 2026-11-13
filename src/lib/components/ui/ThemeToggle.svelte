<!-- src/lib/components/ui/ThemeToggle.svelte -->
<script lang="ts">
  import { themeStore } from '#lib/stores/theme.svelte.ts';

  interface Props {
    class?: string;
    size?: 'sm' | 'md';
  }
  let { class: cls = '', size = 'md' }: Props = $props();
</script>

<button
  onclick={() => themeStore.toggle()}
  aria-label={themeStore.isDark ? 'Switch to light mode' : 'Switch to dark mode'}
  class="theme-toggle {size} {cls}"
  type="button"
>
  <span class="toggle-track" class:dark={themeStore.isDark}>
    <span class="toggle-thumb" class:dark={themeStore.isDark}>
      {#if themeStore.isDark}
        <!-- Moon icon for dark mode (blue) -->
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
        </svg>
      {:else}
        <!-- Sun icon for light mode (orange) -->
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="12" r="5"/>
          <line x1="12" y1="1" x2="12" y2="3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="12" y1="21" x2="12" y2="23" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="1" y1="12" x2="3" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="21" y1="12" x2="23" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
      {/if}
    </span>
    <span class="toggle-label">
      {themeStore.isDark ? 'Night' : 'Day'}
    </span>
  </span>
</button>

<style>
  .theme-toggle {
    display: inline-flex;
    align-items: center;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    border-radius: 9999px;
  }

  .toggle-track {
    position: relative;
    display: block;
    width: 72px;
    height: 31px;
    border-radius: 9999px;
    border: 1.5px solid;
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    user-select: none;
    /* Day — warm orange */
    background: #fff4ea;
    border-color: #f59e0b;
    color: #b45309;
  }
  .toggle-track.dark {
    /* Night — cool blue */
    background: #0f172a;
    border-color: #3b82f6;
    color: #93c5fd;
  }

  .toggle-thumb {
    position: absolute;
    left: 3px;
    top: 3px;
    width: 22px;
    height: 22px;
    border-radius: 9999px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    flex-shrink: 0;
    /* Day */
    background: #f59e0b;
    color: #fff;
    box-shadow: 0 1px 4px rgba(245,158,11,0.4);
  }
  .toggle-thumb.dark {
    left: calc(100% - 25px);
    background: #3b82f6;
    color: #fff;
    box-shadow: 0 1px 4px rgba(59,130,246,0.4);
  }

  .toggle-label {
    position: absolute;
    left: 34px;
    top: 50%;
    transform: translateY(-50%);
    line-height: 1;
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  }
  .toggle-track.dark .toggle-label {
    left: 12px;
  }

  /* Small variant */
  .theme-toggle.sm .toggle-track {
    width: 66px;
    height: 25px;
    font-size: 10px;
  }
  .theme-toggle.sm .toggle-thumb {
    width: 18px;
    height: 18px;
    left: 2px;
    top: 2px;
  }
  .theme-toggle.sm .toggle-thumb.dark {
    left: calc(100% - 20px);
  }
  .theme-toggle.sm .toggle-label {
    left: 28px;
  }
  .theme-toggle.sm .toggle-track.dark .toggle-label {
    left: 10px;
  }

  .theme-toggle:hover .toggle-thumb {
    transform: scale(1.08) translateY(0);
  }
  .theme-toggle:active .toggle-thumb {
    transform: scale(0.94) translateY(0);
  }
</style>