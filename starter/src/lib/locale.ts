// Pure helpers around the locale list, kept apart from the compiled Paraglide runtime so they can
// be unit tested without it.

/** The language's own name ("Deutsch"), which is what a person looking for it recognises. */
export function nativeLanguageName(locale: string): string {
  const name = new Intl.DisplayNames([locale], { type: "language" }).of(locale) ?? locale;
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

export interface LocaleOption {
  locale: string;
  name: string;
  current: boolean;
}

export function localeOptions(locales: readonly string[], current: string): LocaleOption[] {
  return locales.map((locale) => ({
    locale,
    name: nativeLanguageName(locale),
    current: locale === current,
  }));
}
