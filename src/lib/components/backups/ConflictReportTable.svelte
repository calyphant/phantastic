<!-- src/lib/components/backups/ConflictReportTable.svelte -->
<script lang="ts">
	import type { ConflictReport } from '$lib/api/backups';
	import type { RestoreStrategy } from '$lib/api/backups';

	interface Props {
		report: ConflictReport;
		strategy: RestoreStrategy;
		/** Per-row overrides: { tableName: { pk: 'skip' | 'overwrite' } } */
		overrides?: Record<string, Record<string, 'skip' | 'overwrite'>>;
		onOverrideChange?: (table: string, pk: string, action: 'skip' | 'overwrite') => void;
	}

	let { report, strategy, overrides = {}, onOverrideChange }: Props = $props();

	const tables = $derived(Object.entries(report));
	const totalConflicts = $derived(tables.reduce((sum, [, v]) => sum + v.conflicting_count, 0));
</script>

<div class="crt">
	<div class="crt-header">
		<span class="crt-title">Conflict Report</span>
		<span class="crt-total">{totalConflicts} conflicting row{totalConflicts !== 1 ? 's' : ''} across {tables.length} table{tables.length !== 1 ? 's' : ''}</span>
	</div>

	{#each tables as [tableName, info] (tableName)}
		<div class="crt-table">
			<div class="crt-table-header">
				<code class="crt-table-name">{tableName}</code>
				<div class="crt-table-counts">
					<span class="crt-new">{info.new_rows} new</span>
					<span class="crt-conflict">{info.conflicting_count} conflicting</span>
				</div>
			</div>

			{#if strategy === 'review' && info.conflicting_pks.length > 0}
				<div class="crt-pks">
					<div class="crt-pk-header">
						<span>Primary key</span>
						<span>Action</span>
					</div>
					{#each info.conflicting_pks as pk (pk)}
						{@const pkStr = String(pk)}
						{@const override = overrides[tableName]?.[pkStr]}
						<div class="crt-pk-row">
							<code class="crt-pk-val">{pkStr}</code>
							<div class="crt-pk-actions">
								<label class="crt-pk-action" class:active={override === 'skip' || !override}>
									<input type="radio"
										name="row-{tableName}-{pkStr}"
										value="skip"
										checked={override === 'skip'}
										onchange={() => onOverrideChange?.(tableName, pkStr, 'skip')}
										class="sr-only"
									/>
									Skip
								</label>
								<label class="crt-pk-action" class:active={override === 'overwrite'}>
									<input type="radio"
										name="row-{tableName}-{pkStr}"
										value="overwrite"
										checked={override === 'overwrite'}
										onchange={() => onOverrideChange?.(tableName, pkStr, 'overwrite')}
										class="sr-only"
									/>
									Overwrite
								</label>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/each}
</div>

<style>
	.crt {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.crt-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
	}

	.crt-title { font-size: 0.8125rem; font-weight: 600; color: var(--text-secondary); }
	.crt-total { font-size: 0.75rem; color: var(--text-muted); }

	.crt-table { border-bottom: 1px solid var(--border); }
	.crt-table:last-child { border-bottom: none; }

	.crt-table-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 14px;
		background: color-mix(in srgb, var(--warning) 4%, var(--surface));
	}

	.crt-table-name {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
	}

	.crt-table-counts { display: flex; gap: 8px; }

	.crt-new { font-size: 0.6875rem; color: var(--success); font-weight: 500; }
	.crt-conflict { font-size: 0.6875rem; color: var(--warning); font-weight: 500; }

	.crt-pks { padding: 8px 14px; display: flex; flex-direction: column; gap: 4px; }

	.crt-pk-header {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 8px;
		padding: 3px 0;
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.crt-pk-row {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 8px;
		align-items: center;
		padding: 4px 0;
		border-top: 1px solid var(--border);
	}

	.crt-pk-val {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.crt-pk-actions { display: flex; gap: 4px; }

	.crt-pk-action {
		padding: 3px 8px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 60ms, color 60ms, border-color 60ms;
	}

	.crt-pk-action.active { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }
</style>
