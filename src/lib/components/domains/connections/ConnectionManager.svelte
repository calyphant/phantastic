<script lang="ts">
	import Button from '$lib/components/primitives/Button.svelte';
	import Input from '$lib/components/primitives/Input.svelte';
	import { apiRequest } from '$lib/utils/api';
	import type { ConnectionTestResponse, ConnectionsListResponse } from '$lib/types/connections';
	import { workspaceState } from '$lib/states/workspace.svelte';
	import { pushToast } from '$lib/states/notifications.svelte';

	let { token }: { token: string } = $props();
	let url = $state('');
	let name = $state('');
	let testResult = $state<ConnectionTestResponse | null>(null);
	let busy = $state(false);

	async function testConnection() {
		busy = true;
		try {
			const { data } = await apiRequest<ConnectionTestResponse>('/connections/test', {
				method: 'POST',
				body: { url },
				token
			});
			testResult = data;
			pushToast({
				level: data.success ? 'success' : 'warning',
				title: data.success ? 'Connected' : 'Test failed',
				body: data.error ?? data.host
			});
		} finally {
			busy = false;
		}
	}

	async function saveConnection() {
		busy = true;
		try {
			await apiRequest('/connections', {
				method: 'POST',
				body: { url, name, keep_alive_enabled: false, keep_alive_interval_seconds: 300 },
				token
			});
			const { data } = await apiRequest<ConnectionsListResponse>('/connections', { token });
			workspaceState.connections = data.items;
			workspaceState.currentConnectionId = data.items[0]?.id ?? null;
			pushToast({ level: 'success', title: 'Connection saved' });
			url = '';
			name = '';
		} catch (error) {
			pushToast({ level: 'error', title: 'Could not save connection', body: String(error) });
		} finally {
			busy = false;
		}
	}
</script>

<section class="card p-4">
	<h2 class="m-0">Connection Manager</h2>
	<p class="text-sm">Test and save PostgreSQL connections for this workspace.</p>
	<div class="mt-3 grid gap-3">
		<div>
			<label class="label" for="name">Connection name</label>
			<Input id="name" bind:value={name} placeholder="Production DB" />
		</div>
		<div>
			<label class="label" for="url">PostgreSQL URL</label>
			<Input id="url" bind:value={url} placeholder="postgresql://user:pass@host:5432/db" />
		</div>
		<div class="flex gap-2">
			<Button variant="secondary" onclick={testConnection} disabled={busy}>Test</Button>
			<Button onclick={saveConnection} disabled={busy || !name || !url}>Save</Button>
		</div>
		{#if testResult}
			<div class="panel-subtle p-3 text-xs">
				<div>Provider: {testResult.cloud_provider}</div>
				<div>Database: {testResult.database}</div>
				<div>Status: {testResult.success ? 'success' : testResult.error}</div>
			</div>
		{/if}
	</div>
</section>
