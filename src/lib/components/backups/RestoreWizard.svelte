<!-- src/lib/components/backups/RestoreWizard.svelte -->
<script lang="ts">
	import {
		restoreBackupPhase1,
		restoreBackupPhase2,
		type Backup,
		type ConflictReport,
		type RestoreStrategy,
	} from '$lib/api/backups';
	import { toasts } from '$lib/stores/toasts.svelte';
	import ConflictReportTable from './ConflictReportTable.svelte';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		backup: Backup;
		connectionId: string;
		onRestored: () => void;
		onCancel: () => void;
	}

	let { backup, connectionId, onRestored, onCancel }: Props = $props();

	type Step = 'confirm' | 'scanning' | 'review' | 'restoring' | 'done';

	let step           = $state<Step>('confirm');
	let sessionId      = $state('');
	let hasConflicts   = $state(false);
	let conflictReport = $state<ConflictReport>({});
	let strategy       = $state<RestoreStrategy>('skip');
	let overrides      = $state<Record<string, Record<string, 'skip' | 'overwrite'>>>({});
	let restoreResult  = $state<{ restored_tables: string[]; skipped_rows: Record<string, number>; audit_warning: boolean } | null>(null);
	let error          = $state('');

	const STRATEGIES: { value: RestoreStrategy; label: string; desc: string }[] = [
		{ value: 'skip',      label: 'Skip',      desc: 'Keep existing rows, only insert new ones'       },
		{ value: 'overwrite', label: 'Overwrite',  desc: 'Replace existing rows with backup versions'    },
		{ value: 'review',    label: 'Review',     desc: 'Choose action per conflicting row individually' },
	];

	async function handleScan() {
		step  = 'scanning';
		error = '';
		try {
			const res = await restoreBackupPhase1(connectionId, backup.id);
			sessionId      = res.restore_session_id;
			hasConflicts   = res.has_conflicts;
			conflictReport = res.conflict_report;
			step = 'review';
		} catch (e: unknown) {
			error = e instanceof Error ? e.message : 'Scan failed';
			step  = 'confirm';
		}
	}

	async function handleRestore() {
		step  = 'restoring';
		error = '';
		try {
			const res = await restoreBackupPhase2(connectionId, backup.id, {
				strategy,
				restore_session_id: sessionId,
				per_row_overrides: strategy === 'review' ? overrides : undefined,
			});
			restoreResult = {
				restored_tables: res.restored_tables,
				skipped_rows:    res.skipped_rows,
				audit_warning:   res.audit_warning,
			};
			step = 'done';
			if (res.audit_warning) {
				toasts.warning('Restore completed with audit warnings');
			} else {
				toasts.success(`Restored ${res.restored_tables.length} table${res.restored_tables.length !== 1 ? 's' : ''}`);
			}
		} catch (e: unknown) {
			error = e instanceof Error ? e.message : 'Restore failed';
			step  = 'review';
		}
	}

	function handleOverrideChange(table: string, pk: string, action: 'skip' | 'overwrite') {
		overrides = {
			...overrides,
			[table]: { ...(overrides[table] ?? {}), [pk]: action },
		};
	}
</script>

