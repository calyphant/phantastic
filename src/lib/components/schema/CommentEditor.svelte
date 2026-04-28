<!-- src/lib/components/schema/CommentEditor.svelte -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { setTableComment, setColumnComment } from '$lib/api/schema';
	import Button from '$lib/components/ui/Button.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		columnName?: string;     // if set, editing column comment
		currentComment?: string | null;
		schemaName?: string;
		onSaved?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, tableName, columnName, currentComment, schemaName = 'public', onSaved, onCancel }: Props = $props();

	let comment = $state(untrack(() => currentComment ?? ''));
	let saving = $state(false);
	let prevCurrentComment = $state(untrack(() => currentComment));

	$effect.pre(() => {
		if (currentComment !== prevCurrentComment) {
			comment = currentComment ?? '';
			prevCurrentComment = currentComment;
		}
	});

	async function handleSave() {
		saving = true;
		try {
			const input = { comment: comment.trim() || null, schema_name: schemaName, dry_run: false };
			if (columnName) {
				await setColumnComment(connectionId, tableName, columnName, input);
			} else {
				await setTableComment(connectionId, tableName, input);
			}
			toasts.success('Comment saved');
			onSaved?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to save comment');
		} finally {
			saving = false;
		}
	}
</script>

<div class="comment-editor">
	<div class="ce-label">
		{#if columnName}
			Comment for column <code class="ce-target">{columnName}</code>
		{:else}
			Comment for table <code class="ce-target">{tableName}</code>
		{/if}
	</div>
	<textarea
		class="ce-textarea"
		placeholder="Add a description…"
		bind:value={comment}
		rows={3}
	></textarea>
	{#if comment !== (currentComment ?? '')}
		<p class="ce-clear-hint">
			<button class="ce-clear-btn" type="button" onclick={() => (comment = '')}>Clear comment</button>
			to remove it from the database.
		</p>
	{/if}
	<div class="ce-actions">
		{#if onCancel}<Button variant="ghost" onclick={onCancel}>Cancel</Button>{/if}
		<Button variant="primary" size="sm" loading={saving} onclick={handleSave}>Save comment</Button>
	</div>
</div>

<style>
	.comment-editor {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}

	.ce-label {
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.ce-target {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
	}

	.ce-textarea {
		width: 100%;
		padding: 8px 10px;
		font-family: var(--font-sans);
		font-size: 0.8125rem;
		color: var(--text-primary);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		outline: none;
		resize: vertical;
		line-height: 1.5;
		transition: border-color 100ms;
	}

	.ce-textarea::placeholder { color: var(--text-muted); }
	.ce-textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--focus-ring); }

	.ce-clear-hint {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin: 0;
	}

	.ce-clear-btn {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		color: var(--error);
		font-size: 0.6875rem;
		text-decoration: underline;
	}

	.ce-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
