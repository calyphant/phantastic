<!-- src/lib/components/backups/ScheduleForm.svelte -->
<script lang="ts">
	import {
		upsertBackupSchedule,
		getBackupSchedule,
		deleteBackupSchedule,
		type BackupSchedule,
	} from '$lib/api/backups';
	import { formatCron } from '$lib/utils/format';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import { onMount } from 'svelte';

	interface Props {
		connectionId: string;
		onUpdated?: () => void;
	}

	let { connectionId, onUpdated }: Props = $props();

	let schedule    = $state<BackupSchedule | null>(null);
	let loading     = $state(true);
	let saving      = $state(false);
	let deleting    = $state(false);
	let showForm    = $state(false);

	// Form state
	let cronPreset    = $state('0 3 * * *');
	let customCron    = $state('');
	let useCustom     = $state(false);
	let labelTemplate = $state('auto_{date}');
	let format        = $state<'calyph' | 'sql'>('calyph');
	let schemaOnly    = $state(false);

	const PRESETS = [
		{ label: 'Daily at 3 AM',     cron: '0 3 * * *' },
		{ label: 'Daily at midnight', cron: '0 0 * * *' },
		{ label: 'Weekly (Sunday)',   cron: '0 3 * * 0' },
		{ label: 'Every 6 hours',     cron: '0 */6 * * *' },
		{ label: 'Custom',            cron: '' },
	];

	const finalCron    = $derived(useCustom ? customCron : cronPreset);
	const cronReadable = $derived(finalCron ? formatCron(finalCron) : '');

	onMount(async () => {
		try {
			schedule = await getBackupSchedule(connectionId);
			// Pre-fill form from existing schedule
			if (schedule) {
				cronPreset    = schedule.cron;
				labelTemplate = schedule.label_template;
				format        = schedule.format;
				schemaOnly    = schedule.schema_only;
			}
		} catch {
			// No schedule yet
		} finally {
			loading = false;
		}
	});

	async function handleSave() {
		if (!finalCron.trim()) { toasts.warning('Cron expression is required'); return; }
		saving = true;
		try {
			await upsertBackupSchedule(connectionId, {
				cron: finalCron.trim(),
				label_template: labelTemplate.trim(),
				format,
				schema_only: schemaOnly,
			});
			schedule = await getBackupSchedule(connectionId);
			toasts.success('Backup schedule saved');
			showForm = false;
			onUpdated?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to save schedule');
		} finally {
			saving = false;
		}
	}

	async function handleDelete() {
		deleting = true;
		try {
			await deleteBackupSchedule(connectionId);
			schedule = null;
			toasts.success('Schedule deleted');
			onUpdated?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to delete schedule');
		} finally {
			deleting = false;
		}
	}
</script>

