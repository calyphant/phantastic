// src/lib/utils/keyboard.ts
/**
 * Keyboard shortcut registry
 *
 * A lightweight global keyboard shortcut system.
 * Shortcuts are matched by key combination; the last registered handler wins.
 * Handlers can return true to stop propagation.
 *
 * Usage:
 *   import { keyboard } from '$lib/utils/keyboard';
 *
 *   // In a component's onMount:
 *   const unsub = keyboard.register('mod+k', () => commandPalette.open());
 *   const unsub2 = keyboard.register('mod+enter', handleRunQuery, { priority: 10 });
 *
 *   // In onDestroy:
 *   unsub();
 *
 * Key format:
 *   - "mod" maps to Cmd on Mac, Ctrl on Win/Linux
 *   - "shift+mod+f" for multi-modifier
 *   - case-insensitive key names
 */

export type ShortcutHandler = (event: KeyboardEvent) => boolean | void | Promise<void>;

export interface ShortcutRegistration {
	keys:     string;
	handler:  ShortcutHandler;
	priority: number;
	id:       string;
}

type NormalizedCombo = {
	mod:   boolean;
	ctrl:  boolean;
	shift: boolean;
	alt:   boolean;
	key:   string;
};

function normalizeCombo(keys: string): NormalizedCombo {
	const parts = keys.toLowerCase().split('+').map(p => p.trim());
	return {
		mod:   parts.includes('mod'),
		ctrl:  parts.includes('ctrl'),
		shift: parts.includes('shift'),
		alt:   parts.includes('alt'),
		key:   parts.find(p => !['mod','ctrl','shift','alt'].includes(p)) ?? '',
	};
}

function isMac(): boolean {
	if (typeof navigator === 'undefined') return false;
	return /mac/i.test(navigator.platform || navigator.userAgent);
}

function matchesEvent(combo: NormalizedCombo, event: KeyboardEvent): boolean {
	const mac = isMac();

	const modPressed  = mac ? event.metaKey : event.ctrlKey;
	const ctrlPressed = event.ctrlKey;

	if (combo.mod   && !modPressed)                   return false;
	if (!combo.mod  && combo.ctrl && !ctrlPressed)     return false;
	if (combo.shift && !event.shiftKey)                return false;
	if (combo.alt   && !event.altKey)                  return false;

	// Don't match if extra modifiers are pressed (prevents mod+shift+k matching mod+k)
	if (!combo.shift && event.shiftKey && combo.mod)   return false;
	if (!combo.alt   && event.altKey)                  return false;

	return event.key.toLowerCase() === combo.key ||
	       event.code.toLowerCase() === combo.key;
}

function createKeyboardRegistry() {
	const registrations = new Map<string, ShortcutRegistration>();
	let   listening     = false;
	let   idCounter     = 0;

	function handleKeyDown(event: KeyboardEvent) {
		// Don't fire shortcuts when typing in inputs (unless explicitly opted in)
		const target = event.target as HTMLElement;
		const isInput = target.tagName === 'INPUT' ||
		                target.tagName === 'TEXTAREA' ||
		                target.tagName === 'SELECT' ||
		                target.isContentEditable;

		// Collect all matching handlers, sorted by priority (highest first)
		const matches: ShortcutRegistration[] = [];

		for (const reg of registrations.values()) {
			const combo = normalizeCombo(reg.keys);

			// Skip input-blocked shortcuts (anything without mod on an input)
			if (isInput && !combo.mod && !combo.ctrl) continue;

			if (matchesEvent(combo, event)) {
				matches.push(reg);
			}
		}

		matches.sort((a, b) => b.priority - a.priority);

		for (const reg of matches) {
			const result = reg.handler(event);
			if (result === true) {
				event.preventDefault();
				event.stopPropagation();
				break;
			}
			// If handler returned void/undefined, still preventDefault but check next
			event.preventDefault();
		}
	}

	function startListening() {
		if (listening || typeof window === 'undefined') return;
		window.addEventListener('keydown', handleKeyDown, { capture: true });
		listening = true;
	}

	function stopListening() {
		if (!listening || typeof window === 'undefined') return;
		window.removeEventListener('keydown', handleKeyDown, { capture: true });
		listening = false;
	}

	/**
	 * Register a keyboard shortcut.
	 * Returns an unsubscribe function.
	 */
	function register(
		keys:    string,
		handler: ShortcutHandler,
		options: { priority?: number } = {}
	): () => void {
		const id = `shortcut-${++idCounter}`;
		registrations.set(id, {
			keys,
			handler,
			priority: options.priority ?? 0,
			id,
		});

		startListening();

		return () => {
			registrations.delete(id);
			if (registrations.size === 0) stopListening();
		};
	}

	return { register, startListening, stopListening };
}

export const keyboard = createKeyboardRegistry();

// ── Svelte action helper ──────────────────────────────────────────────────────
// Use as: <div use:shortcut={{ keys: 'mod+enter', handler: run }}>

export interface ShortcutActionParams {
	keys:     string;
	handler:  ShortcutHandler;
	priority?: number;
}

export function shortcut(node: HTMLElement, params: ShortcutActionParams) {
	function onKeyDown(event: KeyboardEvent) {
		const combo = normalizeCombo(params.keys);
		if (matchesEvent(combo, event)) {
			event.preventDefault();
			params.handler(event);
		}
	}

	node.addEventListener('keydown', onKeyDown);

	return {
		update(newParams: ShortcutActionParams) {
			node.removeEventListener('keydown', onKeyDown);
			Object.assign(params, newParams);
			node.addEventListener('keydown', onKeyDown);
		},
		destroy() {
			node.removeEventListener('keydown', onKeyDown);
		},
	};
}

// ── Display helpers ───────────────────────────────────────────────────────────

/**
 * Format a shortcut string for display.
 * "mod+k" → "⌘K" on Mac, "Ctrl+K" on Windows
 */
export function formatShortcut(keys: string): string {
	const mac   = isMac();
	const parts = keys.split('+').map(p => p.trim());

	return parts.map(p => {
		switch (p.toLowerCase()) {
			case 'mod':   return mac ? '⌘' : 'Ctrl';
			case 'ctrl':  return mac ? '⌃' : 'Ctrl';
			case 'shift': return mac ? '⇧' : 'Shift';
			case 'alt':   return mac ? '⌥' : 'Alt';
			case 'enter': return mac ? '↩' : 'Enter';
			case 'escape':return 'Esc';
			case 'backspace': return mac ? '⌫' : 'Backspace';
			case 'delete': return mac ? '⌦' : 'Delete';
			case 'tab':   return '⇥';
			case 'arrowup':   return '↑';
			case 'arrowdown': return '↓';
			case 'arrowleft': return '←';
			case 'arrowright':return '→';
			default: return p.toUpperCase();
		}
	}).join(mac ? '' : '+');
}
