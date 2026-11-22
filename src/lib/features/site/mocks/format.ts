import { getLocale } from "#paraglide/runtime.js";

/** A number as the page's language writes it (14,203 in English, 14.203 in German). */
export const count = (value: number): string => new Intl.NumberFormat(getLocale()).format(value);

/** A size in gigabytes, with one decimal in the page's language. */
export const gigabytes = (value: number): string =>
  new Intl.NumberFormat(getLocale(), {
    style: "unit",
    unit: "gigabyte",
    maximumFractionDigits: 1,
  }).format(value);
