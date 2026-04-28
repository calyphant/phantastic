<!-- src/routes/(app)/settings/preferences/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { getPreferences, updatePreferences, type UserPreferences } from '$lib/api/auth';
	import { theme } from '$lib/stores/theme.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import ThemeToggle from '$lib/components/layout/ThemeToggle.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import NotificationList from '$lib/components/notifications/NotificationList.svelte';
	import { listNotifications, markNotificationRead, deleteNotification, type Notification } from '$lib/api/notifications';

	let prefs    = $state<UserPreferences | null>(null);
	let loading  = $state(true);
	let saving   = $state(false);

	// Local editable state
	let defaultSchema    = $state('public');
	let queryLimit       = $state(100);
	let autoSaveQueries  = $state(true);
	let showRowCounts    = $state(true);
	let notifEmail       = $state(true);
	let notifInApp       = $state(true);
	let notifMigration   = $state(true);
	let notifBackup      = $state(true);
	let notifMember      = $state(false);

	// Recent notifications preview
	let notifications  = $state<Notification[]>([]);
	let notifsLoading  = $state(true);

	function loadFromPrefs(p: UserPreferences) {
		defaultSchema   = p.default_schema;
		queryLimit      = p.query_limit;
		autoSaveQueries = p.auto_save_queries;
		showRowCounts   = p.show_row_counts;
		notifEmail      = p.notifications.email;
		notifInApp      = p.notifications.in_app;
		notifMigration  = p.notifications.migration_applied;
		notifBackup     = p.notifications.backup_completed;
		notifMember     = p.notifications.member_joined;
	}

	async function load() {
		loading = true;
		try {
			prefs = await getPreferences();
			loadFromPrefs(prefs);
		} catch { toasts.error('Could not load preferences'); }
		finally { loading = false; }
	}

	async function loadNotifications() {
		notifsLoading = true;
		try {
			const res = await listNotifications({ limit: 5 });
			notifications = res;
		} catch { /* silent */ }
		finally { notifsLoading = false; }
	}

	async function save() {
		saving = true;
		try {
			await updatePreferences({
				updates: {
					default_schema:   defaultSchema,
					query_limit:      queryLimit,
					auto_save_queries: autoSaveQueries,
					show_row_counts:  showRowCounts,
					notifications: {
						email:             notifEmail,
						in_app:            notifInApp,
						migration_applied: notifMigration,
						backup_completed:  notifBackup,
						member_joined:     notifMember,
					},
				},
			});
			toasts.success('Preferences saved');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Save failed');
		} finally {
			saving = false;
		}
	}

	async function handleRead(id: string) {
		await markNotificationRead(id);
		notifications = notifications.map(n => n.id === id ? { ...n, read: true } : n);
	}

	async function handleDelete(id: string) {
		await deleteNotification(id);
		notifications = notifications.filter(n => n.id !== id);
	}

	onMount(() => {
		load();
		loadNotifications();
	});
</script>

<svelte:head>
	<title>Preferences — Settings — Calyphant</title>
</svelte:head>

