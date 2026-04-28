<!-- src/lib/components/migrations/CreateMigrationForm.svelte -->
<script lang="ts">
	import { createMigration } from '$lib/api/migrations';
	import type { Migration } from '$lib/api/migrations';
	import { CalyphantError } from '$lib/api/client';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';

	interface Props {
		connectionId: string;
		onCreated: (migration: Migration) => void;
		onCancel?: () => void;
	}

	let { connectionId, onCreated, onCancel }: Props = $props();

	let label        = $state('');
	let upSql        = $state('');
	let downSql      = $state('');
	let showDownSql  = $state(false);
	let submitting   = $state(false);
	let errors       = $state<{ label?: string; up_sql?: string; form?: string }>({});

	const canSubmit = $derived(label.trim().length > 0 && upSql.trim().length > 0 && !submitting);

	// SQL templates
	function insertTemplate(template: string) {
		upSql = template;
	}

	const TEMPLATES = [
		{
			label: 'Create table',
			sql: `CREATE TABLE table_name (\n  id BIGSERIAL PRIMARY KEY,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);`,
		},
		{
			label: 'Add column',
			sql: `ALTER TABLE table_name\n  ADD COLUMN column_name TEXT;`,
		},
		{
			label: 'Add index',
			sql: `CREATE INDEX CONCURRENTLY idx_table_column\n  ON table_name (column_name);`,
		},
		{
			label: 'Add FK',
			sql: `ALTER TABLE child_table\n  ADD CONSTRAINT fk_child_parent\n  FOREIGN KEY (parent_id)\n  REFERENCES parent_table(id)\n  ON DELETE CASCADE;`,
		},
	];

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errors = {};

		if (!label.trim()) { errors = { label: 'Label is required' }; return; }
		if (!upSql.trim())  { errors = { up_sql: 'UP SQL is required' }; return; }

		submitting = true;
		try {
			const migration = await createMigration(connectionId, {
				label: label.trim(),
				up_sql: upSql.trim(),
				down_sql: downSql.trim() || undefined,
				generated_by: 'manual',
			});
			toasts.success('Migration created', { description: migration.syntax_valid ? undefined : 'SQL syntax warning — review before applying.' });
			onCreated(migration);
		} catch (err) {
			if (err instanceof CalyphantError) {
				errors = { form: err.message };
			} else {
				errors = { form: 'Failed to create migration' };
			}
		} finally {
			submitting = false;
		}
	}
</script>

<form class="create-migration-form" onsubmit={handleSubmit} novalidate>
	<div class="form-body">
		<!-- Label -->
		<Input
			label="Migration label"
			placeholder="e.g. add_users_email_index"
			bind:value={label}
			error={errors.label}
			hint="A short, descriptive slug. Will be prefixed with a version timestamp."
		/>

		<!-- UP SQL -->
		<div class="sql-field">
			<div class="sql-field-header">
				<label class="label" for="up-sql">UP SQL <span class="required">*</span></label>
				<div class="template-btns">
					{#each TEMPLATES as t (t.label)}
						<button
							type="button"
							class="template-btn"
							onclick={() => insertTemplate(t.sql)}
							title={t.sql}
						>{t.label}</button>
					{/each}
				</div>
			</div>
			<textarea
				id="up-sql"
				class="sql-textarea {errors.up_sql ? 'input-error' : ''}"
				placeholder="-- Write your SQL migration here&#10;ALTER TABLE ..."
				bind:value={upSql}
				rows={8}
				spellcheck="false"
				autocomplete="off"
			></textarea>
			{#if errors.up_sql}
				<p class="field-error">{errors.up_sql}</p>
			{/if}
		</div>

		<!-- DOWN SQL (collapsible) -->
		<div class="down-sql-section">
			<button
				type="button"
				class="down-sql-toggle"
				onclick={() => (showDownSql = !showDownSql)}
				aria-expanded={showDownSql}
			>
				<svg
					xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
					class:open={showDownSql}
					style="transition: transform 180ms var(--ease-out); {showDownSql ? 'transform: rotate(90deg)' : ''}"
				>
					<polyline points="9 18 15 12 9 6"/>
				</svg>
				DOWN SQL (rollback)
				<span class="optional-tag">optional</span>
			</button>

			{#if showDownSql}
				<textarea
					class="sql-textarea"
					placeholder="-- SQL to undo this migration&#10;DROP TABLE ..."
					bind:value={downSql}
					rows={5}
					spellcheck="false"
					autocomplete="off"
					aria-label="DOWN SQL"
				></textarea>
				<p class="hint-text">Run when rolling back this migration. Leave empty if rollback is not needed.</p>
			{/if}
		</div>

		{#if errors.form}
			<div class="form-error-banner" role="alert">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				{errors.form}
			</div>
		{/if}
	</div>

	<div class="form-footer">
		{#if onCancel}
			<Button variant="ghost" type="button" onclick={onCancel}>Cancel</Button>
		{/if}
		<Button variant="primary" type="submit" loading={submitting} disabled={!canSubmit}>
			Create migration
		</Button>
	</div>
</form>

<style>
	.create-migration-form {
		display: flex;
		flex-direction: column;
		height: 100%;
	}

	.form-body {
		flex: 1;
		overflow-y: auto;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	/* SQL textarea */
	.sql-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.sql-field-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.required { color: var(--error); }

	.template-btns {
		display: flex;
		gap: 4px;
		flex-wrap: wrap;
	}

	.template-btn {
		padding: 2px 8px;
		font-size: 0.625rem;
		font-weight: 500;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-muted);
		transition: color 100ms ease, background 100ms ease, border-color 100ms ease;
	}

	.template-btn:hover {
		color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 40%, transparent);
		background: var(--brand-subtle);
	}

	.sql-textarea {
		width: 100%;
		padding: 10px 12px;
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		color: var(--text-primary);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		outline: none;
		resize: vertical;
		line-height: 1.7;
		tab-size: 2;
		transition: border-color 120ms ease, box-shadow 120ms ease;
	}

	.sql-textarea::placeholder { color: var(--text-muted); }
	.sql-textarea:focus {
		border-color: var(--brand);
		box-shadow: 0 0 0 3px var(--focus-ring);
	}

	/* Down SQL toggle */
	.down-sql-section {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.down-sql-toggle {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		background: none;
		border: none;
		padding: 0;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-secondary);
		cursor: pointer;
		transition: color 100ms ease;
	}

	.down-sql-toggle:hover { color: var(--text-primary); }

	.optional-tag {
		font-size: 0.625rem;
		font-weight: 400;
		color: var(--text-muted);
		font-style: italic;
	}

	.hint-text {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin: 0;
		line-height: 1.4;
	}

	/* Error */
	.form-error-banner {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		color: var(--error);
	}

	/* Footer */
	.form-footer {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding: 14px 20px;
		border-top: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
	}
</style>
