import React, { useState } from 'react';
import { Eye, EyeOff, Lock, User, ShieldCheck, AlertCircle, Mail } from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { LOGIN_BACKDROP_URL, SchoolCrest } from './ui/Common.tsx';

export const LoginPage: React.FC = () => {
  const {
    school,
    needsFirstRunSetup,
    authError,
    clearAuthError,
    loginWithCredentials,
    loginWithGoogle,
    bootstrapAdmin,
  } = useAuth();

  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // First-run Super Admin claim form state
  const [setupName, setSetupName] = useState('');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [bgError, setBgError] = useState(false);

  const errorMsg = localError || authError;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    if (!username.trim() || !password) {
      setLocalError('Masukkan username dan password Anda.');
      return;
    }
    setSubmitting(true);
    try {
      await loginWithCredentials(username.trim(), password);
    } catch (err: unknown) {
      setLocalError((err as Error).message || 'Username atau password salah.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setLocalError(null);
    clearAuthError();
    setGoogleBusy(true);
    try {
      await loginWithGoogle();
    } catch {
      // handled in context
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    if (setupPassword.length < 8) {
      setLocalError('Password Super Administrator minimal 8 karakter.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setLocalError('Konfirmasi password tidak cocok.');
      return;
    }
    setSubmitting(true);
    try {
      await bootstrapAdmin({
        fullName: setupName.trim(),
        username: setupUsername.trim(),
        email: setupEmail.trim() || undefined,
        password: setupPassword,
      });
    } catch (err: unknown) {
      setLocalError((err as Error).message || 'Gagal membuat akun Super Administrator.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Institutional Split Panel */}
      <div className="relative lg:col-span-7 bg-[#0B1F3A] text-white flex flex-col justify-between p-8 sm:p-12 lg:p-16 overflow-hidden min-h-[280px] lg:min-h-screen">
        {!bgError && (
          <img
            src={LOGIN_BACKDROP_URL}
            alt="Ruang Asesmen Komputer SMP Negeri 2 Darmaraja"
            referrerPolicy="no-referrer"
            onError={() => setBgError(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-45"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-br from-[#071529]/95 via-[#0B1F3A]/82 to-[#112D52]/75"
          aria-hidden="true"
        />

        {/* Top Institutional Identity */}
        <div className="relative z-10 flex items-center gap-4">
          <SchoolCrest school={school} sizeClass="w-12 h-12 sm:w-14 sm:h-14" />
          <div>
            <p className="text-xs font-medium text-[#EAB308] tracking-wide">
              {school?.kopLine2 || 'DINAS PENDIDIKAN'} · KABUPATEN SUMEDANG
            </p>
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
              {school?.name || 'SMP NEGERI 2 DARMARAJA'}
            </h2>
          </div>
        </div>

        {/* Center Editorial Headline */}
        <div className="relative z-10 my-10 lg:my-0 max-w-xl">
          <div className="h-0.5 w-12 bg-[#C9971A] mb-6" />
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight leading-[1.14] text-balance text-white">
            SIPENA CBT
          </h1>
          <p className="mt-3 text-lg sm:text-xl font-medium text-blue-100 leading-snug text-balance">
            Sistem Informasi Penilaian dan Asesmen SMP Negeri 2 Darmaraja
          </p>
          <p className="mt-4 text-sm text-slate-300 leading-relaxed max-w-lg">
            Portal terpadu pelaksanaan asesmen formatif dan sumatif berbasis komputer untuk guru,
            Wakil Kepala Sekolah Bidang Kurikulum, dan peserta didik kelas VII, VIII, dan IX.
          </p>

          <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-300">
            <span>Bank Soal Terpusat</span>
            <span className="text-[#C9971A]" aria-hidden="true">·</span>
            <span>6 Bentuk Soal</span>
            <span className="text-[#C9971A]" aria-hidden="true">·</span>
            <span>Autosave CBT</span>
            <span className="text-[#C9971A]" aria-hidden="true">·</span>
            <span>Koreksi Otomatis &amp; Uraian</span>
            <span className="text-[#C9971A]" aria-hidden="true">·</span>
            <span>Analisis Butir Soal &amp; TP</span>
          </div>
        </div>

        {/* Bottom School Address */}
        <div className="relative z-10 text-xs text-slate-300/90 leading-relaxed">
          <p>
            {school?.address ||
              'Jalan Pataruman, Desa Neglasari, Kecamatan Darmaraja, Kabupaten Sumedang, Provinsi Jawa Barat'}
          </p>
          {school?.npsn && <p className="mt-0.5 text-slate-400">NPSN {school.npsn}</p>}
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-14 bg-white">
        <div className="w-full max-w-sm mx-auto">
          <div className="mb-7">
            <h2 className="text-2xl font-bold text-[#0B1F3A] tracking-tight">
              {mode === 'setup' ? 'Aktivasi Admin Pertama' : 'Masuk ke SIPENA CBT'}
            </h2>
            <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
              {mode === 'setup'
                ? 'Buat akun Super Administrator pertama untuk mulai mengisi data sekolah.'
                : 'Gunakan akun username & password sekolah atau akun Google yang terdaftar.'}
            </p>
          </div>

          {needsFirstRunSetup && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setLocalError(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Masuk Akun
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('setup');
                  setLocalError(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'setup'
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Aktivasi Admin
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mb-5 p-3.5 rounded-lg border border-red-200 bg-red-50/70 flex items-start gap-2.5 text-xs text-red-800 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Username atau Email
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Masukkan username / NIS / NIP"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8] transition-colors"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password"
                      className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8] transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label={showPass ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleBusy}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 disabled:opacity-55"
                >
                  {submitting ? 'Memeriksa akun...' : 'Masuk'}
                </button>
              </form>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-slate-400">atau untuk admin &amp; staf</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={submitting || googleBusy}
                className="w-full py-2.5 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors flex items-center justify-center gap-2.5 disabled:opacity-55"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.955 1.19 15.245 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                <span>{googleBusy ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
              </button>

              {needsFirstRunSetup && (
                <div className="mt-6 p-3.5 rounded-lg border border-amber-200 bg-amber-50/70 text-xs text-amber-900 leading-relaxed">
                  <p className="font-semibold text-[#0B1F3A] mb-1">Database awal siap digunakan</p>
                  <p>
                    Masuk dengan akun Google sekolah atau buka tab{' '}
                    <button
                      type="button"
                      onClick={() => setMode('setup')}
                      className="underline font-medium text-[#1D4ED8]"
                    >
                      Aktivasi Admin
                    </button>{' '}
                    untuk membuat akun Super Administrator pertama.
                  </p>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleBootstrap} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap Administrator
                </label>
                <input
                  type="text"
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="Nama lengkap pengelola"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Username Admin
                </label>
                <input
                  type="text"
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email Sekolah (opsional, untuk tautan Google)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    placeholder="opsional@sekolah.sch.id"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Password (minimal 8 karakter)
                </label>
                <input
                  type="password"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="Buat password yang kuat"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Konfirmasi Password
                </label>
                <input
                  type="password"
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  placeholder="Ulangi password"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#112D52] rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-55"
              >
                <ShieldCheck className="w-4 h-4 text-[#EAB308]" />
                <span>{submitting ? 'Menyimpan...' : 'Buat Akun Super Admin'}</span>
              </button>
              <p className="text-[11px] text-slate-500 text-center">
                Formulir aktivasi ini hanya tersedia satu kali dan otomatis terkunci setelah akun
                pertama dibuat.
              </p>
            </form>
          )}

          <p className="mt-8 text-[11px] text-slate-400 text-center">
            &copy; {new Date().getFullYear()} {school?.name || 'SMP Negeri 2 Darmaraja'} · SIPENA CBT
          </p>
        </div>
      </div>
    </div>
  );
};
