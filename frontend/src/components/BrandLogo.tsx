import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface BrandLogoProps {
  size?: number;
  showText?: boolean;
  subtitle?: string;
  authorityTag?: string;
  variant?: 'dark' | 'light';
}

/**
 * Renders the uploaded Karnataka State Emblem (/logo.png in frontend/public/)
 * with a clean subtle white backing so it stays crisp on both dark and light surfaces.
 * Falls back gracefully to a vector shield mark if /logo.png has not been added yet.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 40,
  showText = true,
  subtitle,
  authorityTag,
  variant = 'dark',
}) => {
  const { t } = useTranslation();
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSubtitle = subtitle ?? t('brand.tagline');
  const resolvedAuthority = authorityTag ?? t('brand.authorityFull');

  return (
    <div className="flex items-center gap-2.5 select-none min-w-0">
      <div
        style={{ width: size, height: size }}
        className="relative flex-shrink-0 rounded-lg bg-white border border-slate-200/90 shadow-sm flex items-center justify-center p-0.5 overflow-hidden"
      >
        {!imgFailed ? (
          <img
            src="/logo.png"
            alt={t('brand.emblemAlt')}
            onError={() => setImgFailed(true)}
            style={{ height: size - 4, width: size - 4 }}
            className="object-contain"
          />
        ) : (
          <svg viewBox="0 0 40 40" className="w-full h-full" fill="none" aria-label="CHECKPOINT 360 Emblem">
            <circle cx="20" cy="20" r="16" stroke="#1e40af" strokeWidth="1.8" strokeDasharray="5 3" opacity="0.55" />
            <path
              d="M20 6L31 10.5V19.5C31 26.2 26.3 31.6 20 34C13.7 31.6 9 26.2 9 19.5V10.5L20 6Z"
              fill="#1e40af"
              stroke="#dbeafe"
              strokeWidth="1.6"
            />
            <circle cx="20" cy="19.5" r="4.5" stroke="#38bdf8" strokeWidth="1.8" />
            <circle cx="20" cy="19.5" r="2" fill="#22c55e" />
            <path d="M20 12V15M20 24V27M12.5 19.5H15.5M24.5 19.5H27.5" stroke="#bfdbfe" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        )}
      </div>
      {showText && (
        <div className="leading-tight min-w-0">
          <div
            className={`font-extrabold tracking-wider text-sm flex items-center gap-1 ${
              variant === 'light' ? 'text-slate-900' : 'text-white'
            }`}
          >
            <span>CHECKPOINT</span>
            <span className={variant === 'light' ? 'text-[#1E40AF]' : 'text-sky-400'}>360</span>
          </div>
          <div
            className={`text-[9.5px] font-semibold tracking-wide truncate ${
              variant === 'light' ? 'text-slate-600' : 'text-blue-200/85'
            }`}
            title={resolvedSubtitle}
          >
            {resolvedSubtitle}
          </div>
          {resolvedAuthority && (
            <div
              className={`text-[8.5px] font-medium truncate ${
                variant === 'light' ? 'text-slate-500' : 'text-blue-300/70'
              }`}
            >
              {resolvedAuthority}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