<div class="schedule-form">
	{#if loading}
		<div class="sf-loading">Loading schedule…</div>

	{:else if schedule && !showForm}
		<!-- Existing schedule display -->
		<div class="sf-existing">
			<div class="sf-existing-info">
				<div class="sf-existing-top">
					<span class="sf-sched-label">{formatCron(schedule.cron)}</span>
					<span class="sf-sched-cron">{schedule.cron}</span>
					<span class="sf-enabled-badge" class:enabled={schedule.enabled}>
						{schedule.enabled ? 'Active' : 'Paused'}
					</span>
				</div>
				<div class="sf-existing-meta">
					<span>Format: <strong>{schedule.format.toUpperCase()}</strong></span>
					{#if schedule.schema_only}<span>Schema only</span>{/if}
					{#if schedule.next_run}
						<span>Next: <strong>{new Date(schedule.next_run).toLocaleString()}</strong></span>
					{/if}
				</div>
			</div>
			<div class="sf-existing-actions">
				<Button variant="secondary" size="sm" onclick={() => (showForm = true)}>Edit</Button>
				<Button variant="danger-ghost" size="sm" loading={deleting} onclick={handleDelete}>Delete</Button>
			</div>
		</div>

	{:else}
		<!-- Schedule form -->
		<div class="sf-form-fields">
			<div class="sf-field">
				<span class="label">Frequency</span>
				<div class="sf-presets">
					{#each PRESETS as preset (preset.label)}
						<label class="sf-preset" class:active={!useCustom && cronPreset === preset.cron || (preset.cron === '' && useCustom)}>
							<input type="radio" class="sr-only"
								checked={!useCustom && cronPreset === preset.cron || (preset.cron === '' && useCustom)}
								onchange={() => {
									if (preset.cron === '') { useCustom = true; }
									else { useCustom = false; cronPreset = preset.cron; }
								}}
							/>
							{preset.label}
						</label>
					{/each}
				</div>
				{#if useCustom}
					<input
						type="text"
						class="input input-mono sf-custom-cron"
						placeholder="0 3 * * *"
						bind:value={customCron}
					/>
				{/if}
				{#if cronReadable}
					<p class="sf-cron-preview">{cronReadable}</p>
				{/if}
			</div>

			<Input label="Label template" bind:value={labelTemplate} hint="Use {'{date}'} for the current date" class="input-mono" />

			<div class="sf-row">
				<div class="sf-field">
					<label class="label" for="sf-format">Format</label>
					<select id="sf-format" class="input" bind:value={format}>
						<option value="calyph">.calyph (recommended)</option>
						<option value="sql">.sql</option>
					</select>
				</div>
				<label class="sf-check">
					<input type="checkbox" bind:checked={schemaOnly} />
					<span>Schema only</span>
				</label>
			</div>
		</div>

		<div class="sf-footer">
			{#if schedule}
				<Button variant="ghost" onclick={() => (showForm = false)}>Cancel</Button>
			{/if}
			<Button variant="primary" loading={saving} onclick={handleSave}>
				{schedule ? 'Update schedule' : 'Enable schedule'}
			</Button>
		</div>
	{/if}
</div>

<style>
	.schedule-form { display: flex; flex-direction: column; }
	.sf-loading { padding: 16px; font-size: 0.75rem; color: var(--text-muted); }

	/* Existing schedule */
	.sf-existing {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 16px;
		background: var(--surface-subtle);
		border-radius: var(--radius-md);
		margin: 0;
	}

	.sf-existing-info { display: flex; flex-direction: column; gap: 5px; }
	.sf-existing-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
	.sf-sched-label { font-size: 0.875rem; font-weight: 600; color: var(--text-primary); }
	.sf-sched-cron { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted); }

	.sf-enabled-badge {
		font-size: 0.5625rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		padding: 2px 6px;
		border-radius: 999px;
		background: var(--error-subtle);
		color: var(--error);
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
	}
	.sf-enabled-badge.enabled {
		background: var(--success-subtle);
		color: var(--success);
		border-color: color-mix(in srgb, var(--success) 25%, transparent);
	}

	.sf-existing-meta {
		display: flex;
		gap: 12px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		flex-wrap: wrap;
	}
	.sf-existing-meta strong { color: var(--text-primary); font-weight: 500; }
	.sf-existing-actions { display: flex; gap: 6px; flex-shrink: 0; }

	/* Form */
	.sf-form-fields { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
	.sf-field { display: flex; flex-direction: column; gap: 6px; }
	.sf-row { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: end; }

	.sf-presets {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
	}

	.sf-preset {
		display: inline-flex;
		align-items: center;
		padding: 4px 10px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 80ms, color 80ms, border-color 80ms;
	}
	.sf-preset.active { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }
	.sf-preset:hover:not(.active) { background: var(--surface-subtle); }

	.sf-custom-cron { margin-top: 4px; }

	.sf-cron-preview {
		font-size: 0.6875rem;
		color: var(--success);
		margin: 2px 0 0;
		font-style: italic;
	}

	.sf-check { display: flex; align-items: center; gap: 6px; font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer; padding-bottom: 8px; white-space: nowrap; }
	.sf-check input { accent-color: var(--brand); }

	.sf-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
