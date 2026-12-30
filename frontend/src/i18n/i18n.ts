import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import kn from './locales/kn.json';
import hi from './locales/hi.json';

export type SupportedLanguage = 'en' | 'kn' | 'hi';

export const LANGUAGE_STORAGE_KEY = 'cp360_language';

export const SUPPORTED_LANGUAGES: {
  code: SupportedLanguage;
  nativeLabel: string;
  englishLabel: string;
  intlLocale: string;
}[] = [
  { code: 'en', nativeLabel: 'English', englishLabel: 'English', intlLocale: 'en-IN' },
  { code: 'kn', nativeLabel: 'ಕನ್ನಡ', englishLabel: 'Kannada', intlLocale: 'kn-IN' },
  { code: 'hi', nativeLabel: 'हिन्दी', englishLabel: 'Hindi', intlLocale: 'hi-IN' },
];

export function isSupportedLanguage(val: string | null | undefined): val is SupportedLanguage {
  return val === 'en' || val === 'kn' || val === 'hi';
}

export function getSavedLanguage(): SupportedLanguage {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(saved)) return saved;
  } catch {
    // Ignore storage errors (private browsing, etc.)
  }
  return 'en';
}

export function getIntlLocale(lang?: string): string {
  const found = SUPPORTED_LANGUAGES.find((l) => l.code === (lang || i18n.language));
  return found?.intlLocale || 'en-IN';
}

function applyDocumentLanguage(lang: string) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = isSupportedLanguage(lang) ? lang : 'en';
  }
}

const initialLanguage = getSavedLanguage();

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    kn: { translation: kn },
    hi: { translation: hi },
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
});

applyDocumentLanguage(initialLanguage);

i18n.on('languageChanged', (lng) => {
  const normalized: SupportedLanguage = isSupportedLanguage(lng) ? lng : 'en';
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors
  }
  applyDocumentLanguage(normalized);
});

export function setAppLanguage(lang: SupportedLanguage): Promise<unknown> {
  return i18n.changeLanguage(lang);
}

export default i18n;
