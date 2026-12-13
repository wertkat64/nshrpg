import { isLocale } from '../paraglide/runtime';
import { BASE_LOCALE, LOCALE_STORAGE_KEY, type AppLocale } from './constants';

export interface LocaleStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(storage?: LocaleStorageLike | null): LocaleStorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/** Reads and validates the persisted UI locale, falling back safely to BASE_LOCALE ('es'). */
export function readStoredLocale(storage?: LocaleStorageLike | null): AppLocale {
  const target = resolveStorage(storage);
  if (target === null) return BASE_LOCALE;

  try {
    const raw = target.getItem(LOCALE_STORAGE_KEY);
    if (raw !== null && isLocale(raw)) {
      return raw;
    }
  } catch {
    return BASE_LOCALE;
  }

  return BASE_LOCALE;
}

/** Persists a validated UI locale to localStorage without throwing on storage errors. */
export function writeStoredLocale(
  locale: AppLocale,
  storage?: LocaleStorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (target === null || !isLocale(locale)) return false;

  try {
    target.setItem(LOCALE_STORAGE_KEY, locale);
    return true;
  } catch {
    return false;
  }
}
