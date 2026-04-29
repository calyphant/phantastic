<!-- src/lib/components/ui/NetworkGuard.svelte -->
<!--
  Drop this around any content that should survive network disruptions.

  Usage in +layout.svelte:
    <NetworkGuard onRetry={handleRetry}>
      {@render children()}
    </NetworkGuard>

  The guard handles:
    - Browser offline  (navigator.onLine + 'offline' event)
    - 503 / fetch errors bubbled up via the guardedFetch helper
    - Auto-resume when connectivity returns
    - Manual retry with preserved in-flight state
-->
<script lang="ts">
  import { browser } from '$app/environment';
  import { onMount, onDestroy } from 'svelte';
  import type { Snippet } from 'svelte';

  interface Props {
    children: Snippet;
    onRetry?: () => void | Promise<void>;
    retryLabel?: string;
  }

  let {
    children,
    onRetry,
    retryLabel = 'Resume working',
  }: Props = $props();

  type OfflineCause = 'offline' | 'server' | null;

  let cause       = $state<OfflineCause>(null);
  let retrying    = $state(false);
  let dotCount    = $state(0);
  let wasOffline  = $state(false);

  // Animate the signal dots while offline
  let dotTimer: ReturnType<typeof setInterval> | null = null;

  function startDots() {
    dotTimer = setInterval(() => {
      dotCount = (dotCount + 1) % 4;
    }, 450);
  }

  function stopDots() {
    if (dotTimer) { clearInterval(dotTimer); dotTimer = null; }
    dotCount = 0;
  }

  function goOffline(why: OfflineCause) {
    if (cause) return; // already showing
    cause      = why;
    wasOffline = true;
    startDots();
  }

  function goOnline() {
    stopDots();
    cause = null;
  }

  function handleOfflineEvent() { goOffline('offline'); }

  function handleOnlineEvent() {
    // Only auto-dismiss the browser-offline overlay;
    // server errors need explicit retry.
    if (cause === 'offline') goOnline();
  }

  // Public: call this from your layout when a fetch returns 503
  export function reportServerError() { goOffline('server'); }

  async function handleRetry() {
    retrying = true;
    try {
      await onRetry?.();
      goOnline();
    } catch {
      // stay showing the overlay — error persists
    } finally {
      retrying = false;
    }
  }

  onMount(() => {
    if (!browser) return;

    if (!navigator.onLine) goOffline('offline');
    window.addEventListener('offline', handleOfflineEvent);
    window.addEventListener('online', handleOnlineEvent);
  });

  onDestroy(() => {
    stopDots();

    if (!browser) return;
    window.removeEventListener('offline', handleOfflineEvent);
    window.removeEventListener('online', handleOnlineEvent);
  });

  const dots = $derived('•'.repeat(dotCount + 1).padEnd(4, ' '));

  const isOfflineCause = $derived(cause === 'offline');
  const isServerCause  = $derived(cause === 'server');
</script>

