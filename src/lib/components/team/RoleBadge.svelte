<!-- src/lib/components/team/RoleBadge.svelte -->
<script lang="ts">
	import type { WorkspaceRole } from '$lib/api/teams';

	interface Props {
		role: WorkspaceRole;
		size?: 'sm' | 'md';
	}

	let { role, size = 'md' }: Props = $props();

	const config: Record<WorkspaceRole, { label: string; cls: string }> = {
		owner:  { label: 'Owner',  cls: 'role-owner'  },
		admin:  { label: 'Admin',  cls: 'role-admin'  },
		editor: { label: 'Editor', cls: 'role-editor' },
		viewer: { label: 'Viewer', cls: 'role-viewer' },
	};

	const cfg = $derived(config[role]);
</script>

<span class="role-badge {cfg.cls} role-{size}" role="status" aria-label="Role: {cfg.label}">
	{cfg.label}
</span>

<style>
	.role-badge {
		display: inline-flex;
		align-items: center;
		font-weight: 600;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		letter-spacing: 0.02em;
	}

	.role-md { font-size: 0.6875rem; padding: 2px 7px; }
	.role-sm { font-size: 0.5625rem; padding: 1px 5px; }

	.role-owner  { background: color-mix(in srgb, var(--pulse) 12%, transparent);   color: var(--pulse);   border-color: color-mix(in srgb, var(--pulse)   25%, transparent); }
	.role-admin  { background: color-mix(in srgb, var(--brand) 12%, transparent);   color: var(--brand);   border-color: color-mix(in srgb, var(--brand)   25%, transparent); }
	.role-editor { background: color-mix(in srgb, var(--success) 12%, transparent); color: var(--success); border-color: color-mix(in srgb, var(--success) 25%, transparent); }
	.role-viewer { background: var(--surface-subtle); color: var(--text-muted);     border-color: var(--border); }
</style>
