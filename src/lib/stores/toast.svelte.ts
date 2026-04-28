// src/lib/stores/toast.svelte.ts

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number; // ms, 0 = sticky
}

function createToastStore() {
  let toasts = $state<Toast[]>([]);

  function add(t: Omit<Toast, 'id'>): string {
    const id = crypto.randomUUID();
    const toast: Toast = { duration: 4500, ...t, id };
    toasts = [...toasts, toast];
    if (toast.duration && toast.duration > 0) {
      setTimeout(() => remove(id), toast.duration);
    }
    return id;
  }

  function remove(id: string) {
    toasts = toasts.filter((t) => t.id !== id);
  }

  return {
    get toasts() { return toasts; },
    success(title: string, message?: string) { return add({ type: 'success', title, message }); },
    error(title: string, message?: string) { return add({ type: 'error', title, message, duration: 6000 }); },
    warning(title: string, message?: string) { return add({ type: 'warning', title, message }); },
    info(title: string, message?: string) { return add({ type: 'info', title, message }); },
    remove,
  };
}

export const toast = createToastStore();