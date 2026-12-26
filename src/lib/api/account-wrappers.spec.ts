import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  archive,
  changePassword,
  completeOnboarding,
  createApiClient,
  createApiKey,
  createWorkspace,
  deleteMe,
  emptyTrash,
  getUnreadCount,
  getWorkspaceSlots,
  hardDelete,
  isApiError,
  listMyApiKeys,
  listNotifications,
  logoutAll,
  markAllRead,
  markRead,
  markUnread,
  removeAvatar,
  requestEmailChange,
  restore,
  revokeAllApiKeys,
  revokeApiKey,
  setPinned,
  updateMe,
  updatePreferences,
  uploadAvatar,
} from "#lib/api/index.ts";
import { apiKeys, defaultPreferences, slotsLeft } from "#lib/testing/api/fixtures/account.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// The Phase 1 wrappers send the documented bodies and read the documented answers (tasks 1 to 3).

const client = createApiClient({ baseUrl: "http://api.test" });
const pair = { access_token: "a", refresh_token: "r", token_type: "bearer" as const };

/** Records the JSON body of the one request the handler sees. */
function capture() {
  const seen: { body: unknown; url: string; method: string }[] = [];
  return {
    seen,
    async take(request: { clone(): { text(): Promise<string> }; url: string; method: string }) {
      const text = await request.clone().text();
      seen.push({ body: text ? JSON.parse(text) : null, url: request.url, method: request.method });
    },
  };
}

describe("auth wrappers (task 1)", () => {
  it("changePassword sends both passwords and returns the new pair", async () => {
    const c = capture();
    server.use(
      handle(op.changePasswordApiV1AuthChangePasswordPost, async ({ request }) => {
        await c.take(request);
        return pair;
      })
    );
    await expect(changePassword(client, { old_password: "o", new_password: "n" })).resolves.toEqual(
      pair
    );
    expect(c.seen[0]!.body).toEqual({ old_password: "o", new_password: "n" });
  });

  it("requestEmailChange and logoutAll send what the route takes", async () => {
    const c = capture();
    server.use(
      handle(op.requestEmailChangeApiV1AuthChangeEmailRequestPost, async ({ request }) => {
        await c.take(request);
        return { message: "ok" };
      }),
      handle(op.logoutAllApiV1AuthLogoutAllPost, async ({ request }) => {
        await c.take(request);
        return undefined;
      })
    );
    await requestEmailChange(client, { current_password: "p", new_email: "x@example.com" });
    await logoutAll(client);
    expect(c.seen.map((s) => s.body)).toEqual([
      { current_password: "p", new_email: "x@example.com" },
      null,
    ]);
  });
});

