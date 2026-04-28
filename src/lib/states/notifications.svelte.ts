export type ToastLevel = "success" | "info" | "warning" | "error";
export type ToastMessage = {
  id: string;
  title: string;
  body?: string;
  level: ToastLevel;
};

export const notificationsState = $state({
  toasts: [] as ToastMessage[],
});

export function pushToast(toast: Omit<ToastMessage, "id">) {
  const id = crypto.randomUUID();
  notificationsState.toasts = [
    { id, ...toast },
    ...notificationsState.toasts,
  ].slice(0, 5);
  setTimeout(() => {
    notificationsState.toasts = notificationsState.toasts.filter(
      (t) => t.id !== id,
    );
  }, 3500);
}
