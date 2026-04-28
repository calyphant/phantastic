<!-- src/lib/components/layout/AppShell.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Sidebar from './Sidebar.svelte';
	import TopBar from './TopBar.svelte';
	import MobileSidebarSheet from './MobileSidebarSheet.svelte';
	import CommandPalette from './CommandPalette.svelte';
	import ToastContainer from '$lib/components/ui/ToastContainer.svelte';

	interface Props {
		children: Snippet;
		/** Optional contextual right panel (SchemaTree for connection sub-routes) */
		contextPanel?: Snippet;
		contextPanelOpen?: boolean;
		contextPanelPinned?: boolean;
		oncontextclose?: () => void;
	}

	let {
		children,
		contextPanel,
		contextPanelOpen = false,
		contextPanelPinned = false,
		oncontextclose,
	}: Props = $props();

	// Sidebar collapse state — persisted to localStorage
	const COLLAPSE_KEY = 'calyph:sidebar_collapsed';

	function loadCollapsed(): boolean {
		if (typeof localStorage === 'undefined') return false;
		return localStorage.getItem(COLLAPSE_KEY) === 'true';
	}

	let collapsed = $state(loadCollapsed());
	let mobileOpen = $state(false);

	function toggleCollapsed() {
		collapsed = !collapsed;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(COLLAPSE_KEY, String(collapsed));
		}
	}

	function handleContentClick() {
		if (contextPanelOpen && !contextPanelPinned) {
			oncontextclose?.();
		}
	}
</script>

<div class="shell" class:sidebar-collapsed={collapsed} class:context-open={contextPanelOpen}>
	<!-- ── Primary Left Sidebar ── -->
	<div class="shell-sidebar">
		<Sidebar {collapsed} ontoggle={toggleCollapsed} />
	</div>

	<!-- ── Main Column ── -->
	<div class="shell-main">
		<!-- Top bar -->
		<TopBar onmobileopen={() => (mobileOpen = true)} />

		<!-- Content area -->
		<main class="shell-content" class:blurred={contextPanelOpen && !contextPanelPinned}>
			{#if contextPanelOpen && !contextPanelPinned}
				<button
					class="content-dismiss"
					onclick={handleContentClick}
					onkeydown={(e) => e.key === 'Escape' && handleContentClick()}
					aria-label="Close panel"
				></button>
			{/if}
			{@render children()}
		</main>
	</div>

	<!-- ── Right Contextual Panel ── -->
	{#if contextPanel && contextPanelOpen}
		<div class="shell-context-panel" class:pinned={contextPanelPinned}>
			<div class="context-panel-inner">
				{@render contextPanel()}
			</div>
		</div>
	{/if}
</div>

<!-- ── Mobile Sidebar Sheet ── -->
<MobileSidebarSheet open={mobileOpen} onclose={() => (mobileOpen = false)}>
	<Sidebar collapsed={false} ontoggle={() => (mobileOpen = false)} />
</MobileSidebarSheet>

<!-- ── Global Command Palette ── -->
<CommandPalette />

<!-- ── Toast Notifications ── -->
<ToastContainer />

<style>
	.shell {
		display: grid;
		/* sidebar | main */
		grid-template-columns: var(--sidebar-w) 1fr;
		grid-template-rows: 1fr;
		height: 100dvh;
		overflow: hidden;
		transition: grid-template-columns var(--duration-slow) var(--ease-out);
	}

	.shell.sidebar-collapsed {
		grid-template-columns: var(--sidebar-w-collapsed) 1fr;
	}

	/* When context panel is open on desktop, add a third column */
	.shell.context-open {
		grid-template-columns: var(--sidebar-w) 1fr 300px;
	}

	.shell.sidebar-collapsed.context-open {
		grid-template-columns: var(--sidebar-w-collapsed) 1fr 300px;
	}

	/* ── Sidebar column ── */
	.shell-sidebar {
		grid-row: 1;
		grid-column: 1;
		height: 100dvh;
		overflow: hidden;
	}

	/* ── Main column ── */
	.shell-main {
		grid-row: 1;
		grid-column: 2;
		display: flex;
		flex-direction: column;
		height: 100dvh;
		overflow: hidden;
		min-width: 0;
	}

	.shell-content {
		flex: 1;
		overflow-y: auto;
		overflow-x: hidden;
		transition: filter 250ms var(--ease-out);
		position: relative;
	}

	.shell-content.blurred {
		/* Subtle blur + dim when context panel is open but not pinned */
		filter: brightness(0.96);
	}

	/* Invisible full-area button that captures clicks to close the panel */
	.content-dismiss {
		position: absolute;
		inset: 0;
		background: transparent;
		border: none;
		cursor: default;
		z-index: 0;
		width: 100%;
		height: 100%;
	}

	/* ── Right context panel ── */
	.shell-context-panel {
		grid-row: 1;
		grid-column: 3;
		height: 100dvh;
		background: var(--surface);
		border-left: 1px solid var(--border);
		overflow: hidden;
		animation: slide-in-right 250ms var(--ease-out);
		display: flex;
		flex-direction: column;
	}

	.context-panel-inner {
		flex: 1;
		overflow-y: auto;
		overflow-x: hidden;
	}

	/* ── Mobile ── */
	@media (max-width: 768px) {
		.shell {
			grid-template-columns: 1fr !important;
		}

		.shell-sidebar {
			display: none;
		}

		.shell-main {
			grid-column: 1;
		}

		/* On mobile, context panel slides over content rather than pushing */
		.shell.context-open {
			grid-template-columns: 1fr !important;
		}

		.shell-context-panel {
			grid-column: 1;
			grid-row: 1;
			position: fixed;
			top: 0;
			right: 0;
			bottom: 0;
			width: min(300px, 90dvw);
			z-index: var(--z-overlay);
			box-shadow: var(--shadow-xl);
		}

		.shell-content.blurred {
			/* On mobile, blur more aggressively since panel covers content */
			filter: brightness(0.5);
		}
	}
</style>
