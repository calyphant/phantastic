// src/lib/stores/command-palette.svelte.ts
/**
 * Command Palette Store
 *
 * Manages the global Cmd+K command palette state.
 * Commands are registered by components and pages;
 * the palette renders whatever is currently registered.
 *
 * Usage:
 *   import { commandPalette } from '$lib/stores/command-palette.svelte';
 *   commandPalette.open()
 *   commandPalette.register([{ id, label, icon, group, shortcut, action }])
 *   commandPalette.unregister(['id1', 'id2'])
 */

import type { Component } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

export interface Command {
	id:        string;
	label:     string;
	/** Optional subtitle / description */
	description?: string;
	/** Lucide icon component or a string icon name */
	icon?:     Component | string;
	group:     string;
	shortcut?: string;
	/** If true, command won't appear in search results but is still runnable */
	hidden?:   boolean;
	action:    () => void | Promise<void>;
}

function createCommandPaletteStore() {
	let isOpen   = $state(false);
	let query    = $state('');
	const commands = new SvelteMap<string, Command>();
	let selected = $state<string | null>(null);

	const filtered = $derived.by<Command[]>(() => {
		const q = query.trim().toLowerCase();
		const all = Array.from(commands.values()).filter(c => !c.hidden);
		if (!q) return all;
		return all.filter(c =>
			c.label.toLowerCase().includes(q) ||
			c.description?.toLowerCase().includes(q) ||
			c.group.toLowerCase().includes(q)
		);
	});

	const groupedFiltered = $derived.by<Record<string, Command[]>>(() => {
		const groups: Record<string, Command[]> = {};
		for (const cmd of filtered) {
			if (!groups[cmd.group]) groups[cmd.group] = [];
			groups[cmd.group].push(cmd);
		}
		return groups;
	});

	function open() {
		isOpen = true;
		query  = '';
		// Select first item by default
		const first = Array.from(commands.values()).find(c => !c.hidden);
		selected = first?.id ?? null;
	}

	function close() {
		isOpen   = false;
		query    = '';
		selected = null;
	}

	function toggle() {
		if (isOpen) close(); else open();
	}

	function register(newCommands: Command[]) {
		for (const cmd of newCommands) commands.set(cmd.id, cmd);
	}

	function unregister(ids: string[]) {
		for (const id of ids) commands.delete(id);
	}

	async function run(id: string) {
		const cmd = commands.get(id);
		if (!cmd) return;
		close();
		await cmd.action();
	}

	function selectNext() {
		const ids = filtered.map(c => c.id);
		if (!ids.length) return;
		const idx = selected ? ids.indexOf(selected) : -1;
		selected = ids[(idx + 1) % ids.length];
	}

	function selectPrev() {
		const ids = filtered.map(c => c.id);
		if (!ids.length) return;
		const idx = selected ? ids.indexOf(selected) : 0;
		selected = ids[(idx - 1 + ids.length) % ids.length];
	}

	async function runSelected() {
		if (selected) await run(selected);
	}

	return {
		get isOpen()          { return isOpen; },
		get query()           { return query; },
		set query(v: string)  { query = v; selected = filtered[0]?.id ?? null; },
		get commands()        { return commands; },
		get filtered()        { return filtered; },
		get groupedFiltered() { return groupedFiltered; },
		get selected()        { return selected; },
		set selected(id: string | null) { selected = id; },
		open,
		close,
		toggle,
		register,
		unregister,
		run,
		selectNext,
		selectPrev,
		runSelected,
	};
}

export const commandPalette = createCommandPaletteStore();
