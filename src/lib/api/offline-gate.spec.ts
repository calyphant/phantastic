import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT, browserClient, getUnreadCount, onNetworkFailure, setOfflineGate } from "./index";

// `browserClient` holds calls while the tab is offline and reports a call that got no answer
// (`#lib/features/connectivity`). Holding is not a retry: nothing goes out until the gate opens.

const urlOf = (input: RequestInfo | URL) => (input instanceof Request ? input.url : String(input));

const answer = () =>
  new Response(JSON.stringify({ unread: 3 }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  vi.stubGlobal("location", { origin: "http://console.test" });
});
afterEach(() => {
  setOfflineGate(null);
  vi.unstubAllGlobals();
});

describe("browserClient offline gate", () => {
  it("sends nothing until the gate opens, then sends the call once", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) => answer());
    vi.stubGlobal("fetch", fetch);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    setOfflineGate(() => gate);
    const call = getUnreadCount(browserClient(ACCOUNT));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetch).not.toHaveBeenCalled();
    open();
    await expect(call).resolves.toBe(3);
    // The proxy's token refresh is not a call to the API route.
    const sent = fetch.mock.calls.filter(([input]) => urlOf(input).includes("/api/v1/"));
    expect(sent).toHaveLength(1);
  });

  it("reports a call that got no answer, and not one the caller aborted", async () => {
    const failures = vi.fn();
    const stop = onNetworkFailure(failures);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (urlOf(input).includes("/api/v1/")) {
          throw new TypeError("Failed to fetch");
        }
        return new Response(null, { status: 204 });
      })
    );
    await expect(getUnreadCount(browserClient(ACCOUNT))).rejects.toThrow();
    expect(failures).toHaveBeenCalledOnce();

    const controller = new AbortController();
    controller.abort();
    await expect(getUnreadCount(browserClient(ACCOUNT), controller.signal)).rejects.toThrow();
    expect(failures).toHaveBeenCalledOnce();
    stop();
  });
});
