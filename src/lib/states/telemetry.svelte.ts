/**
 * src/lib/states/telemetry.svelte.ts
 *
 * Client-side telemetry flags. Read by Sentry/error boundary logic.
 */
export const telemetryState = $state({
  lastUiError: null as string | null,
  isSlowNetwork: false,
});
