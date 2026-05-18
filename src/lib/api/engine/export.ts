import type {
  ApiResult,
  BlobDownloadAnalysis,
  BlobDownloadOptions,
  ExportStatsHeaders,
} from "../types";

export type { BlobDownloadAnalysis, BlobDownloadOptions, ExportStatsHeaders } from "../types";

const DEFAULT_DOWNLOAD_FILENAME = "download";

function normalizeFilename(value: string | undefined, fallbackName: string): string {
  const candidate = (value ?? fallbackName).trim() || DEFAULT_DOWNLOAD_FILENAME;
  return Array.from(candidate)
    .map((char) => {
      const code = char.charCodeAt(0);
      return code <= 31 || code === 127 || char === "/" || char === "\\" ? "_" : char;
    })
    .join("");
}

function extractFilenameFromContentDisposition(
  contentDisposition: string | null | undefined
): string | undefined {
  if (!contentDisposition) return undefined;

  const filenameStar = /filename\*\s*=\s*([^;]+)/i.exec(contentDisposition)?.[1]?.trim();
  if (filenameStar) {
    const withoutQuotes = filenameStar.replace(/^"|"$/g, "");
    const encoded = withoutQuotes.split("''").pop() ?? withoutQuotes;
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }

  const filename = /filename\s*=\s*("?)([^";]+)\1/i.exec(contentDisposition)?.[2];
  if (filename) return filename.trim();
  return undefined;
}

function parseExportStats(headers: Headers): ExportStatsHeaders | undefined {
  const parseNumber = (value: string | null): number | undefined => {
    if (!value) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const stats: ExportStatsHeaders = {
    database: headers.get("X-Export-Database") ?? undefined,
    tables: parseNumber(headers.get("X-Export-Stats-Tables")),
    views: parseNumber(headers.get("X-Export-Stats-Views")),
    matViews: parseNumber(headers.get("X-Export-Stats-MatViews")),
    enums: parseNumber(headers.get("X-Export-Stats-Enums")),
  };

  const hasValue = Object.values(stats).some((value) => value !== undefined);
  return hasValue ? stats : undefined;
}

function contentTypeMatches(contentType: string | null | undefined, expected: string[]): boolean {
  const normalized = (contentType ?? "").toLowerCase();
  return expected.some((candidate) => normalized.includes(candidate.toLowerCase()));
}

export function analyzeBlobDownload(
  result: ApiResult<Blob>,
  fallbackName: string,
  options: BlobDownloadOptions = {}
): BlobDownloadAnalysis {
  const expected = options.expectedContentTypes;
  const contentType = result.meta.contentType;
  const warnings: string[] = [];
  const filename = extractFilenameFromContentDisposition(
    result.meta.headers.get("Content-Disposition")
  );

  if (result.ok && !filename) {
    warnings.push("Missing Content-Disposition filename; fallback filename used.");
  }

  if (result.ok && expected && expected.length > 0 && !contentTypeMatches(contentType, expected)) {
    warnings.push(
      `Unexpected content type '${contentType ?? "unknown"}'; expected one of: ${expected.join(", ")}.`
    );
  }

  return {
    ok: result.ok,
    filename: normalizeFilename(filename, fallbackName),
    usedFallbackFilename: !filename,
    contentType,
    expectedContentTypes: expected,
    warnings,
    stats: parseExportStats(result.meta.headers),
    requestId: result.meta.requestId,
  };
}

export async function downloadBlob(
  result: ApiResult<Blob>,
  fallbackName: string,
  options: BlobDownloadOptions = {}
): Promise<ApiResult<Blob>> {
  const analysis = analyzeBlobDownload(result, fallbackName, options);
  if (!result.ok) {
    options.onAnalysis?.(analysis);
    return result;
  }

  if (typeof document === "undefined") {
    analysis.warnings.push(
      "Document is unavailable; download cannot be initiated in this runtime."
    );
    options.onAnalysis?.(analysis);
    return result;
  }

  const href = URL.createObjectURL(result.data);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = analysis.filename;

  if (options.appendAnchorToDom ?? true) {
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } else {
    anchor.click();
  }

  options.onAnalysis?.(analysis);
  setTimeout(() => URL.revokeObjectURL(href), 0);
  return result;
}
