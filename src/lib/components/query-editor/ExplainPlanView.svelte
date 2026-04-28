<!-- src/lib/components/query-editor/ExplainPlanView.svelte -->
<script lang="ts">
	import type { ExplainResponse } from '$lib/api/query';
	import CodeBlock from '$lib/components/ui/CodeBlock.svelte';

	interface Props {
		result: ExplainResponse;
	}

	let { result }: Props = $props();

	// Parse the JSON plan tree for visual display
	type PlanNode = {
		'Node Type': string;
		'Actual Total Time'?: number;
		'Total Cost'?: number;
		'Plan Rows'?: number;
		'Actual Rows'?: number;
		'Plans'?: PlanNode[];
		[key: string]: unknown;
	};

	const planTree = $derived(
		result.plan?.[0] ? (result.plan[0] as { Plan?: PlanNode }).Plan ?? null : null
	);

	let viewMode = $state<'visual' | 'text'>('visual');

	function costColor(cost: number | undefined): string {
		if (cost == null) return 'var(--text-muted)';
		if (cost < 100)    return 'var(--success)';
		if (cost < 1000)   return 'var(--warning)';
		return 'var(--error)';
	}

	function formatCost(n: number | undefined): string {
		if (n == null) return '—';
		return n.toFixed(2);
	}

	function nodeTypeColor(type: string): string {
		const t = type.toLowerCase();
		if (t.includes('seq scan'))    return 'var(--error)';
		if (t.includes('index'))       return 'var(--success)';
		if (t.includes('hash'))        return 'var(--warning)';
		if (t.includes('sort'))        return 'var(--dv-index)';
		if (t.includes('aggregate'))   return 'var(--brand)';
		if (t.includes('join'))        return 'var(--dv-relation)';
		return 'var(--text-muted)';
	}
</script>

<div class="explain-view">
	<div class="ev-header">
		<span class="ev-title">
			{result.analyzed ? 'EXPLAIN ANALYZE' : 'EXPLAIN'} Plan
		</span>
		<div class="ev-view-toggle">
			<button
				class="ev-toggle-btn"
				class:active={viewMode === 'visual'}
				onclick={() => (viewMode = 'visual')}
			>Visual</button>
			<button
				class="ev-toggle-btn"
				class:active={viewMode === 'text'}
				onclick={() => (viewMode = 'text')}
			>Text</button>
		</div>
	</div>

	{#if viewMode === 'text'}
		<div class="ev-text">
			<CodeBlock code={result.text_plan} language="sql" maxHeight="100%" />
		</div>
	{:else if planTree}
		<div class="ev-visual">
			{#snippet renderNode(node: PlanNode, depth: number)}
				<div class="ev-node" style="--depth:{depth};">
					<div class="ev-node-header">
						<span class="ev-node-type" style="color: {nodeTypeColor(node['Node Type'])}">
							{node['Node Type']}
						</span>
						{#if node['Total Cost'] != null}
							<span class="ev-node-cost" style="color: {costColor(node['Total Cost'])}">
								cost={formatCost(node['Total Cost'])}
							</span>
						{/if}
						{#if node['Actual Total Time'] != null}
							<span class="ev-node-time" style="color: {costColor(node['Actual Total Time'])}">
								{node['Actual Total Time']?.toFixed(3)}ms
							</span>
						{/if}
						{#if node['Actual Rows'] != null}
							<span class="ev-node-rows">
								→ {node['Actual Rows']} rows
							</span>
						{:else if node['Plan Rows'] != null}
							<span class="ev-node-rows">
								~{node['Plan Rows']} rows
							</span>
						{/if}
					</div>

					<!-- Relation name, index name, etc. -->
					{#each ['Relation Name', 'Index Name', 'Filter', 'Index Cond', 'Hash Cond', 'Join Filter', 'Sort Key'] as key (key)}
						{#if node[key] != null}
							<div class="ev-node-detail">
								<span class="ev-detail-key">{key}</span>
								<span class="ev-detail-val">{String(node[key])}</span>
							</div>
						{/if}
					{/each}

					<!-- Recursively render children -->
					{#if node.Plans?.length}
						<div class="ev-node-children">
							{#each node.Plans as child (child)}
								{@render renderNode(child, depth + 1)}
							{/each}
						</div>
					{/if}
				</div>
			{/snippet}

			{@render renderNode(planTree!, 0)}
		</div>
	{:else}
		<div class="ev-fallback">
			<CodeBlock code={result.text_plan} language="sql" maxHeight="100%" />
		</div>
	{/if}
</div>

<style>
	.explain-view {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	.ev-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 14px;
		border-bottom: 1px solid var(--border);
		background: var(--surface-subtle);
		flex-shrink: 0;
	}

	.ev-title {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.ev-view-toggle {
		display: flex;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 2px;
		gap: 1px;
	}

	.ev-toggle-btn {
		padding: 3px 10px;
		background: none;
		border: none;
		border-radius: calc(var(--radius-md) - 2px);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 80ms, color 80ms;
	}

	.ev-toggle-btn.active { background: var(--surface-subtle); color: var(--text-primary); }

	.ev-text, .ev-fallback {
		flex: 1;
		overflow: hidden;
	}

	.ev-text :global(.code-block),
	.ev-fallback :global(.code-block) {
		height: 100%;
		border-radius: 0;
		border: none;
	}

	/* Visual plan tree */
	.ev-visual {
		flex: 1;
		overflow: auto;
		padding: 16px;
		font-family: var(--font-mono);
		font-size: 0.75rem;
	}

	.ev-node {
		margin-left: calc(var(--depth, 0) * 24px);
		margin-bottom: 4px;
	}

	.ev-node-header {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 10px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		flex-wrap: wrap;
		transition: background 80ms;
	}

	.ev-node-header:hover { background: var(--surface-subtle); }

	.ev-node-type {
		font-weight: 700;
		font-size: 0.8125rem;
	}

	.ev-node-cost, .ev-node-time {
		font-size: 0.6875rem;
		font-weight: 500;
	}

	.ev-node-rows {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin-left: auto;
	}

	.ev-node-detail {
		display: flex;
		gap: 6px;
		padding: 2px 10px;
		font-size: 0.6875rem;
		margin-top: 1px;
	}

	.ev-detail-key {
		color: var(--text-muted);
		flex-shrink: 0;
		min-width: 80px;
	}

	.ev-detail-val {
		color: var(--text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ev-node-children {
		padding-left: 20px;
		border-left: 2px solid var(--border);
		margin-left: 14px;
		margin-top: 4px;
	}
</style>
