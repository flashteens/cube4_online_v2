import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import en from './locales/en.json';
import zhTW from './locales/zh-TW.json';

export type LocaleCode = 'zh-TW' | 'en';

export const LOCALES: Record<LocaleCode, { label: string; messages: Record<string, string> }> = {
  'zh-TW': { label: '繁體中文', messages: zhTW },
  en: { label: 'English', messages: en },
};

const STORAGE_KEY = 'cube4.locale';

function detectInitialLocale(): LocaleCode {
  if (typeof window !== 'undefined') {
    const query = new URLSearchParams(window.location.search).get('lang');
    if (query === 'zh-TW' || query === 'en') return query;
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'zh-TW' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')) {
    return 'zh-TW';
  }
  return 'en';
}

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  toggleLocale: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<LocaleCode>(detectInitialLocale);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant' : 'en';
    document.title = LOCALES[locale].messages['meta.title'] ?? 'Cube4 Online';
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore
    }
  }, [locale]);

  const setLocale = useCallback((next: LocaleCode) => setLocaleState(next), []);
  const toggleLocale = useCallback(
    () => setLocaleState((prev) => (prev === 'zh-TW' ? 'en' : 'zh-TW')),
    [],
  );

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      const dict = LOCALES[locale].messages;
      let template = dict[key] ?? LOCALES.en.messages[key] ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          template = template.replaceAll(`{${k}}`, String(v));
        }
      }
      return template;
    },
    [locale],
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, toggleLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