<div class="restore-wizard">
	<div class="rw-header">
		<div class="rw-steps" aria-label="Progress">
			{#each ([
				['confirm',   'Confirm'],
				['scanning',  'Scan'],
				['review',    'Strategy'],
				['restoring', 'Restore'],
				['done',      'Done'],
			] as const) as [s, label], i (s)}
				<span class="rw-step" class:active={step === s} class:done={(['confirm','scanning','review','restoring','done'] as const).indexOf(step) > i}>
					<span class="rw-step-dot" aria-hidden="true"></span>
					<span class="rw-step-label">{label}</span>
				</span>
			{/each}
		</div>
	</div>

	<div class="rw-body">
		<!-- Step 1: Confirm -->
		{#if step === 'confirm'}
			<div class="rw-section">
				<div class="rw-backup-info">
					<div class="rw-info-row">
						<span class="rw-info-label">Backup</span>
						<span class="rw-info-val">{backup.label}</span>
					</div>
					<div class="rw-info-row">
						<span class="rw-info-label">Format</span>
						<span class="rw-info-val">{backup.format.toUpperCase()}</span>
					</div>
					{#if backup.total_rows}
						<div class="rw-info-row">
							<span class="rw-info-label">Rows</span>
							<span class="rw-info-val">{backup.total_rows.toLocaleString()}</span>
						</div>
					{/if}
				</div>

				<div class="rw-warning">
					<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
						<line x1="12" y1="9" x2="12" y2="13"/>
						<line x1="12" y1="17" x2="12.01" y2="17"/>
					</svg>
					<p>Restoring will modify the current database. Calyphant will first scan for conflicts. Existing data will only be changed based on your chosen strategy.</p>
				</div>

				{#if error}
					<div class="rw-error">{error}</div>
				{/if}
			</div>

		<!-- Step 2: Scanning -->
		{:else if step === 'scanning'}
			<div class="rw-scanning">
				<svg class="animate-spin rw-scan-icon" xmlns="http://www.w3.org/2000/svg" width="32" height="32"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
				<p class="rw-scan-text">Scanning for conflicts…</p>
				<p class="rw-scan-hint">This checks existing rows against the backup without modifying anything.</p>
			</div>

		<!-- Step 3: Strategy + conflicts -->
		{:else if step === 'review'}
			<div class="rw-section">
				{#if hasConflicts}
					<ConflictReportTable
						report={conflictReport}
						{strategy}
						{overrides}
						onOverrideChange={handleOverrideChange}
					/>
				{:else}
					<div class="rw-no-conflicts">
						<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<polyline points="20 6 9 17 4 12"/>
						</svg>
						<span>No conflicts detected. All rows are new.</span>
					</div>
				{/if}

				{#if hasConflicts}
					<div class="rw-strategy">
						<span class="rw-strategy-label">Conflict strategy</span>
						<div class="rw-strategies">
							{#each STRATEGIES as s (s.value)}
								<label class="rw-strategy-opt" class:active={strategy === s.value}>
									<input type="radio" bind:group={strategy} value={s.value} class="sr-only" />
									<span class="rw-strat-label">{s.label}</span>
									<span class="rw-strat-desc">{s.desc}</span>
								</label>
							{/each}
						</div>
					</div>
				{/if}

				{#if error}
					<div class="rw-error">{error}</div>
				{/if}
			</div>

		<!-- Step 4: Restoring -->
		{:else if step === 'restoring'}
			<div class="rw-scanning">
				<svg class="animate-spin rw-scan-icon" xmlns="http://www.w3.org/2000/svg" width="32" height="32"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
				<p class="rw-scan-text">Restoring data…</p>
				<p class="rw-scan-hint">Please don't close this window.</p>
			</div>

		<!-- Step 5: Done -->
		{:else if step === 'done' && restoreResult}
			<div class="rw-done">
				<span class="rw-done-icon" aria-hidden="true">
					<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round">
						<polyline points="20 6 9 17 4 12"/>
					</svg>
				</span>
				<h3 class="rw-done-title">Restore complete</h3>

				{#if restoreResult.audit_warning}
					<div class="rw-audit-warn">
						Post-restore audit detected inconsistencies. Data was still restored — review your data.
					</div>
				{/if}

				<div class="rw-done-stats">
					<div class="rw-done-stat">
						<span class="rw-done-num">{restoreResult.restored_tables.length}</span>
						<span class="rw-done-label">tables restored</span>
					</div>
					{#if Object.keys(restoreResult.skipped_rows).length > 0}
						<div class="rw-done-stat">
							<span class="rw-done-num">
								{Object.values(restoreResult.skipped_rows).reduce((a, b) => a + b, 0)}
							</span>
							<span class="rw-done-label">rows skipped</span>
						</div>
					{/if}
				</div>
			</div>
		{/if}
	</div>

	<!-- Footer actions -->
	<div class="rw-footer">
		{#if step === 'confirm'}
			<Button variant="ghost" onclick={onCancel}>Cancel</Button>
			<Button variant="primary" onclick={handleScan}>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
				</svg>
				Scan for conflicts
			</Button>

		{:else if step === 'review'}
			<Button variant="ghost" onclick={onCancel}>Cancel</Button>
			<Button variant="danger" onclick={handleRestore}>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="1 4 1 10 7 10"/>
					<path d="M3.51 15a9 9 0 1 0 .49-3.84"/>
				</svg>
				Restore backup
			</Button>

		{:else if step === 'done'}
			<Button variant="primary" onclick={onRestored}>Done</Button>
		{/if}
	</div>
</div>

<style>
	.restore-wizard { display: flex; flex-direction: column; height: 100%; }

	.rw-header {
		padding: 14px 20px;
		border-bottom: 1px solid var(--border);
		background: var(--surface-subtle);
		flex-shrink: 0;
	}

	.rw-steps {
		display: flex;
		align-items: center;
		gap: 0;
	}

	.rw-step {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.rw-step:not(:last-child)::after {
		content: '›';
		margin: 0 8px;
		color: var(--border-strong);
	}

	.rw-step.active { color: var(--brand); font-weight: 600; }
	.rw-step.done   { color: var(--success); }

	.rw-step-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: currentColor;
		flex-shrink: 0;
	}

	.rw-body { flex: 1; overflow-y: auto; padding: 20px; }

	/* Confirm */
	.rw-section { display: flex; flex-direction: column; gap: 14px; }

	.rw-backup-info {
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
	}

	.rw-info-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--border);
	}
	.rw-info-row:last-child { border-bottom: none; }

	.rw-info-label { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-muted); min-width: 60px; }
	.rw-info-val   { font-size: 0.8125rem; color: var(--text-primary); font-family: var(--font-mono); }

	.rw-warning {
		display: flex;
		gap: 10px;
		padding: 12px 14px;
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		border-radius: var(--radius-md);
		color: var(--warning);
	}
	.rw-warning svg { flex-shrink: 0; margin-top: 1px; }
	.rw-warning p { font-size: 0.8125rem; margin: 0; line-height: 1.5; color: var(--text-secondary); }

	.rw-error {
		padding: 10px 12px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		color: var(--error);
	}

	/* Scanning/Restoring */
	.rw-scanning {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		padding: 40px 20px;
		text-align: center;
	}

	.rw-scan-icon { color: var(--brand); }
	.rw-scan-text { font-size: 1rem; font-weight: 600; color: var(--text-primary); margin: 0; }
	.rw-scan-hint { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }

	/* No conflicts */
	.rw-no-conflicts {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 14px;
		background: var(--success-subtle);
		border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.875rem;
		color: var(--success);
		font-weight: 500;
	}

	/* Strategy */
	.rw-strategy { display: flex; flex-direction: column; gap: 8px; }
	.rw-strategy-label { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); }
	.rw-strategies { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }

	.rw-strategy-opt {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 10px 12px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		transition: border-color 80ms, background 80ms;
	}
	.rw-strategy-opt.active { border-color: var(--brand); background: var(--brand-subtle); }

	.rw-strat-label { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); }
	.rw-strat-desc  { font-size: 0.6875rem; color: var(--text-muted); line-height: 1.3; }

	/* Done */
	.rw-done { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 20px 0; text-align: center; }

	.rw-done-icon {
		width: 56px; height: 56px;
		border-radius: 50%;
		background: var(--success-subtle);
		color: var(--success);
		display: flex; align-items: center; justify-content: center;
	}

	.rw-done-title { font-size: 1.125rem; font-weight: 700; color: var(--text-primary); margin: 0; }

	.rw-audit-warn {
		padding: 10px 14px;
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.75rem;
		color: var(--warning);
		max-width: 400px;
	}

	.rw-done-stats { display: flex; gap: 24px; }
	.rw-done-stat { display: flex; flex-direction: column; align-items: center; gap: 2px; }
	.rw-done-num { font-size: 1.5rem; font-weight: 700; color: var(--text-primary); font-family: var(--font-mono); }
	.rw-done-label { font-size: 0.6875rem; color: var(--text-muted); }

	/* Footer */
	.rw-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 14px 20px; border-top: 1px solid var(--border); flex-shrink: 0; }
</style>
