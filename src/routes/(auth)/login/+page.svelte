<script lang="ts">
  import { enhance } from '$app/forms';
  import type { ActionData } from './$types.js';

  let { form }: { form: ActionData } = $props();

  // Protect against double-submissions
  let isSubmitting = $state(false);
</script>

<svelte:head>
  <title>Log in - Calyphant</title>
</svelte:head>

<div class="flex min-h-screen items-center justify-center bg-neutral-50 px-4 py-12 sm:px-6 lg:px-8">
  <div class="w-full max-w-md space-y-8 rounded-xl bg-white p-8 shadow-sm ring-1 ring-neutral-200">
    
    <div class="text-center">
      <img class="mx-auto h-10 w-auto" src="/favicon.svg" alt="Calyphant" />
      <h2 class="mt-6 text-2xl font-bold tracking-tight text-neutral-900">
        Sign in to your account
      </h2>
    </div>

    <form 
      class="mt-8 space-y-6" 
      method="POST" 
      use:enhance={() => {
        isSubmitting = true;
        return async ({ update }) => {
          await update();
          isSubmitting = false;
        };
      }}
    >
      {#if form?.message}
        <div class="rounded-md bg-red-50 p-4 ring-1 ring-red-200" role="alert">
          <p class="text-sm font-medium text-red-800">{form.message}</p>
        </div>
      {/if}

      <div class="space-y-4">
        <div>
          <label for="email" class="block text-sm font-medium leading-6 text-neutral-900">
            Email address
          </label>
          <div class="mt-2">
            <input 
              id="email" 
              name="email" 
              type="email" 
              autocomplete="email" 
              required 
              value={form?.email ?? ''}
              class="block w-full rounded-md border-0 py-1.5 text-neutral-900 shadow-sm ring-1 ring-inset ring-neutral-300 placeholder:text-neutral-400 focus:ring-2 focus:ring-inset focus:ring-blue-600 sm:text-sm sm:leading-6 disabled:opacity-50"
              disabled={isSubmitting}
            />
          </div>
        </div>

        <div>
          <div class="flex items-center justify-between">
            <label for="password" class="block text-sm font-medium leading-6 text-neutral-900">
              Password
            </label>
            <div class="text-sm">
              <a href="/forgot-password" class="font-semibold text-blue-600 hover:text-blue-500">
                Forgot password?
              </a>
            </div>
          </div>
          <div class="mt-2">
            <input 
              id="password" 
              name="password" 
              type="password" 
              autocomplete="current-password" 
              required 
              class="block w-full rounded-md border-0 py-1.5 text-neutral-900 shadow-sm ring-1 ring-inset ring-neutral-300 placeholder:text-neutral-400 focus:ring-2 focus:ring-inset focus:ring-blue-600 sm:text-sm sm:leading-6 disabled:opacity-50"
              disabled={isSubmitting}
            />
          </div>
        </div>
      </div>

      <div>
        <button 
          type="submit" 
          disabled={isSubmitting}
          class="flex w-full justify-center rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-semibold leading-6 text-white shadow-sm hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-70 transition-all"
        >
          {#if isSubmitting}
            <svg class="mr-2 h-5 w-5 animate-spin text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            Signing in...
          {:else}
            Sign in
          {/if}
        </button>
      </div>
      
      <p class="text-center text-sm text-neutral-500">
        Not a member?
        <a href="/register" class="font-semibold leading-6 text-blue-600 hover:text-blue-500">
          Create an account
        </a>
      </p>
    </form>
  </div>
</div>