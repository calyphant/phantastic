import { QueryClient } from "@tanstack/svelte-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationResponse } from "#lib/api/index.ts";

const api = vi.hoisted(() => ({
  markRead: vi.fn(),
  archive: vi.fn(),
  hardDelete: vi.fn(),
}));

vi.mock("#lib/api/index.ts", async (original) => ({
  ...(await original<typeof import("#lib/api/index.ts")>()),
  browserClient: () => ({}),
  markRead: api.markRead,
  archive: api.archive,
  hardDelete: api.hardDelete,
}));
vi.mock("svelte-sonner", () => ({
  toast: Object.assign(() => 1, { error: () => 1, dismiss: () => {} }),
}));

const { ApiError } = await import("#lib/api/index.ts");
const { createNotificationActions } = await import("./actions.svelte.ts");
const { notificationsKeys } = await import("./keys.ts");

const row = (id: string, over: Partial<NotificationResponse> = {}) =>
  ({ id, title: id, read: false, is_pinned: false, deleted_at: null, ...over }) as never;
const LIST = notificationsKeys.list({ tab: "all", workspaceId: null, kind: null });

function setup() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(LIST, {
    pageParams: [0],
    pages: [{ items: [row("1"), row("2")], total: 2, hasMore: false }],
  });
  const onError = vi.fn();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const actions = createNotificationActions(queryClient, onError);
  const rows = () =>
    queryClient.getQueryData<{ pages: { items: NotificationResponse[] }[] }>(LIST)!.pages[0]!.items;
  const find = (id: string) => rows().find((r) => r.id === id);
  return { queryClient, actions, onError, invalidate, rows, find };
}

function deferred() {
  let reject!: (error: unknown) => void;
  let resolve!: () => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(() => vi.clearAllMocks());

describe("notification actions (task 40)", () => {
  it("a refused action puts back only its own row, not another row's change (C3)", async () => {
    const { actions, onError, find } = setup();
    const read = deferred();
    api.markRead.mockReturnValueOnce(read.promise);
    api.archive.mockResolvedValueOnce(undefined);
    const reading = actions.read(row("1"));
    expect(find("1")!.read).toBe(true);
    await actions.archive(row("2"));
    read.reject(new ApiError({ status: 500, code: "unknown" }));
    await reading;
    expect(find("1")!.read).toBe(false);
    expect(find("2")!.deleted_at).not.toBeNull();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("a 404 drops the row quietly (D13)", async () => {
    const { actions, onError, find } = setup();
    api.markRead.mockRejectedValueOnce(new ApiError({ status: 404, code: "unknown" }));
    await actions.read(row("1"));
    expect(find("1")).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  it("sends one request per row and action, however often it is pressed", async () => {
    const { actions } = setup();
    const read = deferred();
    api.markRead.mockReturnValueOnce(read.promise);
    const first = actions.read(row("1"));
    expect(actions.busy.has("1:read")).toBe(true);
    await actions.read(row("1"));
    expect(api.markRead).toHaveBeenCalledOnce();
    read.resolve();
    await first;
    expect(actions.busy.has("1:read")).toBe(false);
  });

  it("reads the lists and the unread count again after every action, success or not", async () => {
    const { actions, invalidate } = setup();
    api.markRead.mockResolvedValueOnce(undefined);
    await actions.read(row("1"));
    api.hardDelete.mockRejectedValueOnce(new ApiError({ status: 500, code: "unknown" }));
    await actions.remove(row("2"));
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys.filter((k) => k === JSON.stringify(notificationsKeys.lists()))).toHaveLength(2);
    expect(keys.filter((k) => k === JSON.stringify(notificationsKeys.unread()))).toHaveLength(2);
  });
});
