import {
  zLoginRequest,
  zPasswordResetConfirm,
  zPasswordResetRequest,
  zRegisterRequest,
  zResendVerificationRequest,
} from "#lib/api/index.ts";
import { problemsOf, PASSWORD_MAX, PASSWORD_MIN } from "#lib/domain/password/policy.ts";
import { emailProblem, nameProblem } from "#lib/domain/validation/identity.ts";
import { formSchema } from "#lib/features/forms/schema.ts";
import { m } from "#paraglide/messages.js";
import { z } from "zod";

// The auth forms validate against the generated request schemas (limits come from the API, C2)
// with the console's stricter rules layered on top: a strict email and name, and a password
// policy when a person chooses a new password. Signing in keeps only the API's own limits, so a
// legacy password still works and a wrong one gets the single credential message (C11).

type Ctx = z.core.$RefinementCtx;
const issue = (ctx: Ctx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

/** The message for an email problem, worded for the field. */
export function emailMessage(value: string): string | null {
  switch (emailProblem(value.trim())) {
    case "empty":
      return m.auth_err_email_empty();
    case "too_long":
      return m.auth_err_email_long();
    case "format":
      return m.auth_err_email_format();
    default:
      return null;
  }
}

export function nameMessage(value: string): string | null {
  switch (nameProblem(value)) {
    case "empty":
      return m.auth_err_name_empty();
    case "too_long":
      return m.auth_err_name_long();
    case "characters":
      return m.auth_err_name_chars();
    default:
      return null;
  }
}

/** The one line for a new password that fails the policy. The checklist beside the field says which. */
export function newPasswordMessage(value: string, email?: string): string | null {
  if (value.length === 0) return m.auth_err_password_empty();
  if (value.length < PASSWORD_MIN) return m.auth_err_password_short();
  if (value.length > PASSWORD_MAX) return m.auth_err_password_long();
  return problemsOf(value, email).length > 0 ? m.auth_err_password_policy() : null;
}

/** A password being typed to sign in: only the API's limits, and no hint about composition. */
export function currentPasswordMessage(value: string): string | null {
  if (value.length === 0) return m.auth_err_password_empty();
  if (value.length < PASSWORD_MIN) return m.auth_err_password_short();
  if (value.length > PASSWORD_MAX) return m.auth_err_password_long();
  return null;
}

const checkEmail = (value: { email: string }, ctx: Ctx) => {
  const message = emailMessage(value.email);
  if (message) issue(ctx, "email", message);
};

export const loginSchema = formSchema(
  zLoginRequest.superRefine((value, ctx) => {
    checkEmail(value, ctx);
    const message = currentPasswordMessage(value.password);
    if (message) issue(ctx, "password", message);
  })
);

export const registerSchema = formSchema(
  zRegisterRequest.superRefine((value, ctx) => {
    checkEmail(value, ctx);
    const name = nameMessage(value.full_name);
    if (name) issue(ctx, "full_name", name);
    const password = newPasswordMessage(value.password, value.email);
    if (password) issue(ctx, "password", password);
  })
);

export const emailOnlySchema = formSchema(
  zResendVerificationRequest.superRefine((value, ctx) => checkEmail(value, ctx))
);

export const forgotSchema = formSchema(
  zPasswordResetRequest.superRefine((value, ctx) => checkEmail(value, ctx))
);

/** The token is not a field the person sees, so it is not part of this schema. */
export const resetSchema = formSchema(
  zPasswordResetConfirm
    .omit({ token: true })
    .extend({ confirm: z.string() })
    .superRefine((value, ctx) => {
      const password = newPasswordMessage(value.new_password);
      if (password) issue(ctx, "new_password", password);
      if (value.confirm !== value.new_password) issue(ctx, "confirm", m.auth_err_confirm());
    })
);
