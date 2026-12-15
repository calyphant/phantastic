import { vi } from "vitest";

// A reactive stand-in for `page` from `$app/state` and `goto` / `replaceState` from
// `$app/navigation`, for specs whose component keeps its state in the URL and navigates within
// the page: `goto` / `replaceState` change the URL and the component reads the new one, as in
// the app.
//
//   vi.mock("$app/state", async () => ({ page: (await import("#lib/testing/nav.svelte.ts")).nav.page }));
//   vi.mock("$app/navigation", async () => ({ goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto }));
//   vi.mock("$app/navigation", async () => ({ replaceState: (await import("#lib/testing/nav.svelte.ts")).nav.replaceState }));

class FakeNav {
  url = $state(new URL("http://localhost/"));
  /** `page` as components read it: `url` is a getter, so a read after `goto` sees the new one. */
  readonly page = Object.defineProperty({}, "url", { get: () => this.url }) as {
    readonly url: URL;
  };
  readonly goto = vi.fn(async (href: string) => {
    this.url = new URL(href, this.url);
  });
  readonly replaceState = vi.fn((href: string) => {
    this.url = new URL(href, this.url);
  });

  /** Start a spec at this address, with no calls recorded. */
  reset(href: string): void {
    this.url = new URL(href, "http://localhost/");
    this.goto.mockClear();
    this.replaceState.mockClear();
  }
}

export const nav = new FakeNav();
