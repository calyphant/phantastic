# src/lib/utils.ts

- cn · function · L4-L6 — function cn(...inputs: ClassValue[])
- WithoutChild · type · L9-L9 — type WithoutChild<T> = T extends { child?: any } ? Omit<T, "child"> : T;
- WithoutChildren · type · L11-L11 — type WithoutChildren<T> = T extends { children?: any } ? Omit<T, "children"> : T;
- WithoutChildrenOrChild · type · L12-L12 — type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;
- WithElementRef · type · L13-L13 — type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null };
