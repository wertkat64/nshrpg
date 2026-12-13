export const BASE_LOCALE = 'es' as const;
export const SUPPORTED_LOCALES = ['es', 'en'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];
export const LOCALE_STORAGE_KEY = 'nshrpg.locale.v1';
