import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  SUPPORTED_LANGUAGES,
  setAppLanguage,
  type SupportedLanguage,
} from '../i18n/i18n';

interface LanguageSwitcherProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'light',
  compact = false,
}) => {
  const { i18n, t } = useTranslation();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const currentCode = (i18n.resolvedLanguage || i18n.language || 'en').slice(0, 2) as SupportedLanguage;
  const currentLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === currentCode) || SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('mousedown', onOutside);
      document.addEventListener('keydown', onEsc);
    }
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const handleSelect = (code: SupportedLanguage) => {
    setOpen(false);
    if (code !== currentCode) {
      void setAppLanguage(code);
    }
  };

  const buttonCls =
    variant === 'dark'
      ? 'border-blue-400/30 bg-navy-800 hover:bg-navy-700 text-slate-100'
      : 'border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-slate-700 hover:text-blue-800';

  const menuCls =
    variant === 'dark'
      ? 'bg-navy-900 border-navy-700 text-slate-100 shadow-2xl'
      : 'bg-white border-slate-200 text-slate-800 shadow-2xl';

  return (
    <div className="relative flex-shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('common.selectLanguage', { defaultValue: 'Select Language' })}
        title={t('common.selectLanguage', { defaultValue: 'Select Language' })}
        className={`h-9 rounded-xl border px-2 sm:px-2.5 flex items-center gap-1.5 text-xs font-bold transition whitespace-nowrap ${buttonCls}`}
      >
        <Globe className="w-4 h-4 flex-shrink-0 text-blue-600" />
        <span className={compact ? 'hidden sm:inline' : 'inline'}>{currentLang.nativeLabel}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t('common.selectLanguage', { defaultValue: 'Select Language' })}
          className={`absolute right-0 mt-2 w-44 rounded-xl border py-1 z-[1600] overflow-hidden ${menuCls}`}
        >
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = lang.code === currentLang.code;
            const itemCls =
              variant === 'dark'
                ? active
                  ? 'bg-blue-600/25 text-sky-200'
                  : 'hover:bg-navy-800 text-slate-100'
                : active
                ? 'bg-blue-50 text-[#1E40AF]'
                : 'hover:bg-slate-50 text-slate-700';

            return (
              <button
                key={lang.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => handleSelect(lang.code)}
                className={`w-full px-3 py-2 text-left text-xs font-semibold flex items-center justify-between gap-2 transition ${itemCls}`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span aria-hidden="true">🌐</span>
                  <span className="truncate font-bold">{lang.nativeLabel}</span>
                </span>
                {active && <Check className="w-3.5 h-3.5 flex-shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
