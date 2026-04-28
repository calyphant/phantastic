import type { ApiResult } from "../types";

export async function downloadBlob(result: ApiResult<Blob>, fallbackName: string) {
  if (!result.ok) return result;

  const disposition = result.meta.headers.get("Content-Disposition") ?? "";
  const matched = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = matched?.[1] ?? fallbackName;

  const href = URL.createObjectURL(result.data);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);

  return result;
}
