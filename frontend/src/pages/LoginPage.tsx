import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ClipboardCheck,
  Eye,
  EyeOff,
  FileCheck2,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../components/BrandLogo';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useAuth } from '../context/AuthContext';

export const LoginPage: React.FC = () => {
  const { t } = useTranslation();
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [forgotMsg, setForgotMsg] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError(t('login.validationError'));
      return;
    }
    setSubmitting(true);
    try {
      await login(username.trim(), password, rememberMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('login.loginError'));
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Official White Top Header Bar */}
      <header className="w-full bg-white border-b border-[#E2E8F0] px-4 sm:px-8 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <BrandLogo size={44} showText={false} variant="light" />
          <div className="leading-tight min-w-0">
            <div className="text-[10px] sm:text-[11px] font-bold tracking-[0.12em] text-slate-500 uppercase">
              {t('brand.govtKarnataka')}
            </div>
            <div className="text-xs sm:text-[15px] font-extrabold text-slate-900 tracking-wide truncate">
              {t('brand.deoOffice')}
            </div>
            <div className="text-[10px] sm:text-[11px] font-semibold text-slate-600 tracking-[0.08em] uppercase">
              {t('brand.policeDept')}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-shrink-0">
          <span className="hidden lg:inline-block px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold tracking-wider text-slate-700 uppercase">
            {t('brand.electionPortal')}
          </span>
          <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold tracking-wider text-emerald-700 uppercase">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            {t('brand.onlineSecure')}
          </span>
          <LanguageSwitcher variant="light" />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Info Panel (Clean White Reference Layout) */}
          <motion.div
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35 }}
            className="hidden lg:flex lg:col-span-6 flex-col items-start text-left"
          >
            <img
              src="/checkpoint-hero.png"
              alt={t('login.heroAlt')}
              className="w-full max-w-[340px] object-contain rounded-xl mb-5 mix-blend-multiply"
            />
            <div className="text-[11px] font-bold tracking-[0.12em] text-slate-600 uppercase">
              {t('brand.tagline')}
            </div>
            <h1 className="mt-1.5 text-3xl font-extrabold tracking-tight text-slate-900">
              CHECKPOINT <span className="text-[#1E40AF]">360</span>
            </h1>
            <p className="mt-2.5 text-sm text-slate-600 leading-relaxed max-w-md">
              {t('login.heroSubtitle')}
            </p>
            <ul className="mt-5 space-y-2.5 text-xs font-semibold text-slate-700">
              <li className="flex items-center gap-2.5">
                <FileCheck2 className="w-4 h-4 text-[#1E40AF] flex-shrink-0" />
                {t('login.bullet1')}
              </li>
              <li className="flex items-center gap-2.5">
                <ClipboardCheck className="w-4 h-4 text-[#1E40AF] flex-shrink-0" />
                {t('login.bullet2')}
              </li>
              <li className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#1E40AF] flex-shrink-0" />
                {t('login.bullet3')}
              </li>
              <li className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#1E40AF] flex-shrink-0" />
                {t('login.bullet4')}
              </li>
            </ul>
          </motion.div>

          {/* Right Centered Login Card — ONLY Username & Password */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="lg:col-span-6 flex flex-col items-center"
          >
            <div className="bg-white border border-slate-200 shadow-sm rounded-2xl p-8 max-w-md w-full">
              {/* Centered Official Emblem + Title */}
              <div className="flex flex-col items-center text-center mb-6">
                <BrandLogo size={54} showText={false} variant="light" />
                <h2 className="mt-3.5 text-2xl font-extrabold tracking-wider text-slate-900">
                  CHECKPOINT <span className="text-[#1E40AF]">360</span>
                </h2>
                <p className="mt-1 text-[10.5px] font-bold tracking-[0.11em] text-slate-600 uppercase leading-relaxed">
                  {t('brand.tagline')}
                </p>
                <div className="mt-2.5 inline-flex items-center px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-extrabold tracking-[0.13em] text-[#1E40AF] uppercase">
                  {t('brand.districtBadge')}
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                    <ShieldAlert className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Username ONLY */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t('login.username')}
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={t('login.usernamePlaceholder')}
                      autoComplete="username"
                      className="w-full rounded-xl bg-white border border-slate-300 pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1E40AF] focus:ring-2 focus:ring-blue-600/15 transition"
                    />
                  </div>
                </div>

                {/* Password ONLY */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t('login.password')}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('login.passwordPlaceholder')}
                      autoComplete="current-password"
                      className="w-full rounded-xl bg-white border border-slate-300 pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#1E40AF] focus:ring-2 focus:ring-blue-600/15 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition p-1"
                      aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#1E40AF] focus:ring-[#1E40AF]"
                    />
                    <span>{t('login.rememberMe')}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setForgotMsg((m) => !m)}
                    className="text-[#1E40AF] hover:underline font-semibold text-[11px]"
                  >
                    {t('login.forgotPassword')}
                  </button>
                </div>

                {forgotMsg && (
                  <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-[11px] text-blue-900">
                    {t('login.forgotPasswordInfo')}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#1E40AF] hover:bg-[#1E3A8A] disabled:opacity-60 text-white font-bold text-sm py-3 shadow-sm transition flex items-center justify-center gap-2 tracking-wide"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submitting ? t('login.authenticating') : t('login.signIn')}
                </button>
              </form>

              {/* Demonstration Accounts */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 mt-6">
                <div className="text-[10px] font-bold uppercase tracking-[0.11em] text-slate-600 mb-3 text-center">
                  {t('login.demoAccounts')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fillDemo('admin', 'Admin@123')}
                    className="text-left rounded-lg border border-slate-200 bg-white hover:border-[#1E40AF] hover:bg-blue-50/40 p-2.5 transition"
                  >
                    <div className="text-[11px] font-bold text-slate-900">{t('roles.seniorOfficer')}</div>
                    <div className="text-[10px] font-mono font-semibold text-[#1E40AF] mt-0.5">admin / Admin@123</div>
                    <div className="text-[9.5px] text-slate-500 mt-0.5">{t('roles.fullAdminControl')}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => fillDemo('officer', 'Officer@123')}
                    className="text-left rounded-lg border border-slate-200 bg-white hover:border-[#1E40AF] hover:bg-blue-50/40 p-2.5 transition"
                  >
                    <div className="text-[11px] font-bold text-slate-900">{t('roles.checkPostOfficer')}</div>
                    <div className="text-[10px] font-mono font-semibold text-teal-700 mt-0.5">officer / Officer@123</div>
                    <div className="text-[9.5px] text-slate-500 mt-0.5">{t('roles.fieldReviewAccess')}</div>
                  </button>
                </div>
              </div>
            </div>

            <p className="mt-4 text-center text-[10.5px] text-slate-500 leading-relaxed max-w-md">
              <span className="font-semibold text-slate-700">{t('brand.authorityFull')}</span>
              <br />
              <span className="text-[10px] text-slate-400">
                {t('brand.demoNotice')}
              </span>
            </p>
          </motion.div>
        </div>
      </main>
    </div>
  );
};
