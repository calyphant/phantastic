<!-- src/lib/components/query-editor/QueryEditor.svelte -->
<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { EditorState } from '@codemirror/state';
	import { EditorView, keymap, placeholder as cmPlaceholder, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view';
	import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
	import { sql, PostgreSQL } from '@codemirror/lang-sql';
	import { oneDark } from '@codemirror/theme-one-dark';
	import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
	import { bracketMatching, foldGutter, syntaxHighlighting, defaultHighlightStyle, indentOnInput } from '@codemirror/language';
	import { theme } from '$lib/stores/theme.svelte';
	import type { SchemaSnapshot } from '$lib/api/schema';

	interface Props {
		value: string;
		onchange?: (value: string) => void;
		onrun?: () => void;
		schema?: SchemaSnapshot | null;
		class?: string;
		readonly?: boolean;
		placeholder?: string;
	}

	let {
		value      = $bindable(''),
		onchange,
		onrun,
		schema     = null,
		class: className = '',
		readonly   = false,
		placeholder = 'SELECT * FROM ...',
	}: Props = $props();

	let container = $state<HTMLDivElement | null>(null);
	let view: EditorView | null = null;

	// Build schema completions from snapshot
	function buildSchemaCompletions(snapshot: SchemaSnapshot | null) {
		if (!snapshot) return {};

		const tables: Record<string, string[]> = {};
		for (const t of snapshot.tables) {
			tables[t.name] = t.columns.map(c => c.name);
		}
		return tables;
	}

	// Light theme that matches our CSS variables
	const lightTheme = EditorView.theme({
		'&': {
			fontSize: '0.8125rem',
			fontFamily: 'var(--font-mono)',
			height: '100%',
			backgroundColor: 'transparent',
		},
		'.cm-content': {
			padding: '12px 0',
			minHeight: '100px',
			caretColor: 'var(--brand)',
		},
		'.cm-gutters': {
			backgroundColor: 'var(--surface-subtle)',
			borderRight: '1px solid var(--border)',
			color: 'var(--text-muted)',
			fontSize: '0.6875rem',
		},
		'.cm-lineNumbers .cm-gutterElement': {
			padding: '0 10px 0 14px',
			minWidth: '36px',
		},
		'.cm-activeLine': {
			backgroundColor: 'color-mix(in srgb, var(--brand) 4%, transparent)',
		},
		'.cm-activeLineGutter': {
			backgroundColor: 'color-mix(in srgb, var(--brand) 8%, var(--surface-subtle))',
		},
		'.cm-cursor': {
			borderLeftColor: 'var(--brand)',
		},
		'.cm-selectionBackground, ::selection': {
			backgroundColor: 'var(--brand-subtle) !important',
		},
		'.cm-tooltip': {
			backgroundColor: 'var(--surface)',
			border: '1px solid var(--border)',
			borderRadius: 'var(--radius-md)',
			boxShadow: 'var(--shadow-lg)',
			fontSize: '0.75rem',
		},
		'.cm-tooltip-autocomplete > ul': {
			fontFamily: 'var(--font-mono)',
			maxHeight: '200px',
		},
		'.cm-tooltip-autocomplete > ul > li': {
			padding: '3px 10px',
		},
		'.cm-tooltip-autocomplete > ul > li[aria-selected]': {
			backgroundColor: 'var(--brand-subtle)',
			color: 'var(--brand)',
		},
		'.cm-placeholder': {
			color: 'var(--text-muted)',
		},
	});

	function buildExtensions(isDark: boolean, snapshot: SchemaSnapshot | null) {
		const schemaCompletions = buildSchemaCompletions(snapshot);

		return [
			lineNumbers(),
			foldGutter(),
			highlightActiveLine(),
			drawSelection(),
			bracketMatching(),
			closeBrackets(),
			indentOnInput(),
			history(),
			autocompletion({ override: [] }),
			sql({
				dialect: PostgreSQL,
				schema: schemaCompletions,
				upperCaseKeywords: false,
			}),
			...(isDark ? [oneDark] : [syntaxHighlighting(defaultHighlightStyle), lightTheme]),
			cmPlaceholder(placeholder),
			keymap.of([
				{
					key: 'Mod-Enter',
					run: () => {
						onrun?.();
						return true;
					},
				},
				indentWithTab,
				...closeBracketsKeymap,
				...defaultKeymap,
				...historyKeymap,
				...completionKeymap,
			]),
			EditorState.readOnly.of(readonly),
			EditorView.updateListener.of((update) => {
				if (update.docChanged) {
					const newVal = update.state.doc.toString();
					value = newVal;
					onchange?.(newVal);
				}
			}),
			EditorView.lineWrapping,
		];
	}

	function createView(el: HTMLDivElement) {
		const state = EditorState.create({
			doc: value,
			extensions: buildExtensions(theme.isDark, schema),
		});

		view = new EditorView({
			state,
			parent: el,
		});
	}

	// Sync external value changes into the editor (without re-creating)
	$effect(() => {
		if (!view) return;
		const current = view.state.doc.toString();
		if (current !== value) {
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: value || '' },
			});
		}
	});

	// Recreate when theme or schema changes
	$effect(() => {
		const isDark = theme.isDark;
		const snap   = schema;
		if (!view || !container) return;

		// Keep track of the current scroll position or focus if possible, 
		// but at least use the latest 'value' to avoid losing state during recreation.
		const latestValue = value;

		view.destroy();
		view = null;

		const state = EditorState.create({
			doc: latestValue,
			extensions: buildExtensions(isDark, snap),
		});

		view = new EditorView({ state, parent: container });
	});

	onMount(() => {
		if (container) createView(container);
	});

	onDestroy(() => {
		view?.destroy();
	});

	/** Focus the editor programmatically */
	export function focus() {
		view?.focus();
	}

	/** Get current selection text */
	export function getSelection(): string {
		if (!view) return '';
		const sel = view.state.selection.main;
		return view.state.sliceDoc(sel.from, sel.to);
	}
</script>

<div class="query-editor-wrap {className}" bind:this={container}></div>

<style>
	.query-editor-wrap {
		height: 100%;
		overflow: hidden;
	}

	.query-editor-wrap :global(.cm-editor) {
		height: 100%;
		outline: none;
	}

	.query-editor-wrap :global(.cm-scroller) {
		overflow: auto;
		font-family: var(--font-mono);
	}
</style>
