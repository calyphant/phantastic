import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { storageConfigState, storageSummaryResponse } from "#lib/testing/api/fixtures/backups.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import StorageFixture from "./storage.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("StorageSettingsView", () => {
  it("renders pool usage, connected banner, and preserves inputs on 422 probe error", async () => {
    worker.use(
      sessionFresh(),
      handle(op.setStorageConfigApiV1BackupsStoragePut, () =>
        HttpResponse.json(
          { code: "STORAGE_PROBE_FAILED", error: "Probe failed: bucket does not exist" },
          { status: 422 }
        )
      ),
      http.get("*/api/v1/backups/storage*", () => HttpResponse.json(storageConfigState))
    );

    const screen = await render(StorageFixture, {
      workspaceId: WS,
      role: "admin",
      guest: false,
      impersonating: false,
      storage: storageConfigState,
      summary: storageSummaryResponse,
    });

    await expect
      .element(screen.getByTestId("storage-connected-banner"))
      .toHaveTextContent("calyphant-backups");

    const acct = screen.getByTestId("storage-account-id");
    const ak = screen.getByTestId("storage-access-key");
    const sk = screen.getByTestId("storage-secret-key");
    await acct.fill("cf-account-123");
    await ak.fill("AKIATEST");
    await sk.fill("secret-value");
    await screen.getByTestId("storage-save-btn").click();

    await expect
      .element(screen.getByTestId("storage-config-error"))
      .toHaveTextContent("bucket does not exist");
    await expect.element(ak).toHaveValue("AKIATEST");
  });

  it("preserves fractional GB caps, separates proxy and SSL warnings, and handles null endpoint", async () => {
    const fractionalStorage = {
      ...storageConfigState,
      storage_limit_bytes: 536_870_912, // 0.5 GB
      current_storage: {
        ...storageConfigState.current_storage!,
        endpoint: null,
        verify_ssl: true,
        capabilities: {
          ...storageConfigState.current_storage!.capabilities!,
          download_must_proxy_through_backend: true,
        },
      },
    };

    const screen = await render(StorageFixture, {
      workspaceId: WS,
      role: "admin",
      guest: false,
      impersonating: false,
      storage: fractionalStorage,
      summary: storageSummaryResponse,
    });

    await expect.element(screen.getByTestId("storage-cap-input")).toHaveValue(0.5);
    expect(screen.container.querySelector('[data-testid="storage-connected-endpoint"]')).toBeNull();
    expect(screen.container.querySelector('[data-testid="storage-ssl-warning"]')).toBeNull();
    await expect.element(screen.getByTestId("storage-proxy-warning")).toBeVisible();
  });
});
