import React from 'react';

interface StatCardProps {
  label: string;
  value: number | string;
  sublabel?: string;
  icon: React.FC<{ className?: string }>;
  tone?: 'navy' | 'green' | 'red' | 'amber' | 'blue' | 'teal';
  onClick?: () => void;
}

const TONE_MAP = {
  navy: {
    wrap: 'bg-white border-slate-200 hover:border-navy-600',
    iconBg: 'bg-navy-900 text-sky-300',
    value: 'text-navy-900',
  },
  blue: {
    wrap: 'bg-white border-slate-200 hover:border-blue-400',
    iconBg: 'bg-blue-50 text-blue-700 border border-blue-100',
    value: 'text-blue-700',
  },
  green: {
    wrap: 'bg-white border-slate-200 hover:border-emerald-400',
    iconBg: 'bg-emerald-50 text-emerald-700 border border-emerald-100',
    value: 'text-emerald-700',
  },
  red: {
    wrap: 'bg-white border-red-200 hover:border-red-400 ring-1 ring-red-100/70',
    iconBg: 'bg-red-600 text-white',
    value: 'text-red-600',
  },
  amber: {
    wrap: 'bg-white border-amber-200 hover:border-amber-400',
    iconBg: 'bg-amber-50 text-amber-700 border border-amber-100',
    value: 'text-amber-700',
  },
  teal: {
    wrap: 'bg-white border-slate-200 hover:border-teal-400',
    iconBg: 'bg-teal-50 text-teal-700 border border-teal-100',
    value: 'text-teal-700',
  },
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = 'navy',
  onClick,
}) => {
  const styles = TONE_MAP[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left w-full rounded-xl border p-3.5 shadow-sm transition hover:shadow-md flex items-center gap-3 ${styles.wrap} ${
        onClick ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      <div className={`h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0 ${styles.iconBg}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide truncate">
          {label}
        </div>
        <div className={`text-2xl font-extrabold leading-tight font-mono ${styles.value}`}>
          {value}
        </div>
        {sublabel && <div className="text-[10px] text-slate-400 truncate">{sublabel}</div>}
      </div>
    </button>
  );
};
