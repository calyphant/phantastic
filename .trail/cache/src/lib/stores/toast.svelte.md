# src/lib/stores/toast.svelte.ts

- ToastType · type · L3-L3 — type ToastType = 'success' | 'error' | 'warning' | 'info';
- Toast · interface · L5-L11 — interface Toast
- createToastStore · function · L13-L38 — function createToastStore()
- add · function · L16-L24 — function add(t: Omit<Toast, 'id'>): string
- remove · function · L26-L28 — function remove(id: string)
- toasts · method · L31-L31 — get toasts()
- success · method · L32-L32 — success(title: string, message?: string)
- error · method · L33-L33 — error(title: string, message?: string)
- warning · method · L34-L34 — warning(title: string, message?: string)
- info · method · L35-L35 — info(title: string, message?: string)
