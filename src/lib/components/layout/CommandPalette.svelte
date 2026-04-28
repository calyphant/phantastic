<!-- src/lib/components/layout/CommandPalette.svelte -->
<script lang="ts">
	import { commandPalette } from '$lib/stores/command-palette.svelte';
	import { keyboard } from '$lib/utils/keyboard';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';

	let inputEl = $state<HTMLInputElement | null>(null);

	onMount(() => {
		// Register default commands
		commandPalette.register([
			{ id: 'nav:dashboard',      label: 'Go to Dashboard',       group: 'Navigation', icon: '⊞', action: () => goto('/dashboard') },
			{ id: 'nav:connections',    label: 'Go to Connections',      group: 'Navigation', icon: '⬡', action: () => goto('/dashboard') },
			{ id: 'nav:settings',       label: 'Go to Settings',         group: 'Navigation', icon: '⚙', action: () => goto('/settings/profile') },
			{ id: 'nav:notifications',  label: 'Go to Notifications',    group: 'Navigation', icon: '🔔', action: () => goto('/notifications') },
			{ id: 'nav:new-connection', label: 'New Connection',         group: 'Actions',    icon: '+', action: () => goto('/connections/new') },
			{ id: 'nav:billing',        label: 'Billing & Plans',        group: 'Settings',   icon: '💳', action: () => goto('/settings/billing') },
		]);

		// Cmd+K to open
		const unsub = keyboard.register('mod+k', () => {
			commandPalette.open();
			return true;
		}, { priority: 10 });

		return () => {
			unsub();
		};
	});

	// Focus input when opened
	$effect(() => {
		if (commandPalette.isOpen && inputEl) {
			setTimeout(() => inputEl?.focus(), 10);
		}
	});

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape')     { commandPalette.close(); return; }
		if (e.key === 'ArrowDown')  { e.preventDefault(); commandPalette.selectNext(); return; }
		if (e.key === 'ArrowUp')    { e.preventDefault(); commandPalette.selectPrev(); return; }
		if (e.key === 'Enter')      { e.preventDefault(); commandPalette.runSelected(); return; }
	}

	const grouped = $derived(commandPalette.groupedFiltered);
</script>

{#if commandPalette.isOpen}
	<!-- Backdrop -->
	<div
		class="cp-backdrop"
		onclick={() => commandPalette.close()}
		aria-hidden="true"
	></div>

	<!-- Palette -->
	<div
		class="command-palette"
		role="dialog"
		aria-modal="true"
		aria-label="Command palette"
		tabindex="-1"
		onkeydown={handleKeydown}
	>
		<!-- Search input -->
		<div class="cp-search">
			<svg class="cp-search-icon" xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
			</svg>
			<input
				bind:this={inputEl}
				class="cp-input"
				type="text"
				placeholder="Search commands…"
				autocomplete="off"
				spellcheck="false"
				bind:value={commandPalette.query}
				aria-label="Search commands"
				aria-autocomplete="list"
			/>
			<kbd class="cp-esc-hint">ESC</kbd>
		</div>

		<!-- Results -->
		<div class="cp-results" role="listbox">
			{#if commandPalette.filtered.length === 0}
				<div class="cp-empty">No commands found for "{commandPalette.query}"</div>
			{:else}
				{#each Object.entries(grouped) as [group, cmds] (group)}
					<div class="cp-group">
						<div class="cp-group-label">{group}</div>
						{#each cmds as cmd (cmd.id)}
							<button
								class="cp-item"
								class:selected={commandPalette.selected === cmd.id}
								role="option"
								aria-selected={commandPalette.selected === cmd.id}
								onmouseenter={() => (commandPalette.selected = cmd.id)}
								onclick={() => commandPalette.run(cmd.id)}
							>
								{#if cmd.icon && typeof cmd.icon === 'string'}
									<span class="cp-item-icon" aria-hidden="true">{cmd.icon}</span>
								{/if}
								<span class="cp-item-label">{cmd.label}</span>
								{#if cmd.description}
									<span class="cp-item-desc">{cmd.description}</span>
								{/if}
								{#if cmd.shortcut}
									<kbd class="cp-item-shortcut">{cmd.shortcut}</kbd>
								{/if}
							</button>
						{/each}
					</div>
				{/each}
			{/if}
		</div>

		<!-- Footer hint -->
		<div class="cp-footer">
			<span><kbd>↑↓</kbd> Navigate</span>
			<span><kbd>↵</kbd> Run</span>
			<span><kbd>Esc</kbd> Close</span>
		</div>
	</div>
{/if}

<style>
	.cp-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.45);
		z-index: calc(var(--z-modal) - 1);
		backdrop-filter: blur(3px);
		animation: fade-in 150ms var(--ease-out);
	}

	.command-palette {
		position: fixed;
		top: 18%;
		left: 50%;
		transform: translateX(-50%);
		width: min(580px, calc(100dvw - 32px));
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-xl);
		box-shadow: var(--shadow-xl);
		z-index: var(--z-modal);
		overflow: hidden;
		animation: scale-in 160ms var(--ease-out);
	}

	.cp-search {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 14px 16px;
		border-bottom: 1px solid var(--border);
	}

	.cp-search-icon {
		flex-shrink: 0;
		color: var(--text-muted);
	}

	.cp-input {
		flex: 1;
		background: none;
		border: none;
		outline: none;
		font-family: var(--font-sans);
		font-size: 0.9375rem;
		color: var(--text-primary);
	}

	.cp-input::placeholder { color: var(--text-muted); }

	.cp-esc-hint {
		flex-shrink: 0;
		font-size: 0.625rem;
		font-weight: 600;
		color: var(--text-muted);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 2px 5px;
		font-family: var(--font-mono);
	}

	.cp-results {
		max-height: 380px;
		overflow-y: auto;
		padding: 6px 0;
	}

	.cp-group-label {
		padding: 6px 16px 4px;
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.cp-item {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 8px 16px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		text-align: left;
		transition: background 80ms ease;
	}

	.cp-item.selected,
	.cp-item:hover {
		background: var(--brand-subtle);
		color: var(--text-primary);
	}

	.cp-item-icon {
		flex-shrink: 0;
		width: 18px;
		text-align: center;
		font-size: 0.875rem;
	}

	.cp-item-label { flex: 1; }

	.cp-item-desc {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin-left: auto;
	}

	.cp-item-shortcut {
		font-size: 0.6875rem;
		color: var(--text-muted);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
		font-family: var(--font-mono);
	}

	.cp-empty {
		padding: 32px 16px;
		text-align: center;
		font-size: 0.8125rem;
		color: var(--text-muted);
	}

	.cp-footer {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 8px 16px;
		border-top: 1px solid var(--border);
		background: var(--surface-subtle);
	}

	.cp-footer span {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.cp-footer kbd {
		font-family: var(--font-mono);
		font-size: 0.625rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		padding: 1px 4px;
	}
</style>
