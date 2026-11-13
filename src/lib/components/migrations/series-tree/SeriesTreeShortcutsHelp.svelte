<script lang="ts">
  interface Props {
    open: boolean;
    onClose: () => void;
  }

  let { open, onClose }: Props = $props();

  interface Shortcut {
    keys: readonly string[];
    label: string;
  }

  const SECTIONS: readonly { title: string; shortcuts: readonly Shortcut[] }[] = [
    {
      title: "Navigation",
      shortcuts: [
        { keys: ["↑", "↓", "←", "→"], label: "Walk the tree (respects orientation)" },
        { keys: ["["], label: "Previous sibling" },
        { keys: ["]"], label: "Next sibling" },
        { keys: ["a"], label: "Jump to active series" },
        { keys: ["Right-click"], label: "Focus a subtree (dim everything else)" },
      ],
    },
    {
      title: "Selection",
      shortcuts: [
        { keys: ["Enter"], label: "Open selected series in the timeline" },
        { keys: ["."], label: "Open actions menu for selected node" },
        { keys: ["Esc"], label: "Close popover, then clear selection" },
      ],
    },
    {
      title: "View",
      shortcuts: [
        { keys: ["f"], label: "Fit tree to view" },
        { keys: ["0"], label: "Reset zoom to 100%" },
        { keys: ["+"], label: "Zoom in" },
        { keys: ["-"], label: "Zoom out" },
        { keys: ["o"], label: "Cycle orientation (TB → LR → BT → RL)" },
      ],
    },
    {
      title: "Search / help",
      shortcuts: [
        { keys: ["/"], label: "Focus search box" },
        { keys: ["?"], label: "Toggle this help" },
      ],
    },
  ];
</script>

{#if open}
  <div
    class="ser-tree-help__backdrop"
    role="presentation"
    onclick={onClose}
    onkeydown={(e) => {
      if (e.key === "Escape") onClose();
    }}
  ></div>
  <div class="ser-tree-help" role="dialog" aria-modal="true" aria-labelledby="ser-tree-help-title">
    <div class="ser-tree-help__head">
      <h2 id="ser-tree-help-title">Keyboard shortcuts</h2>
      <button
        type="button"
        class="ser-tree-help__close"
        onclick={onClose}
        aria-label="Close shortcuts help">×</button
      >
    </div>
    <div class="ser-tree-help__body">
      {#each SECTIONS as section (section.title)}
        <section>
          <h3>{section.title}</h3>
          <dl>
            {#each section.shortcuts as sc (sc.keys.join("+") + sc.label)}
              <div>
                <dt>
                  {#each sc.keys as key (key)}
                    <kbd>{key}</kbd>
                  {/each}
                </dt>
                <dd>{sc.label}</dd>
              </div>
            {/each}
          </dl>
        </section>
      {/each}
    </div>
    <p class="ser-tree-help__foot">
      Press <kbd>?</kbd> or <kbd>Esc</kbd> to close.
    </p>
  </div>
{/if}

<style>
  .ser-tree-help__backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 30%, transparent);
    z-index: 40;
  }

  .ser-tree-help {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 41;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 12px;
    box-shadow: var(--shadow-xl);
    padding: 1rem 1.25rem 1.25rem;
    width: min(560px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
  }

  .ser-tree-help__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }

  .ser-tree-help__head h2 {
    margin: 0;
    font-size: 1rem;
    color: var(--text-primary);
  }

  .ser-tree-help__close {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 1.25rem;
    line-height: 1;
    padding: 2px 6px;
    cursor: pointer;
    border-radius: 4px;
  }

  .ser-tree-help__close:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .ser-tree-help__body {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  }

  .ser-tree-help__body h3 {
    margin: 0 0 0.25rem;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  .ser-tree-help__body dl {
    margin: 0;
    display: grid;
    gap: 0.25rem;
  }

  .ser-tree-help__body dl > div {
    display: grid;
    grid-template-columns: 6rem 1fr;
    gap: 0.5rem;
    align-items: center;
    font-size: 0.8125rem;
  }

  .ser-tree-help__body dt {
    display: inline-flex;
    gap: 2px;
    flex-wrap: wrap;
  }

  .ser-tree-help__body dd {
    margin: 0;
    color: var(--text-secondary);
  }

  kbd {
    display: inline-block;
    min-width: 1.25rem;
    padding: 0 4px;
    font: inherit;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-bottom-width: 2px;
    border-radius: 4px;
    text-align: center;
  }

  .ser-tree-help__foot {
    margin: 0.75rem 0 0;
    color: var(--text-muted);
    font-size: 0.75rem;
    text-align: right;
  }
</style>