<!-- Always render children so state is preserved -->
<div class="guard-root" aria-live="polite">
  {@render children()}

  {#if cause !== null}
    <div
      class="guard-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-label={isOfflineCause ? 'No network connection' : 'Server unavailable'}
    >
      <!-- Glassmorphism panel -->
      <div class="guard-panel">

        <!-- Signal icon -->
        <div class="signal-icon" class:signal-icon--pulsing={isOfflineCause}>
          {#if isOfflineCause}
            <!-- No signal bars -->
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <rect x="4"  y="26" width="5" height="10" rx="1.5" fill="currentColor" opacity="0.2"/>
              <rect x="12" y="20" width="5" height="16" rx="1.5" fill="currentColor" opacity="0.2"/>
              <rect x="20" y="13" width="5" height="23" rx="1.5" fill="currentColor" opacity="0.2"/>
              <rect x="28" y="6"  width="5" height="30" rx="1.5" fill="currentColor" opacity="0.2"/>
              <!-- Cross -->
              <line x1="8" y1="8" x2="34" y2="34" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" class="cross-line"/>
              <line x1="34" y1="8" x2="8"  y2="34" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" class="cross-line"/>
            </svg>
          {:else}
            <!-- Server error icon -->
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <rect x="6" y="8"  width="28" height="9"  rx="2" stroke="currentColor" stroke-width="1.8" fill="none"/>
              <rect x="6" y="23" width="28" height="9"  rx="2" stroke="currentColor" stroke-width="1.8" fill="none"/>
              <circle cx="11" cy="12.5" r="1.5" fill="currentColor" opacity="0.4"/>
              <circle cx="11" cy="27.5" r="1.5" fill="currentColor" opacity="0.4"/>
              <line x1="26" y1="23" x2="34" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="server-warn"/>
              <line x1="30" y1="13" x2="30" y2="18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" class="server-warn"/>
              <circle cx="30" cy="21" r="1.5" fill="currentColor" class="server-warn"/>
            </svg>
          {/if}
        </div>

        <!-- Animated dots indicator while offline -->
        {#if isOfflineCause}
          <div class="signal-dots" aria-hidden="true">
            {#each [0,1,2,3] as i (i)}
              <span
                class="signal-dot"
                class:signal-dot--active={i < dotCount + 1}
                style="animation-delay: {i * 120}ms"
              ></span>
            {/each}
          </div>
        {/if}

        <h2 class="guard-title">
          {isOfflineCause ? 'No connection' : 'Server unavailable'}
        </h2>

        <p class="guard-body">
          {#if isOfflineCause}
            You're offline. Your work is safe — we'll detect when you're back online automatically.
          {:else}
            The server returned a 503. Your session and unsaved work are intact.
            Try refreshing when the server is back up.
          {/if}
        </p>

        {#if isOfflineCause}
          <div class="auto-detect-row">
            <span class="auto-dot"></span>
            <span class="auto-label">Watching for connection{dots}</span>
          </div>
        {/if}

        <div class="guard-actions">
          <button
            class="retry-btn"
            onclick={handleRetry}
            disabled={retrying}
            aria-busy={retrying}
          >
            {#if retrying}
              <span class="btn-spinner" aria-hidden="true"></span>
              Reconnecting…
            {:else}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M12 7A5 5 0 1 1 7 2M12 2v3.5H8.5"
                  stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              {retryLabel}
            {/if}
          </button>

          {#if isServerCause}
            <button
              class="dismiss-btn"
              onclick={() => { cause = null; }}
            >
              Dismiss
            </button>
          {/if}
        </div>

        {#if wasOffline && cause === null}
          <!-- This block won't show (cause is null removes the overlay),
               but kept as a hook for a restored banner if needed -->
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .guard-root {
    position: relative;
    display: contents;
  }

  /* ─── Overlay ─── */
  .guard-overlay {
    position: fixed;
    inset: 0;
    z-index: 9000;
    display: flex;
    align-items: center;
    justify-content: center;

    /* Glassmorphism backdrop */
    background: rgba(10, 15, 30, 0.55);
    backdrop-filter: blur(14px) saturate(1.2);
    -webkit-backdrop-filter: blur(14px) saturate(1.2);

    animation: overlay-in 0.28s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes overlay-in {
    from { opacity: 0; backdrop-filter: blur(0px); }
    to   { opacity: 1; backdrop-filter: blur(14px) saturate(1.2); }
  }

  /* ─── Panel ─── */
  .guard-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    width: min(400px, calc(100vw - 2rem));
    padding: 2.25rem 2rem 1.875rem;
    border-radius: 20px;
    text-align: center;

    background: rgba(18, 24, 44, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.10);

    /* Subtle inner top highlight */
    box-shadow:
      0 1px 0 rgba(255,255,255,0.07) inset,
      0 32px 64px rgba(0,0,0,0.4),
      0 4px 16px rgba(0,0,0,0.3);

    animation: panel-in 0.32s cubic-bezier(0.16, 1, 0.3, 1) both;
    animation-delay: 0.04s;
  }

  @keyframes panel-in {
    from { opacity: 0; transform: translateY(14px) scale(0.97); }
    to   { opacity: 1; transform: translateY(0) scale(1); }
  }

  /* ─── Signal icon ─── */
  .signal-icon {
    color: rgba(255, 255, 255, 0.55);
    margin-bottom: 0.25rem;
  }

  .signal-icon--pulsing {
    animation: icon-pulse 2.4s ease-in-out infinite;
  }

  @keyframes icon-pulse {
    0%, 100% { opacity: 0.6; }
    50%       { opacity: 1;   }
  }

  .cross-line {
    stroke: rgba(255, 80, 80, 0.85);
  }

  .server-warn {
    color: rgba(255, 160, 60, 0.9);
  }

  /* ─── Animated dots ─── */
  .signal-dots {
    display: flex;
    gap: 6px;
    margin-top: -0.25rem;
  }

  .signal-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: rgba(255,255,255,0.2);
    transition: background 0.2s ease;
  }

  .signal-dot--active {
    background: rgba(255, 255, 255, 0.75);
    animation: dot-pop 0.3s ease both;
  }

  @keyframes dot-pop {
    from { transform: scale(0.6); }
    to   { transform: scale(1); }
  }

  /* ─── Text ─── */
  .guard-title {
    font-size: 1.125rem;
    font-weight: 500;
    color: rgba(255, 255, 255, 0.92);
    margin: 0;
    letter-spacing: -0.015em;
  }

  .guard-body {
    font-size: 0.875rem;
    color: rgba(255, 255, 255, 0.55);
    line-height: 1.6;
    margin: 0;
    max-width: 320px;
  }

  /* ─── Auto-detect row ─── */
  .auto-detect-row {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0.4375rem 0.875rem;
    border-radius: 999px;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.10);
  }

  .auto-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: rgba(100, 220, 130, 0.9);
    box-shadow: 0 0 0 3px rgba(100, 220, 130, 0.2);
    animation: auto-pulse 2s ease-in-out infinite;
    flex-shrink: 0;
  }

  @keyframes auto-pulse {
    0%, 100% { box-shadow: 0 0 0 2px rgba(100,220,130,0.2); }
    50%       { box-shadow: 0 0 0 5px rgba(100,220,130,0.1); }
  }

  .auto-label {
    font-size: 0.75rem;
    color: rgba(255,255,255,0.5);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.01em;
    min-width: 11ch; /* prevent layout shift from dots */
  }

  /* ─── Actions ─── */
  .guard-actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    margin-top: 0.25rem;
  }

  .retry-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    width: 100%;
    padding: 0.625rem 1.25rem;
    border-radius: 10px;
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
    border: 1px solid rgba(255,255,255,0.18);
    background: rgba(255,255,255,0.10);
    color: rgba(255,255,255,0.90);
    transition: background 0.15s, border-color 0.15s;
    font-family: var(--font-sans, inherit);
  }

  .retry-btn:hover:not(:disabled) {
    background: rgba(255,255,255,0.17);
    border-color: rgba(255,255,255,0.28);
  }

  .retry-btn:active:not(:disabled) {
    transform: scale(0.98);
  }

  .retry-btn:disabled {
    opacity: 0.6;
    cursor: wait;
  }

  .dismiss-btn {
    background: none;
    border: none;
    font-size: 0.8125rem;
    color: rgba(255,255,255,0.35);
    cursor: pointer;
    padding: 0.25rem 0.5rem;
    border-radius: 6px;
    font-family: var(--font-sans, inherit);
    transition: color 0.15s;
  }

  .dismiss-btn:hover { color: rgba(255,255,255,0.6); }

  /* ─── Spinner ─── */
  .btn-spinner {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: rgba(255,255,255,0.85);
    border-radius: 50%;
    animation: spin 0.65s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin { to { transform: rotate(360deg); } }
</style>