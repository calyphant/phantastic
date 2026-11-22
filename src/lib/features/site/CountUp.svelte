<script lang="ts">
  import { count } from "./mocks/format.ts";

  // A number that counts up from zero the first time it scrolls into view, like rows arriving.
  // The server renders the final value, so the page reads right without scripts, and a reader
  // who asked for reduced motion sees the final value at once.
  let {
    value,
    durationMs = 1400,
    render,
  }: {
    value: number;
    durationMs?: number;
    /** Wraps the formatted number in its sentence, such as "{count} rows so far". */
    render: (formatted: string) => string;
  } = $props();

  let shown = $state<number | null>(null);
  const text = $derived(render(count(shown ?? value)));

  function animate(node: HTMLElement) {
    if (
      typeof IntersectionObserver === "undefined" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    shown = 0;
    let frame = 0;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs);
        // Ease out, so the count slows as it settles, the way a stream tails off.
        shown = Math.round(value * (1 - (1 - t) ** 3));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }
</script>

<span {@attach animate} class="tabular-nums">{text}</span>