describe("users wrappers (task 2)", () => {
  it("updatePreferences wraps the patch in `updates`", async () => {
    const c = capture();
    server.use(
      handle(op.updateUserPreferencesApiV1UsersMePreferencesPatch, async ({ request }) => {
        await c.take(request);
        return defaultPreferences;
      })
    );
    await updatePreferences(client, { theme: "dark" });
    expect(c.seen[0]!.body).toEqual({ updates: { theme: "dark" } });
  });

  it("updatePreferences refuses an empty patch before any request", async () => {
    await expect(updatePreferences(client, {})).rejects.toThrow(/nothing to change/);
    await expect(updatePreferences(client, { notifications: {} })).rejects.toThrow(/empty/);
  });

  it("updateMe sends only the profile fields given", async () => {
    const c = capture();
    server.use(
      handle(op.updateUserProfileApiV1UsersMePatch, async ({ request }) => {
        await c.take(request);
        return signedInUser;
      })
    );
    await updateMe(client, { platform_avatar_slug: "tide" });
    expect(c.seen[0]!.body).toEqual({ platform_avatar_slug: "tide" });
  });

  it("uploadAvatar sends the file as multipart field `file`", async () => {
    let field: FormDataEntryValue | null = null;
    server.use(
      handle(op.uploadCustomAvatarApiV1UsersMeAvatarPost, async ({ request }) => {
        field = (await request.formData()).get("file");
        return signedInUser;
      })
    );
    await uploadAvatar(client, new Blob(["png"], { type: "image/png" }));
    expect(field).toBeInstanceOf(Blob);
  });

  it("reads keys, removes the avatar, revokes a key, deletes the account, completes onboarding", async () => {
    server.use(
      handle(op.listUserApiKeysApiV1UsersMeApiKeysGet, () => ({ api_keys: apiKeys })),
      handle(op.deleteCustomAvatarApiV1UsersMeAvatarDelete, () => signedInUser),
      handle(op.revokeUserApiKeyApiV1UsersMeApiKeysKeyIdDelete, ({ params }) =>
        params.key_id === "key-ci" ? undefined : problem(404, { code: "not_found" })
      ),
      handle(op.deleteAccountApiV1UsersMeDelete, () => undefined),
      handle(op.completeMyOnboardingApiV1UsersMeOnboardingCompletePost, () => ({
        complete: true,
        completed_at: "2026-11-22T10:00:00Z",
        next_step: null,
        steps: [],
      }))
    );
    expect(await listMyApiKeys(client)).toHaveLength(3);
    expect((await removeAvatar(client)).id).toBe(signedInUser.id);
    await revokeApiKey(client, "key-ci");
    await expect(revokeApiKey(client, "gone")).rejects.toSatisfy(
      (error) => isApiError(error) && error.status === 404
    );
    await deleteMe(client);
    expect((await completeOnboarding(client)).complete).toBe(true);
  });

  it("revokeAllApiKeys sends DELETE with no body and returns the revoked count", async () => {
    const c = capture();
    server.use(
      handle(op.revokeAllUserApiKeysApiV1UsersMeApiKeysDelete, async ({ request }) => {
        await c.take(request);
        return { revoked: 2 };
      })
    );
    expect(await revokeAllApiKeys(client)).toBe(2);
    expect(c.seen[0]).toMatchObject({ method: "DELETE", body: null });
  });
});

describe("workspace wrappers (task 24)", () => {
  it("reads the slots and creates a workspace with a name and its retry key", async () => {
    const c = capture();
    const keys: (string | null)[] = [];
    server.use(
      handle(op.workspaceSlotsApiV1BillingWorkspaceSlotsGet, () => slotsLeft),
      handle(op.createWorkspaceEndpointApiV1TeamsWorkspacesPost, async ({ request }) => {
        await c.take(request);
        keys.push(request.headers.get("idempotency-key"));
        return HttpResponse.json(
          { id: "w1", name: "New", slug: "new-1", billing_tier: "explorer", subdomain: null },
          { status: 201 }
        );
      })
    );
    expect((await getWorkspaceSlots(client)).workspace_slots_remaining).toBe(2);
    expect((await createWorkspace(client, { name: "New" }, "k-1")).id).toBe("w1");
    expect(c.seen[0]!.body).toEqual({ name: "New" });
    expect(keys).toEqual(["k-1"]);
  });
});

