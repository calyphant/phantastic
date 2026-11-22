/**
 * Query options that seed the cache from `load` data, so the page renders what the server read
 * and the query does not fetch it again on arrival (C3: the data is held once).
 *
 * `loadedAt` is when the server read it (`Date.now()` in the `load`). A server clock ahead of the
 * browser's would date the data in the future and keep it fresh too long, so it is capped at now.
 */
export function seedFromLoad<T>(
  data: T,
  loadedAt: number
): { initialData: T; initialDataUpdatedAt: number } {
  return { initialData: data, initialDataUpdatedAt: Math.min(loadedAt, Date.now()) };
}
