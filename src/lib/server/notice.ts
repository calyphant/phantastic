import type { Cookies } from "@sveltejs/kit";
import { dev } from "$app/env";
import { NOTICES, type NoticeCode } from "#lib/notices.ts";

// Not under the session's `caly_` prefix on purpose: sign-out clears that prefix, and a notice
// such as "Your session ended" has to survive it.
const NOTICE_COOKIE = "notice";
/** Long enough to cross one redirect or reload, short enough to never show up later. */
const NOTICE_SECONDS = 60;

const isNotice = (value: string | undefined): value is NoticeCode =>
  value !== undefined && Object.hasOwn(NOTICES, value);

/** Show `code` once on the next page this browser loads (F13, task 63). Only the code travels. */
export function setNotice(cookies: Cookies, code: NoticeCode): void {
  cookies.set(NOTICE_COOKIE, code, {
    path: "/",
    httpOnly: true,
    secure: !dev,
    sameSite: "lax",
    maxAge: NOTICE_SECONDS,
  });
}

/** The pending notice, removed as it is read so it shows once. A value that is no code is dropped. */
export function takeNotice(cookies: Cookies): NoticeCode | null {
  const value = cookies.get(NOTICE_COOKIE);
  if (value === undefined) return null;
  cookies.delete(NOTICE_COOKIE, { path: "/" });
  return isNotice(value) ? value : null;
}
