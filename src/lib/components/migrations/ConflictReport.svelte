<!-- src/lib/components/migrations/ConflictReport.svelte -->
<script lang="ts">
	import type { MigrationConflict, ConflictResolutionStrategy } from '$lib/api/migrations';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		conflicts: MigrationConflict[];
		availableStrategies?: ConflictResolutionStrategy[];
		onresolve?: (conflictId: string, strategy: ConflictResolutionStrategy, targetId?: string) => void;
		resolving?: string | null;
	}

	let {
		conflicts,
		availableStrategies = ['accept', 'rebase', 'skip', 'squash'],
		onresolve,
		resolving = null,
	}: Props = $props();

	const strategyMeta: Record<ConflictResolutionStrategy, { label: string; desc: string; variant: 'brand' | 'warning' | 'neutral' | 'error' }> = {
		accept:  { label: 'Accept',  desc: 'Clear conflict, allow apply as-is',     variant: 'brand' },
		rebase:  { label: 'Rebase',  desc: 'Move after another migration',           variant: 'warning' },
		skip:    { label: 'Skip',    desc: 'Mark as applied without running SQL',    variant: 'neutral' },
		squash:  { label: 'Squash',  desc: 'Merge into another migration',           variant: 'error' },
	};

	let expandedIdx = $state<number | null>(null);
	let selectedStrategy = $state<Record<string, ConflictResolutionStrategy>>({});

	function toggleExpand(i: number) {
		expandedIdx = expandedIdx === i ? null : i;
	}

	function handleResolve(c: MigrationConflict) {
		const strategy = selectedStrategy[c.migration_id] ?? 'accept';
		onresolve?.(c.migration_id, strategy);
	}
</script>

<div class="conflict-report">
	<div class="cr-header">
		<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
			<line x1="12" y1="9" x2="12" y2="13"/>
			<line x1="12" y1="17" x2="12.01" y2="17"/>
		</svg>
		<span class="cr-title">{conflicts.length} conflict{conflicts.length !== 1 ? 's' : ''} detected</span>
	</div>

	<div class="cr-list">
		{#each conflicts as c, i (c.migration_id)}
			<div class="cr-item" class:expanded={expandedIdx === i}>
				<button class="cr-item-header" onclick={() => toggleExpand(i)} aria-expanded={expandedIdx === i}>
					<div class="cr-item-info">
						<span class="cr-migration-label">{c.migration_label}</span>
						<span class="cr-conflict-type">
							<Badge variant="error">{c.conflict_type.replace(/_/g, ' ')}</Badge>
						</span>
					</div>
					<svg class="cr-chevron" class:open={expandedIdx === i}
						xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="6 9 12 15 18 9"/>
					</svg>
				</button>

				{#if expandedIdx === i}
					<div class="cr-item-body">
						<p class="cr-description">{c.description}</p>

						{#if c.affected_objects.length > 0}
							<div class="cr-objects">
								<span class="cr-objects-label">Affected objects</span>
								<div class="cr-object-pills">
									{#each c.affected_objects as obj (obj)}
										<code class="cr-object-pill">{obj}</code>
									{/each}
								</div>
							</div>
						{/if}

						<div class="cr-blocker">
							<span class="cr-blocker-label">Blocked by</span>
							<span class="cr-blocker-name">{c.blocker_label}</span>
							<code class="cr-blocker-version">{c.blocker_version}</code>
						</div>

						{#if onresolve}
							<div class="cr-resolve">
								<span class="cr-resolve-label">Resolution strategy</span>
								<div class="cr-strategies">
									{#each availableStrategies as strategy (strategy)}
										{@const meta = strategyMeta[strategy]}
										<label
											class="cr-strategy-option"
											class:active={selectedStrategy[c.migration_id] === strategy || (!selectedStrategy[c.migration_id] && strategy === 'accept')}
										>
											<input
												type="radio"
												name="strategy-{c.migration_id}"
												value={strategy}
												checked={selectedStrategy[c.migration_id] === strategy || (!selectedStrategy[c.migration_id] && strategy === 'accept')}
												onchange={() => (selectedStrategy[c.migration_id] = strategy)}
												class="sr-only"
											/>
											<span class="cr-strategy-label">{meta.label}</span>
											<span class="cr-strategy-desc">{meta.desc}</span>
										</label>
									{/each}
								</div>

								<button
									class="btn btn-sm btn-danger"
									onclick={() => handleResolve(c)}
									disabled={resolving === c.migration_id}
								>
									{#if resolving === c.migration_id}
										<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
											viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
											stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
										</svg>
										Resolving…
									{:else}
										Resolve conflict
									{/if}
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
	</div>
</div>

<style>
	.conflict-report {
		background: color-mix(in srgb, var(--error) 4%, var(--surface));
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.cr-header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		background: color-mix(in srgb, var(--error) 8%, var(--surface-subtle));
		border-bottom: 1px solid color-mix(in srgb, var(--error) 20%, transparent);
		color: var(--error);
	}

	.cr-title {
		font-size: 0.8125rem;
		font-weight: 600;
	}

	.cr-list {
		display: flex;
		flex-direction: column;
	}

	.cr-item {
		border-bottom: 1px solid color-mix(in srgb, var(--error) 15%, transparent);
	}

	.cr-item:last-child {
		border-bottom: none;
	}

	.cr-item-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		padding: 10px 14px;
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		transition: background 80ms ease;
	}

	.cr-item-header:hover { background: color-mix(in srgb, var(--error) 4%, transparent); }

	.cr-item-info {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.cr-migration-label {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cr-conflict-type { flex-shrink: 0; }

	.cr-chevron {
		flex-shrink: 0;
		color: var(--text-muted);
		transition: transform 180ms var(--ease-out);
	}
	.cr-chevron.open { transform: rotate(180deg); }

	.cr-item-body {
		padding: 12px 14px;
		border-top: 1px solid color-mix(in srgb, var(--error) 10%, transparent);
		display: flex;
		flex-direction: column;
		gap: 12px;
		background: color-mix(in srgb, var(--error) 2%, var(--surface));
	}

	.cr-description {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		line-height: 1.5;
		margin: 0;
	}

	.cr-objects {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.cr-objects-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.cr-object-pills {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}

	.cr-object-pill {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 2px 7px;
		color: var(--text-primary);
	}

	.cr-blocker {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.cr-blocker-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.cr-blocker-name {
		font-weight: 500;
		color: var(--text-primary);
	}

	.cr-blocker-version {
		font-family: var(--font-mono);
		font-size: 0.625rem;
		background: none;
		border: none;
		padding: 0;
		color: var(--text-muted);
	}

	/* Resolution */
	.cr-resolve {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.cr-resolve-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.cr-strategies {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 6px;
	}

	.cr-strategy-option {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 10px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		transition: border-color 100ms ease, background 100ms ease;
	}

	.cr-strategy-option.active {
		border-color: var(--brand);
		background: var(--brand-subtle);
	}

	.cr-strategy-label {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.cr-strategy-desc {
		font-size: 0.625rem;
		color: var(--text-muted);
		line-height: 1.3;
	}
</style>
