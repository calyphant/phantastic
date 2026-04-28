<!-- src/lib/components/migrations/ApplyAllButton.svelte -->
<script lang="ts">
	import { applyAllMigrations, getMigrationConflicts } from '$lib/api/migrations';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { CalyphantError } from '$lib/api/client';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		connectionId: string;
		pendingCount: number;
		onApplied: () => void;
	}

	let { connectionId, pendingCount, onApplied }: Props = $props();

	type Phase = 'idle' | 'checking' | 'confirm' | 'applying';

	let phase           = $state<Phase>('idle');
	let conflictCount   = $state(0);
	let hasConflicts    = $state(false);
	let forceApply      = $state(false);
	let applied         = $state(0);

	async function handleClick() {
		if (pendingCount === 0) return;

		phase = 'checking';
		conflictCount = 0;
		hasConflicts = false;

		try {
			const conflicts = await getMigrationConflicts(connectionId);
			conflictCount = conflicts.conflicted_count;
			hasConflicts  = conflictCount > 0;
			phase = 'confirm';
		} catch {
			// If conflict check fails, still allow applying
			phase = 'confirm';
		}
	}

	async function handleApply() {
		phase = 'applying';
		try {
			const result = await applyAllMigrations(connectionId, { force_apply: forceApply });
			applied = result.filter(m => m.applied).length;
			toasts.success(`Applied ${applied} migration${applied !== 1 ? 's' : ''}`, {
				description: hasConflicts && forceApply ? 'Force-applied over conflicts.' : undefined,
			});
			onApplied();
			phase = 'idle';
		} catch (err) {
			if (err instanceof CalyphantError) {
				toasts.error('Apply failed', { description: err.message });
			} else {
				toasts.error('Failed to apply migrations');
			}
			phase = 'idle';
		}
	}

	function cancel() { phase = 'idle'; }
</script>

{#if phase === 'idle' || phase === 'checking'}
	<Button
		variant="primary"
		loading={phase === 'checking'}
		disabled={pendingCount === 0 || phase === 'checking'}
		onclick={handleClick}
	>
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2.5"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<polyline points="5 3 19 12 5 21 5 3"/>
		</svg>
		{phase === 'checking' ? 'Checking…' : `Apply ${pendingCount} pending`}
	</Button>

{:else if phase === 'confirm'}
	<div class="apply-confirm" role="region" aria-label="Confirm apply all">
		<div class="apply-confirm-body">
			{#if hasConflicts}
				<div class="apply-warning">
					<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
						<line x1="12" y1="9" x2="12" y2="13"/>
						<line x1="12" y1="17" x2="12.01" y2="17"/>
					</svg>
					<span>{conflictCount} migration{conflictCount !== 1 ? 's have' : ' has'} conflicts.</span>
				</div>
				<label class="force-toggle">
					<input type="checkbox" bind:checked={forceApply} />
					Force apply despite conflicts
				</label>
			{:else}
				<p class="apply-ready">
					<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="20 6 9 17 4 12"/>
					</svg>
					{pendingCount} migration{pendingCount !== 1 ? 's' : ''} ready to apply
				</p>
			{/if}
		</div>
		<div class="apply-confirm-actions">
			<Button variant="ghost" size="sm" onclick={cancel}>Cancel</Button>
			<Button
				variant={hasConflicts ? 'danger' : 'primary'}
				size="sm"
				disabled={hasConflicts && !forceApply}
				onclick={handleApply}
			>
				{hasConflicts ? 'Force apply' : 'Apply all'}
			</Button>
		</div>
	</div>

{:else if phase === 'applying'}
	<Button variant="primary" loading disabled>Applying migrations…</Button>
{/if}

<style>
	.apply-confirm {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 12px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		animation: fade-in-up 150ms var(--ease-out);
	}

	.apply-confirm-body {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.apply-warning {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8125rem;
		color: var(--warning);
	}

	.apply-ready {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8125rem;
		color: var(--success);
		margin: 0;
	}

	.force-toggle {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-secondary);
		cursor: pointer;
	}

	.force-toggle input {
		accent-color: var(--error);
		cursor: pointer;
	}

	.apply-confirm-actions {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}
</style>
