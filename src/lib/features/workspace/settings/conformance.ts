/** Which connections would not meet a policy, out of how many the page could check. */
export interface Conformance<T> {
  failing: T[];
  checked: number;
  total: number;
  /** False when the API holds more connections than were read: absence of a failure proves nothing. */
  complete: boolean;
}

/**
 * Judge one page of connections against a policy (D12). The page carries the API's `total`; when
 * it holds fewer items than that, the result says so, so the caller never reports "every
 * connection conforms" from a partial read (C3, C43).
 */
export function conformance<T>(
  page: { items: readonly T[]; total: number },
  fails: (item: T) => boolean
): Conformance<T> {
  const checked = page.items.length;
  const total = Math.max(page.total, checked);
  return { failing: page.items.filter(fails), checked, total, complete: checked >= total };
}
