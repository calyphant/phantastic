<!-- src/lib/components/ui/PasswordGenerator.svelte -->
<script lang="ts">
  import { KeyRound, RefreshCw, Copy, Check } from '@lucide/svelte';
  import { browser } from '$app/environment';

  interface Props {
    onapply?: (pwd: string) => void;
  }
  let { onapply }: Props = $props();

  let suggested = $state('');
  let copyState  = $state<'idle' | 'copied'>('idle');
  let useState   = $state<'idle' | 'applied'>('idle');

  function generatePassword(): string {
    const charset = {
      lower:   'abcdefghijklmnopqrstuvwxyz',
      upper:   'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      numbers: '0123456789',
      symbols: '!@#$%^&*()_+-=[]{}|;',
    };
    const all = charset.lower + charset.upper + charset.numbers + charset.symbols;
    const guaranteed =
      charset.lower[Math.floor(Math.random() * charset.lower.length)] +
      charset.upper[Math.floor(Math.random() * charset.upper.length)] +
      charset.numbers[Math.floor(Math.random() * charset.numbers.length)] +
      charset.symbols[Math.floor(Math.random() * charset.symbols.length)];

    let rest = '';
    for (let i = 0; i < 10; i++) rest += all[Math.floor(Math.random() * all.length)];

    return (guaranteed + rest).split('').sort(() => Math.random() - 0.5).join('');
  }

  function handleGenerate() {
    suggested = generatePassword();
    copyState = 'idle';
    useState  = 'idle';
  }

  async function copyToClipboard(text: string) {
    if (!browser || !navigator.clipboard) return;
    await navigator.clipboard.writeText(text);
  }

  async function handleCopy() {
    await copyToClipboard(suggested);
    copyState = 'copied';
    setTimeout(() => (copyState = 'idle'), 2000);
  }

  async function handleApply() {
    const pwd = suggested;
    await copyToClipboard(pwd);
    useState = 'applied';
    onapply?.(pwd);
    setTimeout(() => {
      suggested = '';
      copyState = 'idle';
      useState  = 'idle';
    }, 1800);
  }
</script>

<div class="gen">
  <button type="button" onclick={handleGenerate} class="gen__trigger">
    <KeyRound size={14} />
    Generate a strong password
  </button>

  {#if suggested}
    <div class="gen__panel" role="region" aria-label="Generated password">
      <div class="gen__row">
        <code class="gen__pwd">{suggested}</code>
        <div class="gen__actions">
          <button type="button" onclick={handleGenerate} title="Regenerate" class="gen__btn">
            <RefreshCw size={14} />
          </button>
          <button type="button" onclick={handleCopy} title="Copy" class="gen__btn">
            {#if copyState === 'copied'}
              <Check size={14} class="copied-icon" />
            {:else}
              <Copy size={14} />
            {/if}
          </button>
        </div>
      </div>

      <button type="button" onclick={handleApply} class="gen__apply" disabled={useState === 'applied'}>
        {#if useState === 'applied'}
          <Check size={14} />
          Copied &amp; applied
        {:else}
          Use this password
        {/if}
      </button>
    </div>
  {/if}
</div>

<style>
  .gen { display: flex; flex-direction: column; gap: 8px; }

  .gen__trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--brand);
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;
    transition: color 0.15s;
    width: fit-content;
  }
  .gen__trigger:hover { color: var(--brand-hover); }

  .gen__panel {
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    animation: fade-in 0.18s ease both;
  }

  @keyframes fade-in {
    from { opacity: 0; transform: translateY(-4px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .gen__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .gen__pwd {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--color-text-secondary);
    letter-spacing: 0.04em;
    user-select: all;
    word-break: break-all;
    flex: 1;
  }

  .gen__actions {
    display: flex;
    gap: 2px;
    flex-shrink: 0;
  }

  .gen__btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .gen__btn:hover {
    background: var(--surface);
    color: var(--text-primary);
  }
  :global(.copied-icon) { color: var(--success) !important; }

  .gen__apply {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0.5rem 0.75rem;
    border-radius: 6px;
    border: none;
    background: var(--brand);
    color: var(--btn-primary-text);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s, opacity 0.15s;
  }
  .gen__apply:hover:not(:disabled) { background: var(--brand-hover); }
  .gen__apply:disabled {
    background: var(--success);
    cursor: default;
    opacity: 0.85;
  }
</style>