<div class="settings-page">
	<div class="sp-header">
		<h2 class="sp-title">Preferences</h2>
		<p class="sp-desc">Customize your Calyphant experience for <strong>{auth.user?.email}</strong>.</p>
	</div>

	<!-- Theme -->
	<section class="sp-section">
		<h3 class="sp-section-title">Appearance</h3>
		<div class="pref-row">
			<div class="pref-row-info">
				<span class="pref-label">Theme</span>
				<span class="pref-hint">Choose light, dark, or follow system preference.</span>
			</div>
			<div class="pref-row-control theme-control">
				<ThemeToggle />
				<span class="pref-theme-label">{theme.current}</span>
			</div>
		</div>
	</section>

	<!-- Query defaults -->
	<section class="sp-section">
		<h3 class="sp-section-title">Query Defaults</h3>

		{#if loading}
			{#each Array(3) as _, i (i)}
				<div class="pref-row">
					<div class="pref-row-info">
						<Skeleton width="120px" height="13px" />
						<Skeleton width="200px" height="11px" />
					</div>
					<Skeleton width="100px" height="34px" radius="var(--radius-md)" />
				</div>
			{/each}
		{:else}
			<div class="pref-row">
				<div class="pref-row-info">
					<span class="pref-label">Default schema</span>
					<span class="pref-hint">Schema used for new connections and queries.</span>
				</div>
				<input type="text" class="input pref-input-sm input-mono" bind:value={defaultSchema} />
			</div>

			<div class="pref-row">
				<div class="pref-row-info">
					<span class="pref-label">Row limit</span>
					<span class="pref-hint">Default MAX rows returned per query.</span>
				</div>
				<select class="input pref-input-sm" bind:value={queryLimit}>
					{#each [50, 100, 250, 500, 1000] as val (val)}
						<option value={val}>{val.toLocaleString()} rows</option>
					{/each}
				</select>
			</div>

			<div class="pref-row">
				<div class="pref-row-info">
					<span class="pref-label">Auto-save queries</span>
					<span class="pref-hint">Automatically save query history.</span>
				</div>
				<label class="pref-toggle" aria-label="Toggle auto-save queries">
					<input type="checkbox" bind:checked={autoSaveQueries} />
					<span class="pref-toggle-track" class:on={autoSaveQueries}>
						<span class="pref-toggle-thumb"></span>
					</span>
				</label>
			</div>

			<div class="pref-row">
				<div class="pref-row-info">
					<span class="pref-label">Show row counts</span>
					<span class="pref-hint">Show estimated row counts in the schema tree.</span>
				</div>
				<label class="pref-toggle" aria-label="Toggle show row counts">
					<input type="checkbox" bind:checked={showRowCounts} />
					<span class="pref-toggle-track" class:on={showRowCounts}>
						<span class="pref-toggle-thumb"></span>
					</span>
				</label>
			</div>
		{/if}
	</section>

	<!-- Notifications prefs -->
	<section class="sp-section">
		<h3 class="sp-section-title">Notification Preferences</h3>

		{#if loading}
			{#each Array(3) as _, i (i)}
				<div class="pref-row">
					<div class="pref-row-info">
						<Skeleton width="120px" height="13px" />
						<Skeleton width="180px" height="11px" />
					</div>
					<Skeleton width="42px" height="22px" radius="999px" />
				</div>
			{/each}
		{:else}
			{#each ([
				['Email notifications',      'notifEmail',     'Receive notifications via email.'],
				['In-app notifications',     'notifInApp',     'Show notifications inside Calyphant.'],
				['Migration events',         'notifMigration', 'Notify when migrations are applied.'],
				['Backup events',            'notifBackup',    'Notify when backups complete.'],
				['Team member activity',     'notifMember',    'Notify when members join or leave.'],
			] as [label: string, key: string, hint: string][]) as [label, key, hint] (key)}
				<div class="pref-row">
					<div class="pref-row-info">
						<span class="pref-label">{label}</span>
						<span class="pref-hint">{hint}</span>
					</div>
					<label class="pref-toggle" aria-label="Toggle {label.toLowerCase()}">
						{#if key === 'notifEmail'}
							<input type="checkbox" bind:checked={notifEmail} />
						{:else if key === 'notifInApp'}
							<input type="checkbox" bind:checked={notifInApp} />
						{:else if key === 'notifMigration'}
							<input type="checkbox" bind:checked={notifMigration} />
						{:else if key === 'notifBackup'}
							<input type="checkbox" bind:checked={notifBackup} />
						{:else}
							<input type="checkbox" bind:checked={notifMember} />
						{/if}
						<span class="pref-toggle-track"
							class:on={key === 'notifEmail' ? notifEmail : key === 'notifInApp' ? notifInApp : key === 'notifMigration' ? notifMigration : key === 'notifBackup' ? notifBackup : notifMember}>
							<span class="pref-toggle-thumb"></span>
						</span>
					</label>
				</div>
			{/each}
		{/if}
	</section>

	<!-- Recent notifications -->
	<section class="sp-section">
		<div class="pref-notifs-header">
			<h3 class="sp-section-title" style="border: none; padding: 0;">Recent Notifications</h3>
			<a href="/notifications" class="pref-notifs-all">View all →</a>
		</div>
		<div class="pref-notifs-box">
			<NotificationList
				notifications={notifications}
				loading={notifsLoading}
				onread={handleRead}
				ondelete={handleDelete}
			/>
		</div>
	</section>

	<!-- Save button -->
	{#if !loading}
		<div class="sp-actions">
			<Button variant="primary" loading={saving} onclick={save}>
				Save preferences
			</Button>
		</div>
	{/if}
</div>

<style>
	.settings-page {
		padding: 32px;
		max-width: 600px;
		display: flex;
		flex-direction: column;
		gap: 32px;
	}

	.sp-header { display: flex; flex-direction: column; gap: 4px; }

	.sp-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.sp-desc {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
	}

	.sp-section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.sp-section-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-secondary);
		margin: 0;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--border);
	}

	/* Pref rows */
	.pref-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 2px 0;
	}

	.pref-row-info {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}

	.pref-label {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
	}

	.pref-hint {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.pref-row-control { display: flex; align-items: center; gap: 8px; }

	.theme-control { flex-shrink: 0; }

	.pref-theme-label {
		font-size: 0.6875rem;
		color: var(--text-muted);
		text-transform: capitalize;
	}

	.pref-input-sm {
		width: 140px;
		flex-shrink: 0;
		font-size: 0.8125rem;
	}

	/* Toggle */
	.pref-toggle {
		position: relative;
		display: inline-flex;
		cursor: pointer;
		flex-shrink: 0;
	}

	.pref-toggle input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}

	.pref-toggle-track {
		display: flex;
		align-items: center;
		width: 38px;
		height: 22px;
		border-radius: 999px;
		background: var(--border-strong);
		padding: 2px;
		transition: background 180ms;
	}

	.pref-toggle-track.on {
		background: var(--brand);
	}

	.pref-toggle-thumb {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: white;
		box-shadow: 0 1px 3px rgba(0,0,0,0.2);
		transition: transform 180ms var(--ease-out);
	}

	.pref-toggle-track.on .pref-toggle-thumb {
		transform: translateX(16px);
	}

	/* Notifications section */
	.pref-notifs-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--border);
	}

	.pref-notifs-all {
		font-size: 0.75rem;
		color: var(--brand);
		text-decoration: none;
	}
	.pref-notifs-all:hover { text-decoration: underline; }

	.pref-notifs-box {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.sp-actions { padding-top: 4px; }

	@media (max-width: 640px) {
		.settings-page { padding: 20px 16px; }
		.pref-row { flex-wrap: wrap; gap: 8px; }
		.pref-input-sm { width: 100%; }
	}
</style>
