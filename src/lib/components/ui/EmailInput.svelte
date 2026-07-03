<!-- src/lib/components/ui/EmailInput.svelte -->
<script lang="ts">
  import { Mail } from '@lucide/svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';

  interface Props {
    value: string;
    error?: string;
    label?: string;
    placeholder?: string;
    name?: string;
    autocomplete?: HTMLInputAttributes['autocomplete'];
    disabled?: boolean;
    oninput?: (e: Event) => void;
  }

  let {
    value = $bindable(''),
    error = '',
    label = 'Email address',
    placeholder = 'you@example.com',
    name = 'email',
    autocomplete = 'email',
    disabled = false,
    oninput,
  }: Props = $props();

  let focused = $state(false);

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // Validate on blur
  let blurError = $state('');
  function handleBlur() {
    focused = false;
    if (value && !EMAIL_RE.test(value)) {
      blurError = "That doesn't look like a valid email.";
    } else {
      blurError = '';
    }
  }

  const displayError = $derived(error || blurError);
</script>

<div class="field">
  <label for={name} class="field__label">{label}</label>
  <div class="field__wrap" class:focused class:errored={!!displayError} class:disabled>
    <span class="field__icon" class:focused class:errored={!!displayError}>
      <Mail size={16} />
    </span>
    <input
      id={name}
      {name}
      type="email"
      {autocomplete}
      required
      {disabled}
      bind:value
      onfocus={() => (focused = true)}
      onblur={handleBlur}
      {oninput}
      {placeholder}
      class="field__input"
    />
  </div>
  {#if displayError}
    <p class="field__error">{displayError}</p>
  {/if}
</div>

<style>
  .field { display: flex; flex-direction: column; gap: 6px; }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--color-text-secondary, #94a3b8);
    letter-spacing: 0.01em;
  }

  .field__wrap {
    display: flex;
    align-items: center;
    gap: 0;
    border-radius: 8px;
    border: 1.5px solid var(--color-border, #1e2d4a);
    background: var(--color-input-bg, rgba(15,23,42,0.6));
    transition: border-color 0.18s ease, box-shadow 0.18s ease;
    overflow: hidden;
  }
  .field__wrap.focused {
    border-color: #3b82f6;
    box-shadow: 0 0 0 3px rgba(59,130,246,0.12);
  }
  .field__wrap.errored {
    border-color: #ef4444;
    box-shadow: 0 0 0 3px rgba(239,68,68,0.1);
  }
  .field__wrap.disabled { opacity: 0.5; cursor: not-allowed; }

  .field__icon {
    display: flex;
    align-items: center;
    padding: 0 10px 0 12px;
    color: var(--color-text-muted, #475569);
    flex-shrink: 0;
    transition: color 0.18s ease;
  }
  .field__icon.focused { color: #3b82f6; }
  .field__icon.errored { color: #ef4444; }

  .field__input {
    flex: 1;
    padding: 0.6875rem 0.875rem 0.6875rem 0;
    font-size: 0.875rem;
    background: transparent;
    border: none;
    outline: none;
    color: var(--color-text-primary, #f1f5f9);
    line-height: 1.4;
    width: 100%;
  }
  .field__input::placeholder { color: var(--color-text-muted, #475569); }

  .field__error {
    font-size: 0.75rem;
    color: #f87171;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>