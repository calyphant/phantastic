<!-- src/lib/components/layout/ThemeToggle.svelte -->
<script lang="ts">
	import { theme } from '$lib/stores/theme.svelte';

	interface Props {
		class?: string;
	}
	let { class: className = '' }: Props = $props();
</script>

<button
	class="theme-toggle {className}"
	onclick={() => theme.toggleSimple()}
	title={theme.isDark ? 'Switch to light mode' : 'Switch to dark mode'}
	aria-label={theme.isDark ? 'Switch to light mode' : 'Switch to dark mode'}
>
	<span class="toggle-track" class:dark={theme.isDark}>
		<!-- Sun rays -->
		<span class="icon sun" aria-hidden="true">
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
				<circle cx="12" cy="12" r="4"/>
				<line x1="12" y1="2" x2="12" y2="4"/>
				<line x1="12" y1="20" x2="12" y2="22"/>
				<line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
				<line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
				<line x1="2" y1="12" x2="4" y2="12"/>
				<line x1="20" y1="12" x2="22" y2="12"/>
				<line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
				<line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
			</svg>
		</span>
		<!-- Moon -->
		<span class="icon moon" aria-hidden="true">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="none">
				<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>
			</svg>
		</span>
		<span class="thumb" class:dark={theme.isDark}></span>
	</span>
</button>

<style>
	.theme-toggle {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 999px;
		outline: none;
		transition: box-shadow 150ms ease;
	}

	.theme-toggle:focus-visible {
		box-shadow: 0 0 0 2px var(--brand), 0 0 0 4px var(--focus-ring);
	}

	.toggle-track {
		position: relative;
		display: flex;
		align-items: center;
		width: 44px;
		height: 24px;
		border-radius: 999px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		transition:
			background 250ms var(--ease-out),
			border-color 250ms var(--ease-out);
		overflow: hidden;
	}

	.toggle-track.dark {
		background: #1a2235;
		border-color: #2a3a55;
	}

	.icon {
		position: absolute;
		display: flex;
		align-items: center;
		justify-content: center;
		transition:
			opacity 200ms ease,
			transform 250ms var(--ease-out);
		color: var(--text-secondary);
	}

	.icon.sun {
		left: 5px;
		opacity: 1;
		transform: scale(1) rotate(0deg);
		color: #F59E0B;
	}

	.icon.moon {
		right: 5px;
		opacity: 0;
		transform: scale(0.6) rotate(-30deg);
		color: #93c5fd;
	}

	/* Dark mode state */
	.toggle-track.dark .icon.sun {
		opacity: 0;
		transform: scale(0.6) rotate(30deg);
	}

	.toggle-track.dark .icon.moon {
		opacity: 1;
		transform: scale(1) rotate(0deg);
	}

	.thumb {
		position: absolute;
		left: 3px;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: var(--surface);
		box-shadow: 0 1px 3px rgba(0,0,0,0.18), 0 1px 1px rgba(0,0,0,0.10);
		transition: transform 250ms var(--ease-out);
		z-index: 1;
	}

	.thumb.dark {
		transform: translateX(20px);
		background: #e2e8f0;
	}
</style>
