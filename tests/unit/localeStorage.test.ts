import { describe, expect, it } from 'vitest';
import {
  BASE_LOCALE,
  LOCALE_STORAGE_KEY,
  readStoredLocale,
  writeStoredLocale,
  type LocaleStorageLike,
} from '../../src/i18n';

class MemoryLocaleStorage implements LocaleStorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

describe('localeStorage validated boundary', () => {
  it('defaults to BASE_LOCALE ("es") when empty, missing, or invalid', () => {
    const storage = new MemoryLocaleStorage();
    expect(readStoredLocale(storage)).toBe(BASE_LOCALE);

    storage.setItem(LOCALE_STORAGE_KEY, '');
    expect(readStoredLocale(storage)).toBe('es');

    storage.setItem(LOCALE_STORAGE_KEY, 'fr');
    expect(readStoredLocale(storage)).toBe('es');

    storage.setItem(LOCALE_STORAGE_KEY, 'EN');
    expect(readStoredLocale(storage)).toBe('es');
  });

  it('persists and reads valid "en" and "es" locales', () => {
    const storage = new MemoryLocaleStorage();

    expect(writeStoredLocale('en', storage)).toBe(true);
    expect(readStoredLocale(storage)).toBe('en');

    expect(writeStoredLocale('es', storage)).toBe(true);
    expect(readStoredLocale(storage)).toBe('es');
  });

  it('handles null storage and storage exceptions without throwing', () => {
    expect(readStoredLocale(null)).toBe('es');
    expect(writeStoredLocale('en', null)).toBe(false);

    const throwingStorage: LocaleStorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    expect(readStoredLocale(throwingStorage)).toBe('es');
    expect(writeStoredLocale('en', throwingStorage)).toBe(false);
  });
});
