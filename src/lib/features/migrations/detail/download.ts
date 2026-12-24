/**
 * Save text as a file through a Blob URL, revoked once the click has started the download
 * (Phase 6 task 39). The file name is the server's, so the browser never invents one.
 */
export function downloadText(filename: string, content: string, type = "text/x-python"): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // The click starts the download synchronously; revoking on the next task frees the blob.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
