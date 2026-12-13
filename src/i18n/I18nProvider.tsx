import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { m } from '../paraglide/messages';
import { isLocale, setLocale as setParaglideLocale } from '../paraglide/runtime';
import type { AppLocale } from './constants';
import { readStoredLocale, writeStoredLocale } from './localeStorage';

export interface I18nContextValue {
  readonly locale: AppLocale;
  readonly setLocale: (next: AppLocale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  readonly children: ReactNode;
}

export function I18nProvider({ children }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<AppLocale>(() => {
    const initial = readStoredLocale();
    setParaglideLocale(initial, { reload: false });
    return initial;
  });

  const setLocale = useCallback((next: AppLocale) => {
    if (!isLocale(next)) return;
    setParaglideLocale(next, { reload: false });
    writeStoredLocale(next);
    setLocaleState(next);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = locale;
    document.title = m.app_document_title();
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', m.app_meta_description());
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx === null) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
