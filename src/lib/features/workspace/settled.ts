import { isApiError } from "#lib/api/index.ts";

/**
 * One server read's outcome, as a page `load` hands it to the browser: the data, or the status
 * that refused it. An `ApiError` does not cross the wire whole, and a page needs only to know
 * whether to seed its query (it fetches again itself and shows the error from there).
 */
export type Settled<T> = { ok: true; data: T } | { ok: false; status: number };

/** Run one read; a failure is captured, never thrown, so one card never blanks the page. */
export async function settle<T>(read: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, data: await read() };
  } catch (error) {
    return { ok: false, status: isApiError(error) ? error.status : 0 };
  }
}

/** A read the viewer's role does not allow is not made: it settles as "not asked". */
export const notAsked = <T>(): Settled<T> => ({ ok: false, status: 0 });

/** The seed for a query, when the server read succeeded. */
export const seedOf = <T>(settled: Settled<T> | undefined, loadedAt: number) =>
  settled?.ok ? { data: settled.data, loadedAt } : undefined;
