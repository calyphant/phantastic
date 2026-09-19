import { beforeNavigate } from "$app/navigation";

/**
 * Warn before in-app navigation, reload, or tab close while a settings form
 * has unsaved changes. Call at component top level (during init) and return
 * the cleanup from an $effect:
 *
 *   const stopGuard = setupUnsavedChangesGuard(() => isDirty);
 *   $effect(() => stopGuard);
 *
 * Tab-close uses the native `beforeunload` dialog (browsers ignore custom
 * text); in-app navigation uses `beforeNavigate` cancellation with a confirm.
 * `beforeNavigate` unregisters itself on component destroy; the returned
 * cleanup removes the window listener.
 */
export function setupUnsavedChangesGuard(isDirty: () => boolean): () => void {
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!isDirty()) return;
    e.preventDefault();
  };
  window.addEventListener("beforeunload", onBeforeUnload);

  // beforeNavigate unregisters itself on component destroy; only the
  // window listener needs manual cleanup.
  beforeNavigate(({ cancel }) => {
    if (!isDirty()) return;
    if (!window.confirm("You have unsaved changes. Leave without saving?")) {
      cancel();
    }
  });

  return () => {
    window.removeEventListener("beforeunload", onBeforeUnload);
  };
}
