<!-- src/lib/components/layout/WorkspaceSwitcher.svelte -->
<script lang="ts">
	import { workspace } from '$lib/stores/workspace.svelte';
	import type { Workspace } from '$lib/api/teams';

	interface Props {
		collapsed?: boolean;
	}

	let { collapsed = false }: Props = $props();

	let open = $state(false);

	function select(ws: Workspace) {
		workspace.setActive(ws);
		open = false;
	}

	function getInitials(name: string) {
		return name
			.split(/\s+/)
			.slice(0, 2)
			.map(w => w[0]?.toUpperCase() ?? '')
			.join('');
	}

	// Close on outside click
	function handleOutside(e: MouseEvent) {
		const target = e.target as HTMLElement;
		if (!target.closest('.ws-switcher')) open = false;
	}
</script>

<svelte:window onclick={handleOutside} />

<div class="ws-switcher" class:collapsed>
	<button
		class="ws-trigger"
		class:collapsed
		onclick={() => (open = !open)}
		aria-expanded={open}
		aria-haspopup="listbox"
		title={collapsed ? (workspace.active?.name ?? 'Workspace') : undefined}
	>
		<!-- Avatar -->
		<span class="ws-avatar" aria-hidden="true">
			{getInitials(workspace.active?.name ?? 'W')}
		</span>

		{#if !collapsed}
			<span class="ws-name">{workspace.active?.name ?? 'Select workspace'}</span>
			<svg class="ws-chevron" class:open xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="6 9 12 15 18 9"/>
			</svg>
		{/if}
	</button>

	{#if open}
		<div class="ws-dropdown" role="listbox" aria-label="Workspaces">
			<div class="ws-dropdown-header">Workspaces</div>

			{#each workspace.allWorkspaces as ws (ws.id)}
				<button
					class="ws-option"
					class:active={ws.id === workspace.active?.id}
					role="option"
					aria-selected={ws.id === workspace.active?.id}
					onclick={() => select(ws)}
				>
					<span class="ws-option-avatar">{getInitials(ws.name)}</span>
					<span class="ws-option-name">{ws.name}</span>
					{#if ws.id === workspace.active?.id}
						<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-left:auto;color:var(--brand)">
							<polyline points="20 6 9 17 4 12"/>
						</svg>
					{/if}
				</button>
			{/each}

			<div class="ws-dropdown-divider"></div>
			<a href="/settings/team" class="ws-option ws-new-link">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
				New workspace
			</a>
		</div>
	{/if}
</div>

<style>
	.ws-switcher {
		position: relative;
	}

	.ws-trigger {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 6px 8px;
		border-radius: var(--radius-md);
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-primary);
		transition: background 120ms ease;
		min-width: 0;
	}

	.ws-trigger:hover { background: var(--surface-subtle); }

	.ws-trigger.collapsed {
		padding: 6px;
		justify-content: center;
		width: 36px;
	}

	.ws-avatar {
		flex-shrink: 0;
		width: 24px;
		height: 24px;
		border-radius: var(--radius-sm);
		background: var(--brand);
		color: white;
		font-size: 0.625rem;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
		letter-spacing: 0.02em;
	}

	.ws-name {
		flex: 1;
		font-size: 0.8125rem;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-align: left;
	}

	.ws-chevron {
		flex-shrink: 0;
		color: var(--text-muted);
		transition: transform 200ms var(--ease-out);
	}
	.ws-chevron.open { transform: rotate(180deg); }

	/* Dropdown */
	.ws-dropdown {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		min-width: 220px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
		z-index: var(--z-dropdown);
		overflow: hidden;
		animation: scale-in 150ms var(--ease-out);
	}

	.ws-dropdown-header {
		padding: 8px 12px 6px;
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.ws-option {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 7px 12px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		text-align: left;
		text-decoration: none;
		transition: background 100ms ease, color 100ms ease;
	}

	.ws-option:hover { background: var(--surface-subtle); color: var(--text-primary); }
	.ws-option.active { color: var(--text-primary); font-weight: 500; }

	.ws-option-avatar {
		flex-shrink: 0;
		width: 20px;
		height: 20px;
		border-radius: 4px;
		background: var(--brand-subtle);
		color: var(--brand);
		font-size: 0.5625rem;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.ws-option-name {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ws-dropdown-divider {
		height: 1px;
		background: var(--border);
		margin: 4px 0;
	}

	.ws-new-link {
		color: var(--text-muted);
		padding-bottom: 10px;
	}
</style>
