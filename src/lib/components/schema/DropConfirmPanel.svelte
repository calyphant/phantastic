<!-- src/lib/components/schema/DropConfirmPanel.svelte -->
<script lang="ts">
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		objectType: 'table' | 'column' | 'index' | 'constraint' | 'enum';
		objectName: string;
		confirmToken?: string | null;
		/** Whether CASCADE is available for this drop */
		allowCascade?: boolean;
		dropping?: boolean;
		onConfirm: (cascade: boolean) => void;
		onCancel: () => void;
	}

	let {
		objectType,
		objectName,
		confirmToken,
		allowCascade = true,
		dropping = false,
		onConfirm,
		onCancel,
	}: Props = $props();

	let cascade = $state(false);
	let typedToken = $state('');

	const labels: Record<string, string> = {
		table:      'table',
		column:     'column',
		index:      'index',
		constraint: 'constraint',
		enum:       'enum type',
	};

	const warnings: Record<string, string> = {
		table:      'All rows and dependent objects will be permanently deleted.',
		column:     'All data in this column will be permanently lost.',
		index:      'The index will be rebuilt if you create it again.',
		constraint: 'Data that violates this constraint will no longer be checked.',
		enum:       'Columns using this type must be altered or dropped first.',
	};
</script>

<div class="drop-confirm-panel">
	<div class="dcp-icon" aria-hidden="true">
		<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="1.8"
			stroke-linecap="round" stroke-linejoin="round">
			<polyline points="3 6 5 6 21 6"/>
			<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
			<path d="M10 11v6M14 11v6"/>
			<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
		</svg>
	</div>

	<div class="dcp-body">
		<h3 class="dcp-title">Drop {labels[objectType]}?</h3>
		<p class="dcp-desc">
			You are about to permanently drop <code class="dcp-name">{objectName}</code>.
			{warnings[objectType]}
		</p>

		{#if allowCascade && objectType !== 'index'}
			<label class="dcp-cascade">
				<input type="checkbox" bind:checked={cascade} />
				<span>
					<strong>Cascade</strong> — also drop dependent objects
				</span>
			</label>
		{/if}

		{#if confirmToken}
			<div class="dcp-token">
				<label for="dcp-token-input">Type <strong>{confirmToken}</strong> to confirm:</label>
				<input class="input" id="dcp-token-input" type="text" bind:value={typedToken} />
			</div>
		{/if}
	</div>

	<div class="dcp-actions">
		<Button variant="ghost" onclick={onCancel} disabled={dropping}>Cancel</Button>
		<Button variant="danger" loading={dropping} disabled={!!(confirmToken && typedToken !== confirmToken)} onclick={() => onConfirm(cascade)}>
			Drop {labels[objectType]}
		</Button>
	</div>
</div>

<style>
	.drop-confirm-panel {
		background: color-mix(in srgb, var(--error) 4%, var(--surface));
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.dcp-icon {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--error-subtle);
		color: var(--error);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.dcp-body { display: flex; flex-direction: column; gap: 6px; }

	.dcp-title {
		font-size: 0.9375rem;
		font-weight: 700;
		color: var(--text-primary);
		margin: 0;
	}

	.dcp-desc {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		line-height: 1.5;
		margin: 0;
	}

	.dcp-name {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		color: var(--text-primary);
		font-weight: 600;
		background: none;
		border: none;
		padding: 0;
	}

	.dcp-cascade {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		margin-top: 4px;
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.dcp-cascade input { accent-color: var(--error); margin-top: 2px; cursor: pointer; }
	.dcp-cascade strong { color: var(--text-primary); font-weight: 600; }

	.dcp-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
