<!-- src/lib/components/SearchSelect.svelte -->
<!-- Searchable single-select: shadcn Button trigger + floating panel with a
  search field and a filtered option list. Fully picker-driven — the trigger is
  a button, never a text input, so values can only come from the option list.
  The panel portals to <body> (fixed position, z 700) so drawer/modal layers
  and scroll containers can't bury or clip it. -->
<script lang="ts">
  import { tick } from "svelte";
  import { Portal } from "bits-ui";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import Button from "#lib/components/ui/button/button.svelte";

  export interface SearchSelectOption {
    value: string;
    label: string;
  }

  interface Props {
    options: SearchSelectOption[];
    value: string;
    placeholder?: string;
    ariaLabel: string;
    id?: string;
    // Called on every pick, in addition to the bindable `value` update, for
    // parents that derive selection state instead of binding it directly.
    onselect?: (value: string) => void;
    // When nothing is selected yet, scroll the list to this option value on
    // open (e.g. the current year) instead of the top of the list.
    visibleValue?: string;
  }

  let {
    options,
    value = $bindable(),
    placeholder = "Select…",
    ariaLabel,
    id,
    onselect,
    visibleValue,
  }: Props = $props();

  let open = $state(false);
  let query = $state("");
  let active = $state(0);
  let above = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let panelEl = $state<HTMLDivElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let pos = $state({ top: 0, left: 0, width: 0 });

  const selectedLabel = $derived(options.find((o) => o.value === value)?.label ?? "");

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)
    );
  });

  function measure() {
    const r = triggerEl?.getBoundingClientRect();
    if (!r) return;
    const estH = 300;
    above = r.bottom + estH > window.innerHeight && r.top > estH;
    pos = {
      top: above ? 0 : r.bottom + 4,
      left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8)),
      width: Math.max(r.width, 180),
    };
    if (above) {
      pos = { ...pos, top: Math.max(8, r.top - estH - 4) };
    }
  }

  function openMenu() {
    if (open) {
      close();
      return;
    }
    measure();
    query = "";
    const idx = options.findIndex((o) => o.value === value);
    active = idx >= 0 ? idx : 0;
    open = true;
    void tick().then(() => {
      inputEl?.focus();
      // Open the list scrolled to the current pick — else `visibleValue`
      // (e.g. the current year) when nothing is picked yet. Manual scrollTop
      // math — not scrollIntoView — so the page itself never scrolls (which
      // would instantly close the panel via the window scroll handler).
      const list = panelEl?.querySelector(".search-select__list");
      const sel =
        panelEl?.querySelector<HTMLElement>('[aria-selected="true"]') ??
        (visibleValue
          ? panelEl?.querySelector<HTMLElement>(`[data-value="${visibleValue}"]`)
          : null);
      if (list && sel) {
        const delta = sel.getBoundingClientRect().top - list.getBoundingClientRect().top;
        list.scrollTop += delta - list.clientHeight / 2 + sel.clientHeight / 2;
      }
    });
  }

  function close() {
    open = false;
  }

  function pick(v: string) {
    value = v;
    onselect?.(v);
    close();
    triggerEl?.focus();
  }

  function onWindowPointerDown(e: MouseEvent) {
    if (!open) return;
    const t = e.target as Node | null;
    if (t && ((panelEl && panelEl.contains(t)) || (triggerEl && triggerEl.contains(t)))) return;
    close();
  }

  function onWindowKeyDown(e: KeyboardEvent) {
    if (open && e.key === "Escape") close();
  }

  function onWindowScroll() {
    if (open) close();
  }

  function moveActive(delta: number) {
    if (!filtered.length) return;
    active = (active + delta + filtered.length) % filtered.length;
    document
      .getElementById(`${id ?? "search-select"}-option-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }

  function onInputKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = filtered[active];
      if (opt) pick(opt.value);
    }
  }

  $effect(() => {
    // Keep the highlight inside the filtered list as the query changes.
    void query;
    void filtered.length;
    if (active >= filtered.length) active = 0;
  });
</script>

<svelte:window
  onpointerdown={onWindowPointerDown}
  onkeydown={onWindowKeyDown}
  onscroll={onWindowScroll}
  onresize={onWindowScroll}
/>

<Button
  variant="outline"
  size="sm"
  bind:ref={triggerEl}
  aria-label={ariaLabel}
  aria-haspopup="listbox"
  aria-expanded={open}
  onclick={openMenu}
>
  <span class:search-select__placeholder={!selectedLabel}>
    {selectedLabel || placeholder}
  </span>
  <ChevronDownIcon />
</Button>

{#if open}
  <Portal>
    <div
      bind:this={panelEl}
      class="search-select__panel"
      role="dialog"
      aria-label={ariaLabel}
      style:top="{pos.top}px"
      style:left="{pos.left}px"
      style:width="{pos.width}px"
      style:max-height={above ? `${pos.top - 8}px` : undefined}
    >
      <div class="search-select__search">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
          <circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="1.2" />
          <path d="M9 9l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
        </svg>
        <input
          bind:this={inputEl}
          id={id ? `${id}-search` : undefined}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={id ? `${id}-listbox` : undefined}
          aria-activedescendant={filtered.length
            ? `${id ?? "search-select"}-option-${active}`
            : undefined}
          aria-label="Search options"
          autocomplete="off"
          spellcheck={false}
          placeholder="Type to search…"
          bind:value={query}
          onkeydown={onInputKeyDown}
        />
      </div>
      {#if filtered.length}
        <div
          id={id ? `${id}-listbox` : undefined}
          class="search-select__list"
          role="listbox"
          aria-label={ariaLabel}
        >
          {#each filtered as opt, i (opt.value)}
            <button
              type="button"
              id={`${id ?? "search-select"}-option-${i}`}
              role="option"
              data-value={opt.value}
              aria-selected={opt.value === value}
              class="search-select__option"
              class:search-select__option--active={i === active}
              class:search-select__option--selected={opt.value === value}
              onmouseenter={() => (active = i)}
              onclick={() => pick(opt.value)}
            >
              <span class="search-select__check" aria-hidden="true">
                {#if opt.value === value}✓{/if}
              </span>
              {opt.label}
            </button>
          {/each}
        </div>
      {:else}
        <p class="search-select__empty">No matches for “{query.trim()}”.</p>
      {/if}
    </div>
  </Portal>
{/if}

<style>
  .search-select__placeholder {
    color: var(--text-muted);
  }

  .search-select__panel {
    position: fixed;
    z-index: 700;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--popover);
    color: var(--popover-foreground);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
    animation: search-select-in 0.1s ease both;
  }
  @keyframes search-select-in {
    from {
      opacity: 0;
      transform: translateY(-3px) scale(0.99);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .search-select__search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--border);
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .search-select__search input {
    flex: 1;
    min-width: 0;
    background: none;
    border: none;
    outline: none;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
  }
  .search-select__search input::placeholder {
    color: var(--text-muted);
  }

  .search-select__list {
    overflow-y: auto;
    max-height: 240px;
    padding: 4px;
  }

  .search-select__option {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 5px 8px;
    background: none;
    border: none;
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    text-align: left;
  }
  .search-select__option--active {
    background: var(--brand-subtle);
    color: var(--brand);
  }
  .search-select__option--selected {
    font-weight: 700;
  }
  .search-select__check {
    width: 14px;
    flex-shrink: 0;
    color: var(--brand);
    font-weight: 700;
  }

  .search-select__empty {
    margin: 0;
    padding: 10px;
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
  }
</style>
