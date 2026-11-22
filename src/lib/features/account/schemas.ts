import { zChangePasswordRequest, zEmailChangeRequest } from "#lib/api/index.ts";
import {
  currentPasswordMessage,
  emailMessage,
  newPasswordMessage,
} from "#lib/features/auth/schemas.ts";
import { formSchema } from "#lib/features/forms/schema.ts";
import { m } from "#paraglide/messages.js";
import { z } from "zod";

// The security forms, on the generated request schemas (C2). The current password keeps only the
// API's limits (it may predate the policy); a new one meets the policy the auth pages use.

type Ctx = z.core.$RefinementCtx;
const issue = (ctx: Ctx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

/** `confirm` is the browser's own check; `ChangePasswordRequest` has no such field. */
export const passwordSchema = formSchema(
  zChangePasswordRequest.extend({ confirm: z.string() }).superRefine((value, ctx) => {
    const current = currentPasswordMessage(value.old_password);
    if (current) issue(ctx, "old_password", current);
    const next = newPasswordMessage(value.new_password);
    if (next) issue(ctx, "new_password", next);
    else if (value.new_password === value.old_password) {
      issue(ctx, "new_password", m.account_err_same_password());
    }
    if (value.confirm !== value.new_password) issue(ctx, "confirm", m.auth_err_confirm());
  })
);

export const emailChangeSchema = formSchema(
  zEmailChangeRequest.superRefine((value, ctx) => {
    const current = currentPasswordMessage(value.current_password);
    if (current) issue(ctx, "current_password", current);
    const email = emailMessage(value.new_email);
    if (email) issue(ctx, "new_email", email);
  })
);

/** The form that signs out everywhere carries nothing but the intent. */
export const logoutAllSchema = formSchema(z.object({}));
