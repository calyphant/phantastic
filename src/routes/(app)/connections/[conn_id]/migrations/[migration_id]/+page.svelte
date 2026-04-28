<!-- src/routes/(app)/connections/[conn_id]/migrations/[migration_id]/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { getMigration, type Migration } from '$lib/api/migrations';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	import MigrationDetail from '$lib/components/migrations/MigrationDetail.svelte';
	import Breadcrumb, { type BreadcrumbItem } from '$lib/components/ui/Breadcrumb.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	// FIX: Added `?? ''` to ensure TS evaluates these strictly as strings [cite: 4]
	const connId       = $derived($page.params.conn_id ?? '');
	const migrationId  = $derived($page.params.migration_id ?? '');

	let migration = $state<Migration | null>(null);
	let loading   = $state(true);
	let error     = $state('');

	const breadcrumbs = $derived<BreadcrumbItem[]>([
		{ label: workspace.connection?.name ?? 'Connection', href: `/connections/${connId}/overview` },
		{ label: 'Migrations', href: `/connections/${connId}/migrations` },
		{ label: migration?.label ?? migrationId },
	]);

	onMount(async () => {
		// Optional: early return just in case params are actually empty
		if (!connId || !migrationId) {
			error = 'Invalid parameters';
			loading = false;
			return;
		}

		try {
			migration = await getMigration(connId, migrationId);
		} catch {
			error = 'Migration not found';
			toasts.error('Could not load migration');
		} finally {
			loading = false;
		}
	});

	function handleUpdated(updated: Migration) {
		migration = updated;
	}

	function handleDeleted() {
		goto(`/connections/${connId}/migrations`);
	}
</script>

<svelte:head>
	<title>{migration?.label ?? 'Migration'} — Calyphant</title>
</svelte:head>

<div class="migration-detail-page">
	<div class="mdp-nav">
		<Breadcrumb items={breadcrumbs} />
	</div>

	<div class="mdp-content">
		{#if loading}
			<div class="mdp-loading">
				{#each Array(4) as _, i (i)}
					<Skeleton height="16px" />
				{/each}
			</div>

		{:else if error || !migration}
			<div class="mdp-error">
				<p>{error || 'Migration not found'}</p>
				<a href="/connections/{connId}/migrations" class="btn btn-secondary">
					← Back to migrations
				</a>
			</div>

		{:else}
			<MigrationDetail
				{migration}
				connectionId={connId}
				onUpdated={handleUpdated}
				onDeleted={handleDeleted}
			/>
		{/if}
	</div>
</div>

<style>
	/* All your styles remain exactly as they were */
	.migration-detail-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	.mdp-nav {
		padding: 12px 20px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
	}

	.mdp-content {
		flex: 1;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		background: var(--surface);
	}

	.mdp-loading {
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.mdp-error {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 16px;
		padding: 48px;
		text-align: center;
		color: var(--text-muted);
	}
</style>