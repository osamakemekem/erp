export type Locale = 'ar' | 'en';
export type Theme = 'light' | 'dark';
export type Preferences = { locale: Locale; theme: Theme };
export type Text = readonly [ar: string, en: string];

export const direction = (locale: Locale) => locale === 'ar' ? 'rtl' : 'ltr';
export const translate = (locale: Locale, pair: Text) => pair[locale === 'ar' ? 0 : 1];

export function readPreferences(locale?: string, theme?: string): Preferences {
  return { locale: locale === 'en' ? 'en' : 'ar', theme: theme === 'dark' ? 'dark' : 'light' };
}
