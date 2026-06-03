<!-- src/lib/components/ui/PasswordInput.svelte -->
<script lang="ts">
  import { Lock, Eye, EyeOff, Check, Circle } from '@lucide/svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';

  interface Props {
    value: string;
    error?: string;
    label?: string;
    placeholder?: string;
    name?: string;
    autocomplete?: HTMLInputAttributes['autocomplete'];
    showStrength?: boolean;
    disabled?: boolean;
    onblur?: (e: FocusEvent) => void;
  }

  let {
    value = $bindable(''),
    error = '',
    label = 'Password',
    placeholder = '••••••••',
    name = 'password',
    autocomplete = 'new-password',
    showStrength = false,
    disabled = false,
    onblur,
  }: Props = $props();

  let focused = $state(false);
  let showPwd = $state(false);

  const validity = $derived({
    length:    value.length >= 8,
    lowercase: /[a-z]/.test(value),
    uppercase: /[A-Z]/.test(value),
    number:    /[0-9]/.test(value),
    symbol:    /[!@#$%^&*()_+\-=[\]{}|;':",.<>?]/.test(value),
  });

  const allValid = $derived(Object.values(validity).every(Boolean));

  const strength = $derived((): { score: number; label: string; color: string } => {
    const s = Object.values(validity).filter(Boolean).length;
    if (s <= 1) return { score: s, label: 'Very weak', color: '#ef4444' };
    if (s === 2) return { score: s, label: 'Weak',      color: '#f97316' };
    if (s === 3) return { score: s, label: 'Fair',      color: '#eab308' };
    if (s === 4) return { score: s, label: 'Good',      color: '#22c55e' };
    return            { score: s, label: 'Strong',     color: '#10b981' };
  });

  const checks = [
    { key: 'length' as const,    label: 'At least 8 characters' },
    { key: 'lowercase' as const, label: 'One lowercase letter (a-z)' },
    { key: 'uppercase' as const, label: 'One uppercase letter (A-Z)' },
    { key: 'number' as const,    label: 'One number (0-9)' },
    { key: 'symbol' as const,    label: 'One symbol (!@#...)' },
  ] as const;
</script>

<div class="field">
  <label for={name} class="field__label">{label}</label>
  <div class="field__wrap" class:focused class:errored={!!error} class:disabled>
    <span class="field__icon" class:focused class:errored={!!error}>
      <Lock size={16} />
    </span>
    <input
      id={name}
      {name}
      type={showPwd ? 'text' : 'password'}
      {autocomplete}
      required
      {disabled}
      bind:value
      onfocus={() => (focused = true)}
      onblur={(e) => { focused = false; onblur?.(e); }}
      {placeholder}
      class="field__input"
    />
    <button
      type="button"
      onclick={() => (showPwd = !showPwd)}
      class="field__reveal"
      aria-label={showPwd ? 'Hide password' : 'Show password'}
    >
      {#if showPwd}
        <EyeOff size={16} />
      {:else}
        <Eye size={16} />
      {/if}
    </button>
  </div>

  {#if error}
    <p class="field__error">{error}</p>
  {/if}

  {#if showStrength && value.length > 0}
    <!-- Strength bar -->
    <div class="strength">
      <div class="strength__bars">
        {#each Array(5) as _, i (i)}
          <span
            class="strength__bar"
            class:filled={i < strength().score}
            style={i < strength().score ? `background:${strength().color}` : ''}
          ></span>
        {/each}
      </div>
      <span class="strength__label" style="color:{strength().color}">{strength().label}</span>
    </div>
  {/if}

  {#if focused && showStrength && !allValid && value.length > 0}
    <ul class="checks">
      {#each checks as c (c.key)}
        <li class="check" class:done={validity[c.key]}>
          {#if validity[c.key]}
            <Check size={13} />
          {:else}
            <Circle size={13} />
          {/if}
          {c.label}
        </li>
      {/each}
    </ul>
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
    pointer-events: none;
  }
  .field__icon.focused { color: #3b82f6; }
  .field__icon.errored { color: #ef4444; }

  .field__input {
    flex: 1;
    padding: 0.6875rem 0 0.6875rem 0;
    font-size: 0.875rem;
    background: transparent;
    border: none;
    outline: none;
    color: var(--color-text-primary, #f1f5f9);
    line-height: 1.4;
    width: 100%;
    min-width: 0;
  }
  .field__input::placeholder { color: var(--color-text-muted, #475569); }

  .field__reveal {
    display: flex;
    align-items: center;
    padding: 0 12px;
    background: transparent;
    border: none;
    color: var(--color-text-muted, #475569);
    cursor: pointer;
    transition: color 0.15s;
    flex-shrink: 0;
  }
  .field__reveal:hover { color: #3b82f6; }

  .field__error {
    font-size: 0.75rem;
    color: #f87171;
    margin: 0;
  }

  /* Strength */
  .strength {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 2px;
  }
  .strength__bars {
    display: flex;
    gap: 3px;
    flex: 1;
  }
  .strength__bar {
    flex: 1;
    height: 3px;
    border-radius: 9999px;
    background: var(--color-border, #1e293b);
    transition: background 0.25s ease;
  }

  .strength__label {
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    transition: color 0.25s ease;
    white-space: nowrap;
  }

  /* Checklist */
  .checks {
    list-style: none;
    margin: 0;
    padding: 0.625rem 0.75rem;
    border-radius: 8px;
    border: 1px solid var(--color-border, #1e293b);
    background: var(--color-surface-raised, rgba(15,23,42,0.5));
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.75rem;
    color: var(--color-text-muted, #64748b);
    transition: color 0.2s ease;
  }
  .check.done { color: #10b981; }
</style>