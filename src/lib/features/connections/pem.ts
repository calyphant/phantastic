/** `ca_bundle_pem` and `UploadConnectionCaBundleRequest.pem`: 27 to 32768 characters (UTF-8). */
export const PEM_MIN = 27;
export const PEM_MAX_BYTES = 32 * 1024;

export type PemProblem = "too_small" | "too_large";

/** The size check made before a PEM is sent (D4), on the bytes the server counts. */
export function pemProblem(pem: string): PemProblem | null {
  if (pem.trim().length < PEM_MIN) return "too_small";
  if (new TextEncoder().encode(pem).length > PEM_MAX_BYTES) return "too_large";
  return null;
}
