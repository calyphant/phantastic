// src/lib/stores/toasts.svelte.ts
/**
 * Toast Store
 *
 * Global notification queue. Toasts auto-dismiss after `duration` ms.
 * Supports stacking, manual dismiss, and action buttons.
 *
 * Usage:
 *   import { toasts } from '$lib/stores/toasts.svelte';
 *   toasts.success('Migration applied successfully');
 *   toasts.error('Connection failed', { description: err.message });
 *   toasts.promise(applyMigration(), { loading: 'Applying…', success: 'Done!', error: 'Failed' });
 */

import { SvelteMap } from 'svelte/reactivity';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
	label: string;
	onClick: () => void;
}

export interface Toast {
	id:          string;
	variant:     ToastVariant;
	title:       string;
	description?: string;
	action?:     ToastAction;
	duration:    number;       // ms; 0 = persistent
	createdAt:   number;
}

type ToastOptions = {
	description?: string;
	action?:      ToastAction;
	duration?:    number;
};

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
	success: 4000,
	error:   7000,
	warning: 6000,
	info:    5000,
};

let _idCounter = 0;
function nextId() { return `toast-${++_idCounter}`; }

function createToastStore() {
	let items = $state<Toast[]>([]);

	const timers = new SvelteMap<string, ReturnType<typeof setTimeout>>();

	function add(variant: ToastVariant, title: string, options: ToastOptions = {}): string {
		const id = nextId();
		const duration = options.duration ?? DEFAULT_DURATIONS[variant];

		const toast: Toast = {
			id,
			variant,
			title,
			description: options.description,
			action:      options.action,
			duration,
			createdAt:   Date.now(),
		};

		items = [...items, toast];

		if (duration > 0) {
			const timer = setTimeout(() => dismiss(id), duration);
			timers.set(id, timer);
		}

		return id;
	}

	function dismiss(id: string) {
		items = items.filter(t => t.id !== id);
		const timer = timers.get(id);
		if (timer) {
			clearTimeout(timer);
			timers.delete(id);
		}
	}

	function dismissAll() {
		for (const timer of timers.values()) clearTimeout(timer);
		timers.clear();
		items = [];
	}

	/** Pause auto-dismiss on hover */
	function pause(id: string) {
		const timer = timers.get(id);
		if (timer) {
			clearTimeout(timer);
			timers.delete(id);
		}
	}

	/** Resume auto-dismiss after hover, with remaining time */
	function resume(id: string) {
		const toast = items.find(t => t.id === id);
		if (!toast || toast.duration === 0) return;
		const elapsed = Date.now() - toast.createdAt;
		const remaining = Math.max(toast.duration - elapsed, 500);
		const timer = setTimeout(() => dismiss(id), remaining);
		timers.set(id, timer);
	}

	/**
	 * Promise-based toast.
	 * Shows a loading state, then resolves to success or error.
	 */
	async function promise<T>(
		p: Promise<T>,
		messages: {
			loading:  string;
			success:  string | ((data: T) => string);
			error:    string | ((err: unknown) => string);
		},
		options: Omit<ToastOptions, 'duration'> = {}
	): Promise<T> {
		const id = add('info', messages.loading, { ...options, duration: 0 });

		try {
			const result = await p;
			dismiss(id);
			const title = typeof messages.success === 'function'
				? messages.success(result)
				: messages.success;
			add('success', title, options);
			return result;
		} catch (err) {
			dismiss(id);
			const title = typeof messages.error === 'function'
				? messages.error(err)
				: messages.error;
			add('error', title, options);
			throw err;
		}
	}

	return {
		get items() { return items; },
		success: (title: string, options?: ToastOptions) => add('success', title, options),
		error:   (title: string, options?: ToastOptions) => add('error', title, options),
		warning: (title: string, options?: ToastOptions) => add('warning', title, options),
		info:    (title: string, options?: ToastOptions) => add('info', title, options),
		dismiss,
		dismissAll,
		pause,
		resume,
		promise,
	};
}

export const toasts = createToastStore();
