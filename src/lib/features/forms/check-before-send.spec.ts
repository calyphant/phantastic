import { describe, expect, it, vi } from "vitest";
import { checkBeforeSend } from "./check-before-send.ts";

// The browser check that superforms skips on a `novalidate` server-action form.

const form = (valid: boolean) => ({
  validateForm: vi.fn(async () => ({ valid })),
});

describe("checkBeforeSend", () => {
  it("cancels the send when the form fails its check, showing errors and focusing", async () => {
    const check = checkBeforeSend();
    const f = check.attach(form(false));
    const cancel = vi.fn();
    await check.onSubmit({ cancel });
    expect(f.validateForm).toHaveBeenCalledWith({ update: true, focusOnError: true });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("lets a valid form go", async () => {
    const check = checkBeforeSend();
    check.attach(form(true));
    const cancel = vi.fn();
    await check.onSubmit({ cancel });
    expect(cancel).not.toHaveBeenCalled();
  });

  it("leaves the send to the server when no form is attached", async () => {
    const cancel = vi.fn();
    await checkBeforeSend().onSubmit({ cancel });
    expect(cancel).not.toHaveBeenCalled();
  });

  it("returns the attached form unchanged", () => {
    const f = form(true);
    expect(checkBeforeSend().attach(f)).toBe(f);
  });
});
