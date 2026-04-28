<script lang="ts">
  import { setContext } from 'svelte';
  import { authState } from '$lib/states/auth.svelte.js';
  import type { LayoutData } from './$types.js';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // 1. Synchronize SvelteKit data with our global state class.
  // The $effect rune ensures that if SvelteKit fetches new layout data 
  // (e.g. after a token refresh), our app state updates immediately.
  $effect(() => {
    if (data.session) {
      authState.accessToken = data.session.accessToken;
      authState.refreshToken = data.session.refreshToken ?? null;
      // @ts-expect-error - Mismatch between App.Locals.user and AuthUser type shape, safe assignment
      authState.user = data.session.user; 
    }
  });

  // 2. Set Context for strict boundary access in child routes
  setContext('auth', authState);
</script>

<div class="min-h-screen bg-neutral-50 text-neutral-900 font-sans antialiased selection:bg-blue-200 selection:text-blue-900">
  {@render children()}
</div>