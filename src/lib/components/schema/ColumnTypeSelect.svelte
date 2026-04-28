<!-- src/lib/components/schema/ColumnTypeSelect.svelte -->
<script lang="ts">
	import { getColumnTypes, type ColumnType } from '$lib/api/schema';
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	interface Props {
		value: string;
		onchange?: (type: string, requiresExtension?: string | null) => void;
		disabled?: boolean;
		id?: string;
		class?: string;
	}

	let {
		value   = $bindable('text'),
		onchange,
		disabled = false,
		id,
		class: className = '',
	}: Props = $props();

	let types       = $state<ColumnType[]>([]);
	let loading     = $state(true);
	let searchVal   = $state('');
	let open        = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);

	// Group types by category
	const GROUPS: Record<string, string[]> = {
		'Text':      ['text','varchar','char','citext','uuid'],
		'Numbers':   ['integer','bigint','smallint','numeric','decimal','real','double precision','serial','bigserial'],
		'Date/Time': ['timestamp','timestamptz','date','time','timetz','interval'],
		'Boolean':   ['boolean'],
		'JSON':      ['json','jsonb'],
		'Binary':    ['bytea'],
		'Network':   ['inet','cidr','macaddr'],
		'Geometric': ['point','line','lseg','box','path','polygon','circle'],
		'Search':    ['tsvector','tsquery'],
		'Vector/AI': ['vector','halfvec','sparsevec'],
		'Ranges':    ['int4range','int8range','numrange','tsrange','tstzrange','daterange'],
		'Other':     [],
	};

	const groupOrder = Object.keys(GROUPS);

	const filtered = $derived(() => {
		const q = searchVal.toLowerCase();
		const list = q ? types.filter(t =>
			t.name.toLowerCase().includes(q) ||
			t.type.toLowerCase().includes(q)
		) : types;
		return list;
	});

	const itemsFiltered = $derived(filtered());

	const grouped = $derived(() => {
		const map = new SvelteMap<string, ColumnType[]>();
		for (const g of groupOrder) map.set(g, []);

		for (const t of itemsFiltered) {
			const cat = (t as unknown as Record<string, unknown>).category as string | undefined || 'Other';
			if (!map.has(cat)) map.set(cat, []);
			map.get(cat)!.push(t);
		}
		return Array.from(map.entries()).filter(([, its]) => its.length > 0);
	});

	const selectedType = $derived(types.find(t => t.type === value));

	function select(t: ColumnType) {
		value = t.type;
		onchange?.(t.type, t.requires_extension);
		open = false;
		searchVal = '';
	}

	function handleOutside(e: MouseEvent) {
		if (containerEl && !containerEl.contains(e.target as Node)) {
			open = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') { open = false; }
	}

	onMount(async () => {
		try {
			const res = await getColumnTypes();
			types = res.column_types;
		} catch {
			// Fallback to common types
			types = ['text','varchar','integer','bigint','boolean','timestamp','timestamptz','uuid','jsonb','numeric','real'].map(t => ({
				type: t, name: t, requires_extension: null, smart_defaults: [], note: undefined,
			}));
		} finally {
			loading = false;
		}
	});
</script>

<svelte:window onclick={handleOutside} onkeydown={handleKeydown} />

<div class="cts-wrap {className}" bind:this={containerEl}>
	<button
		type="button"
		class="cts-trigger input"
		{id}
		{disabled}
		onclick={() => (open = !open)}
		aria-expanded={open}
		aria-haspopup="listbox"
	>
		<span class="cts-value">{value || 'Select type…'}</span>
		{#if selectedType?.requires_extension}
			<span class="cts-ext-badge" title="Requires {selectedType.requires_extension}">
				{selectedType.requires_extension}
			</span>
		{/if}
		<svg class="cts-chevron" class:open xmlns="http://www.w3.org/2000/svg" width="12" height="12"
			viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<polyline points="6 9 12 15 18 9"/>
		</svg>
	</button>

	{#if open}
		<div class="cts-dropdown" role="listbox" aria-label="Column type">
			<div class="cts-search-wrap">
				<svg class="cts-search-icon" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
				</svg>
				<!-- svelte-ignore a11y_autofocus -->
				<input
					type="text"
					class="cts-search"
					placeholder="Search types…"
					bind:value={searchVal}
					autofocus
					onclick={(e) => e.stopPropagation()}
					aria-label="Search column types"
				/>
			</div>

			<div class="cts-list">
				{#if loading}
					<div class="cts-loading">Loading types…</div>
				{:else if filtered().length === 0}
					<div class="cts-empty">No types match "{searchVal}"</div>
				{:else}
					{#each grouped() as [group, items] (group)}
						<div class="cts-group">
							<div class="cts-group-label">{group}</div>
							{#each items as t (t.type)}
								<button
									type="button"
									class="cts-option"
									class:selected={value === t.type}
									role="option"
									aria-selected={value === t.type}
									onclick={() => select(t)}
								>
									<span class="cts-option-type">{t.type}</span>
									{#if t.name !== t.type}
										<span class="cts-option-name">{t.name}</span>
									{/if}
									{#if t.requires_extension}
										<span class="cts-ext" title="Requires extension: {t.requires_extension}">
											{t.requires_extension}
										</span>
									{/if}
									{#if t.note}
										<span class="cts-note" title={t.note}>ℹ</span>
									{/if}
								</button>
							{/each}
						</div>
					{/each}
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.cts-wrap { position: relative; }

	.cts-trigger {
		display: flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
		text-align: left;
		font-family: var(--font-mono);
		font-size: 0.8125rem;
	}

	.cts-value { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.cts-ext-badge {
		font-size: 0.5625rem;
		font-weight: 600;
		font-family: var(--font-sans);
		background: var(--warning-subtle);
		color: var(--warning);
		border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
		flex-shrink: 0;
	}

	.cts-chevron {
		flex-shrink: 0;
		color: var(--text-muted);
		transition: transform 180ms var(--ease-out);
	}
	.cts-chevron.open { transform: rotate(180deg); }

	/* Dropdown */
	.cts-dropdown {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		min-width: 280px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-xl);
		z-index: var(--z-dropdown);
		overflow: hidden;
		animation: scale-in 130ms var(--ease-out);
	}

	.cts-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
		padding: 8px;
		border-bottom: 1px solid var(--border);
	}

	.cts-search-icon {
		position: absolute;
		left: 17px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.cts-search {
		width: 100%;
		padding: 5px 8px 5px 28px;
		font-size: 0.8125rem;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		outline: none;
		color: var(--text-primary);
		transition: border-color 100ms;
	}
	.cts-search:focus { border-color: var(--brand); }

	.cts-list {
		max-height: 280px;
		overflow-y: auto;
		padding: 4px 0;
	}

	.cts-loading, .cts-empty {
		padding: 16px;
		text-align: center;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.cts-group { margin-bottom: 4px; }

	.cts-group-label {
		padding: 5px 12px 3px;
		font-size: 0.5625rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.cts-option {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		padding: 5px 12px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.8125rem;
		text-align: left;
		transition: background 60ms;
	}

	.cts-option:hover { background: var(--surface-subtle); }
	.cts-option.selected { background: var(--brand-subtle); }

	.cts-option-type {
		font-family: var(--font-mono);
		color: var(--text-primary);
		font-weight: 500;
	}

	.cts-option-name {
		font-size: 0.6875rem;
		color: var(--text-muted);
		flex: 1;
	}

	.cts-ext {
		font-size: 0.5625rem;
		font-weight: 600;
		background: var(--warning-subtle);
		color: var(--warning);
		border-radius: var(--radius-xs);
		padding: 1px 4px;
	}

	.cts-note {
		font-size: 0.6875rem;
		color: var(--text-muted);
		cursor: help;
	}
</style>
