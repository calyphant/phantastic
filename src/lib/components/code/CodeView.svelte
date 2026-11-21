<script lang="ts">
  import { sql } from "@codemirror/lang-sql";
  import { Compartment, EditorState } from "@codemirror/state";
  import { EditorView } from "@codemirror/view";
  import { untrack } from "svelte";
  import { readOnlyAttributes, tokenTheme } from "./theme.ts";

  let {
    code,
    label,
  }: {
    /** SQL to show, as the server produced it. */
    code: string;
    /** Names the view for assistive technology, such as "Migration SQL". */
    label: string;
  } = $props();

  let host = $state<HTMLDivElement>();
  let view: EditorView | undefined;
  let mounted = $state(false);
  const attributes = new Compartment();

  // The view is created in the browser only and destroyed with the component; the server and
  // the first paint show the same text in a plain block.
  $effect(() => {
    if (!host) return;
    const created = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: untrack(() => code),
        extensions: [
          sql(),
          tokenTheme,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.lineWrapping,
          attributes.of(readOnlyAttributes(untrack(() => label))),
        ],
      }),
    });
    view = created;
    mounted = true;
    return () => {
      created.destroy();
      view = undefined;
      mounted = false;
    };
  });

  $effect(() => {
    const next = readOnlyAttributes(label);
    view?.dispatch({ effects: attributes.reconfigure(next) });
  });

  // New SQL replaces the document. The view never writes back, so this cannot loop.
  $effect(() => {
    const next = code;
    if (view && view.state.doc.toString() !== next) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
    }
  });
</script>

<div data-slot="code-view" bind:this={host}>
  {#if !mounted}
    <pre
      class="overflow-x-auto rounded-md border bg-surface p-2 font-mono text-sm whitespace-pre-wrap">{code}</pre>
  {/if}
</div>
