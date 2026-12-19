export type Locale = 'ar' | 'en';

export function t<T extends string>(locale: Locale, ar: T, en: string): string {
  return locale === 'en' ? en : ar;
}
