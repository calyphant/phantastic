import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { ApiError, type SqlPreviewResponse } from "#lib/api/index.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./panel.fixture.svelte";

const preview = (extra: Partial<SqlPreviewResponse> = {}): SqlPreviewResponse => ({
  dry_run: true,
  sql: ["ALTER TABLE public.users ADD COLUMN age integer"],
  risk_level: "normal",
  risk_reasons: ["adds a nullable column"],
  status: null,
  ...extra,
});

/** A send that previews with `onPreview` and answers submits from the queue, recording bodies. */
function sender(submits: (SqlPreviewResponse | Error)[], onPreview = () => preview()) {
  const bodies: Record<string, unknown>[] = [];
  const send = vi.fn(async (body: Record<string, unknown>) => {
    bodies.push(body);
    if (body.dry_run) return onPreview();
    const next = submits.shift();
    if (!next) throw new Error("no submit queued");
    if (next instanceof Error) throw next;
    return next;
  });
  return { send, bodies };
}

const button = (name: string | RegExp) => page.getByRole("button", { name });

describe("SchemaChangePanel", () => {
  it("renders the preview as returned, offers the modes, and applies", async () => {
    const { send, bodies } = sender([preview({ dry_run: false, status: "applied" })], () =>
      preview({
        affected_objects: [
          {
            type: "column",
            schema_name: "public",
            table_name: "users",
            name: "age",
            operation: "add",
          },
        ],
        warnings: [
          { code: "EXTENSIONS_REQUIRED", extensions: ["vector"] },
          { code: "PARENT_NOT_APPLIED", message: "The parent migration is not applied." },
        ],
        next_actions: [{ code: "preview_sql", label: "Review the SQL before applying" }],
      })
    );
    const screen = await render(Fixture, { send });
    await userEvent.click(button("Preview change"));
    await expect
      .element(page.getByText("ALTER TABLE public.users ADD COLUMN age integer"))
      .toBeVisible();
    await expect.element(page.getByText("adds a nullable column")).toBeVisible();
    await expect.element(page.getByText("public.users.age")).toBeVisible();
    await expect.element(page.getByText("vector", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Enable extensions" }))
      .toHaveAttribute("href", "/extensions");
    await expect.element(page.getByText("The parent migration is not applied.")).toBeVisible();
    await expect.element(page.getByText("Review the SQL before applying")).toBeVisible();

    // next_actions never names a mode, so "Apply now" stays the default; the person can pick another.
    await expect.element(page.getByRole("radio", { name: "Apply now" })).toBeChecked();
    expect(page.getByRole("radio").elements()).toHaveLength(3);
    await expectNoAxeViolations(screen.container);
    await userEvent.click(page.getByRole("radio", { name: "Apply in the background" }));
    await userEvent.click(page.getByRole("radio", { name: "Apply now" }));
    await userEvent.click(button("Apply now"));
    await expect.element(page.getByText("Change applied")).toBeVisible();
    expect(bodies.at(-1)).toMatchObject({ dry_run: false, apply_mode: "now" });
  });

  it("offers only saving for later when the connection cannot apply, and says why", async () => {
    const { send } = sender([]);
    const screen = await render(Fixture, {
      send,
      applyAccess: {
        allowed: false,
        blocker: { code: "read_only_connection", label: "Read-only" },
        presentation: "disabled",
      },
    });
    await userEvent.click(button("Preview change"));
    await expect
      .element(page.getByTestId("apply-blocked"))
      .toHaveTextContent("Read-only, so this can be saved to apply later but not run now.");
    await expect.element(page.getByRole("radio", { name: "Save for later" })).toBeChecked();
    expect(page.getByRole("radio").elements()).toHaveLength(1);
    expect(page.getByRole("radio", { name: "Apply now" }).elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("discards the preview when the draft is edited", async () => {
    const { send } = sender([]);
    await render(Fixture, { send });
    await userEvent.click(button("Preview change"));
    await expect.element(page.getByRole("radio", { name: "Apply now" })).toBeVisible();
    await userEvent.fill(page.getByRole("textbox", { name: "Column name" }), "years");
    await expect.element(page.getByRole("radio", { name: "Apply now" })).not.toBeInTheDocument();
    await expect.element(button("Preview change")).toBeVisible();
  });

  it("offers review instead of applying when the policy requires it", async () => {
    const { send } = sender([], () => preview({ risk_level: "security_sensitive" }));
    await render(Fixture, { send });
    await userEvent.click(button("Preview change"));
    await expect
      .element(page.getByText("Your workspace requires review for changes at this risk level."))
      .toBeVisible();
    await expect.element(page.getByRole("radio", { name: "Send for review" })).toBeChecked();
    expect(page.getByRole("radio", { name: "Apply now" }).elements()).toHaveLength(0);
  });

  it("confirms a destructive change by typed name, sending the token once", async () => {
    const challenge = {
      code: "CONFIRMATION_CHALLENGE" as const,
      confirm_token: "cf_1",
      expires_in_seconds: 600,
    };
    const { send, bodies } = sender(
      [
        preview({
          dry_run: false,
          requires_confirmation: true,
          risk_level: "destructive",
          warnings: [challenge],
        }),
        preview({ dry_run: false, status: "applied" }),
      ],
      () => preview({ risk_level: "destructive" })
    );
    await render(Fixture, { send, policy: { review_required_risk_levels: [] } });
    await userEvent.click(button("Preview change"));
    await userEvent.click(button("Apply now"));
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    expect(document.body.textContent).not.toContain("cf_1");
    const confirm = dialog.getByRole("button", { name: "Confirm change" });
    await expect.element(confirm).toBeDisabled();
    await userEvent.fill(
      dialog.getByRole("textbox", { name: "Type public.users to confirm" }),
      "public.users"
    );
    await userEvent.click(confirm);
    await expect.element(page.getByText("Change applied")).toBeVisible();
    expect(bodies.at(-1)).toMatchObject({ confirmed: true, confirm_token: "cf_1" });
  });

  it("shows a read-only refusal with its details and turns previewing off", async () => {
    const refusal = new ApiError({
      status: 403,
      code: "READ_ONLY_CONNECTION",
      detail: {
        code: "READ_ONLY_CONNECTION",
        message: "ALTER TABLE requires write access.",
        hint: "Connect with a role that can ALTER.",
        current_role: "readonly_user",
        missing_privileges: ["ALTER", "CREATE"],
      },
    });
    const { send } = sender([refusal]);
    const screen = await render(Fixture, { send });
    await userEvent.click(button("Preview change"));
    await userEvent.click(button("Apply now"));
    await expect.element(page.getByText("This connection is read-only")).toBeVisible();
    await expect.element(page.getByText("Connect with a role that can ALTER.")).toBeVisible();
    await expect.element(page.getByText("readonly_user")).toBeVisible();
    await expect.element(page.getByText("ALTER, CREATE")).toBeVisible();
    await expect.element(button(/Preview/)).toBeDisabled();
    await expectNoAxeViolations(screen.container);
  });

  it("links a registered migration and says what happens to it", async () => {
    const { send } = sender([
      preview({
        dry_run: false,
        status: "pending",
        migration_id: "mig_3",
        migration_label: "add age",
      }),
    ]);
    await render(Fixture, { send });
    await userEvent.click(button("Preview change"));
    await userEvent.click(page.getByRole("radio", { name: "Save for later" }));
    await userEvent.click(button("Save for later"));
    await expect.element(page.getByText("Saved as migration add age")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Open the migration" }))
      .toHaveAttribute("href", "/migrations/mig_3");
  });

  it("explains an enum value drop", async () => {
    const { send } = sender([
      preview({ dry_run: false, status: "blocked", code: "ENUM_VALUE_DROP_UNSUPPORTED" }),
    ]);
    await render(Fixture, { send });
    await userEvent.click(button("Preview change"));
    await userEvent.click(button("Apply now"));
    await expect.element(page.getByText("Enum values can't be dropped")).toBeVisible();
  });

  it("disables itself before any request when access refuses", async () => {
    const { send } = sender([]);
    await render(Fixture, {
      send,
      access: {
        allowed: false,
        blocker: { code: "role_required", label: "Editors and above can change the schema" },
        presentation: "disabled",
      },
    });
    await expect.element(page.getByText("Editors and above can change the schema")).toBeVisible();
    await expect.element(button("Preview change")).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });

  it("offers only Save for later when the policy could not be read", async () => {
    const { send } = sender([]);
    await render(Fixture, { send, policy: null });
    await userEvent.click(button("Preview change"));
    await expect.element(page.getByText(/couldn't be read/)).toBeVisible();
    expect(page.getByRole("radio").elements()).toHaveLength(1);
  });
});