describe("notifications wrappers (task 3)", () => {
  const list = (headers: Record<string, string>) =>
    http.get("*/api/v1/notifications", () => HttpResponse.json([], { headers }));

  it("reads a full page's paging headers", async () => {
    server.use(list({ "x-total-count": "120", "x-has-more": "true" }));
    await expect(listNotifications(client, { limit: 50 })).resolves.toEqual({
      items: [],
      total: 120,
      hasMore: true,
    });
  });

  it("reads the last page", async () => {
    server.use(list({ "x-total-count": "120", "x-has-more": "false" }));
    expect((await listNotifications(client, { offset: 100 })).hasMore).toBe(false);
  });

  it("gives null for headers that are missing or not numbers", async () => {
    server.use(list({}));
    await expect(listNotifications(client)).resolves.toMatchObject({ total: null, hasMore: null });
    server.use(list({ "x-total-count": "many", "x-has-more": "maybe" }));
    await expect(listNotifications(client)).resolves.toMatchObject({ total: null, hasMore: null });
  });

  it("sends the filters as the query", async () => {
    let url = "";
    server.use(
      http.get("*/api/v1/notifications", ({ request }) => {
        url = request.url;
        return HttpResponse.json([]);
      })
    );
    await listNotifications(client, {
      unread_only: true,
      kind: "backup_failed",
      limit: 10,
      deleted: "only",
      pinned: true,
      sort: "deleted_at",
      direction: "desc",
      pinned_first: false,
    });
    const query = new URL(url).searchParams;
    expect(query.get("unread_only")).toBe("true");
    expect(query.get("deleted")).toBe("only");
    expect(query.get("pinned")).toBe("true");
    expect(query.get("sort")).toBe("deleted_at");
    expect(query.get("direction")).toBe("desc");
    expect(query.get("pinned_first")).toBe("false");
    expect(query.get("kind")).toBe("backup_failed");
    expect(query.get("limit")).toBe("10");
  });

  it("row actions call their routes", async () => {
    const hits: string[] = [];
    const hit = (name: string, body: object | undefined) => () => {
      hits.push(name);
      return body as never;
    };
    server.use(
      // First, as on the server: `/trash` would otherwise match `{notification_id}`.
      handle(op.emptyNotificationTrashApiV1NotificationsTrashDelete, () => ({ purged: 3 })),
      handle(op.getUnreadCountApiV1NotificationsUnreadCountGet, () => ({ unread: 4 })),
      handle(
        op.markNotificationReadApiV1NotificationsNotificationIdReadPatch,
        hit("read", { read: true })
      ),
      handle(
        op.markNotificationUnreadApiV1NotificationsNotificationIdUnreadPatch,
        hit("unread", { read: false })
      ),
      handle(
        op.toggleNotificationPinApiV1NotificationsNotificationIdPinPatch,
        hit("pin", { is_pinned: true })
      ),
      handle(
        op.softDeleteUserNotificationApiV1NotificationsNotificationIdDelete,
        hit("archive", { archived: true })
      ),
      handle(
        op.restoreUserNotificationApiV1NotificationsNotificationIdRestorePatch,
        hit("restore", { restored: true })
      ),
      handle(
        op.hardDeleteUserNotificationApiV1NotificationsNotificationIdHardDelete,
        hit("hard", undefined)
      ),
      handle(op.markAllNotificationsReadApiV1NotificationsReadAllPatch, () => ({ updated: 7 }))
    );
    expect(await getUnreadCount(client)).toBe(4);
    await markRead(client, "n1");
    await markUnread(client, "n1");
    await setPinned(client, "n1", true);
    await archive(client, "n1");
    await restore(client, "n1");
    await hardDelete(client, "n1");
    expect(await emptyTrash(client)).toBe(3);
    expect(await markAllRead(client)).toBe(7);
    expect(hits).toEqual(["read", "unread", "pin", "archive", "restore", "hard"]);
  });
});

describe("createApiKey (Phase 2, task 2)", () => {
  const created = {
    id: "k1",
    key: "caly_secret",
    name: "CI",
    preview: "caly_…cret",
    scope: "read" as const,
    warning: "Store this key now.",
    workspace_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  };

  it("sends the minimum body", async () => {
    const c = capture();
    server.use(
      handle(op.createUserApiKeyApiV1UsersMeApiKeysPost, async ({ request }) => {
        await c.take(request);
        return created;
      })
    );
    expect((await createApiKey(client, { name: "CI" })).key).toBe("caly_secret");
    expect(c.seen[0]!.body).toEqual({ name: "CI" });
    expect(c.seen[0]!.method).toBe("POST");
  });

  it("sends a full body with scope, expiry and the workspace check", async () => {
    const c = capture();
    server.use(
      handle(op.createUserApiKeyApiV1UsersMeApiKeysPost, async ({ request }) => {
        await c.take(request);
        return { ...created, scope: "admin" as const };
      })
    );
    const body = {
      name: "Deploy",
      scope: "admin" as const,
      expires_at: "2027-01-01T00:00:00+00:00",
      workspace_id: created.workspace_id,
    };
    expect((await createApiKey(client, body)).scope).toBe("admin");
    expect(c.seen[0]!.body).toEqual(body);
  });
});
