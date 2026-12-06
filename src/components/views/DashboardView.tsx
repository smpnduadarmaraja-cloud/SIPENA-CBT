import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Circle,
  BookOpenCheck,
  FilePlus2,
  MonitorPlay,
  Database,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import type { NavKey } from '../Layout.tsx';
import { EmptyState, formatDateTimeId, StatusText } from '../ui/Common.tsx';

interface StaffDashboardData {
  role: string;
  activeYear: string | null;
  activeSemester: string | null;
  kpis: {
    teachers: number;
    students: number;
    classes: number;
    subjects: number;
    questionBanks: number;
    questions: number;
    totalAssessments: number;
    formatifCount: number;
    sumatifCount: number;
    ongoingCount: number;
    completedCount: number;
    pendingApprovalCount: number;
    teachersWithAssessments: number;
    pendingEssayCount: number;
    totalSubmittedParticipants: number;
  };
  bySubject: Array<{
    subjectName: string;
    total: number;
    formatif: number;
    sumatif: number;
    completed: number;
  }>;
  byClass: Array<{
    classId: number;
    className: string;
    gradeLevel: string;
    total: number;
    formatif: number;
    sumatif: number;
  }>;
  trend: Array<{ month: string; formatif: number; sumatif: number; total: number }>;
  recentAssessments: Array<{
    id: number;
    title: string;
    category: string;
    subType: string;
    gradeLevel: string;
    subjectName: string;
    teacherName: string;
    status: string;
    startTime: string | null;
    createdAt: string;
  }>;
  notYetExecuted: Array<{
    id: number;
    title: string;
    category: string;
    subType: string;
    gradeLevel: string;
    subjectName: string;
    teacherName: string;
    status: string;
    startTime: string | null;
  }>;
}

interface StudentDashboardData {
  role: 'peserta_didik';
  activeYear: string | null;
  activeSemester: string | null;
  kpis: {
    available: number;
    inProgress: number;
    completed: number;
    averageScore: number | null;
  };
  upcomingAssessments: Array<{
    assessmentId: number;
    title: string;
    category: string;
    subType: string;
    subjectName: string;
    durationMinutes: number;
    startTime: string | null;
    endTime: string | null;
    participantStatus: string;
    status: string;
  }>;
  recentResults: Array<{
    title: string;
    subjectName: string;
    finalScore: number;
    isPassed: boolean;
    calculatedAt: string;
  }>;
}

export const DashboardView: React.FC<{
  onNavigate: (nav: NavKey) => void;
  onPeriodLoaded?: (label: string) => void;
}> = ({ onNavigate, onPeriodLoaded }) => {
  const { user, school } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<StaffDashboardData | StudentDashboardData | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StaffDashboardData | StudentDashboardData>('/api/dashboard');
      setData(res);
      if (onPeriodLoaded) {
        if (res.activeYear && res.activeSemester) {
          onPeriodLoaded(`TP ${res.activeYear} · Semester ${res.activeSemester}`);
        } else {
          onPeriodLoaded('Tahun pelajaran belum diaktifkan');
        }
      }
    } catch (err: unknown) {
      setError((err as Error).message || 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-white border border-red-200 rounded-xl text-sm text-red-700 flex items-center justify-between gap-4">
        <span>{error || 'Data dashboard tidak tersedia.'}</span>
        <button
          type="button"
          onClick={load}
          className="px-3.5 py-2 text-xs font-medium bg-red-600 text-white rounded-lg hover:bg-red-700 whitespace-nowrap"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  // --- PESERTA DIDIK DASHBOARD ---
  if (data.role === 'peserta_didik') {
    const sData = data as StudentDashboardData;
    return (
      <div className="space-y-6">
        <div className="bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-xs text-[#FDE047] font-medium">
              {school?.name || 'SMP NEGERI 2 DARMARAJA'}
              {sData.activeYear ? ` · TP ${sData.activeYear} (${sData.activeSemester})` : ''}
            </p>
            <h2 className="text-xl sm:text-2xl font-bold mt-1 tracking-tight">
              Selamat datang, {user?.fullName}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Kelas {user?.studentProfile?.className || 'Belum diatur'} · NIS{' '}
              {user?.studentProfile?.nis || '-'} · NISN {user?.studentProfile?.nisn || '-'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pelaksanaan')}
            className="px-4 py-2.5 text-xs font-semibold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#FACC15] rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap self-start sm:self-center"
          >
            <MonitorPlay className="w-4 h-4" />
            <span>Lihat Asesmen Tersedia</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Asesmen Tersedia" value={sData.kpis.available} />
          <StatCard label="Sedang Dikerjakan" value={sData.kpis.inProgress} />
          <StatCard label="Telah Diselesaikan" value={sData.kpis.completed} />
          <StatCard
            label="Rata-Rata Nilai Terbit"
            value={sData.kpis.averageScore !== null ? sData.kpis.averageScore : '—'}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">Daftar Asesmen Anda</h3>
              <button
                type="button"
                onClick={() => onNavigate('pelaksanaan')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline flex items-center gap-1"
              >
                <span>Buka semua</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {sData.upcomingAssessments.length === 0 ? (
              <EmptyState
                title="Belum ada asesmen ditugaskan"
                description="Asesmen yang dijadwalkan untuk kelas atau akun Anda akan tampil otomatis di sini."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {sData.upcomingAssessments.map((item) => (
                  <div
                    key={item.assessmentId}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                        <span>{item.subjectName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.subType}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{item.durationMinutes} menit</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <StatusText status={item.participantStatus} />
                      {item.startTime && (
                        <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {formatDateTimeId(item.startTime)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">Nilai Terbit Terbaru</h3>
              <button
                type="button"
                onClick={() => onNavigate('hasil')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                Riwayat nilai
              </button>
            </div>
            {sData.recentResults.length === 0 ? (
              <EmptyState
                title="Belum ada nilai yang dipublikasikan"
                description="Nilai akan muncul setelah asesmen selesai dikoreksi dan dipublikasikan oleh guru."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {sData.recentResults.map((r, i) => (
                  <div key={i} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{r.title}</div>
                      <div className="text-xs text-slate-500">{r.subjectName}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-bold font-mono tabular-nums text-[#0B1F3A]">
                        {r.finalScore}
                      </div>
                      <StatusText
                        status={r.isPassed ? 'tuntas' : 'belum_tuntas'}
                        label={r.isPassed ? 'Tuntas' : 'Belum Tuntas'}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // --- STAFF DASHBOARD (SUPER ADMIN / WAKASEK KURIKULUM / GURU) ---
  const st = data as StaffDashboardData;
  const isWakasekOrAdmin = user?.role === 'super_admin' || user?.role === 'wakasek';

  const setupChecklist = [
    {
      label: 'Lengkapi identitas & logo sekolah',
      done: Boolean(school?.npsn && school?.principalName),
      nav: 'master' as NavKey,
    },
    {
      label: 'Tambahkan & aktifkan tahun pelajaran + semester',
      done: Boolean(st.activeYear && st.activeSemester),
      nav: 'master' as NavKey,
    },
    {
      label: 'Tambahkan rombongan belajar (VII, VIII, IX)',
      done: st.kpis.classes > 0,
      nav: 'master' as NavKey,
    },
    {
      label: 'Tambahkan mata pelajaran',
      done: st.kpis.subjects > 0,
      nav: 'master' as NavKey,
    },
    {
      label: 'Tambahkan / impor data guru & peserta didik',
      done: st.kpis.teachers > 0 && st.kpis.students > 0,
      nav: 'master' as NavKey,
    },
  ];
  const needsSetupBanner =
    user?.role === 'super_admin' && setupChecklist.some((item) => !item.done);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {isWakasekOrAdmin
              ? 'Dashboard Monitoring Kurikulum & Asesmen Sekolah'
              : 'Dashboard Asesmen Guru'}
            {st.activeYear ? ` · Tahun Pelajaran ${st.activeYear} (${st.activeSemester})` : ''}
          </p>
          <h2 className="text-2xl font-bold text-[#0B1F3A] tracking-tight mt-1">
            {school?.name || 'SMP NEGERI 2 DARMARAJA'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={load}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('bank_soal')}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <BookOpenCheck className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Bank Soal</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('buat_asesmen')}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Buat Asesmen</span>
          </button>
        </div>
      </div>

      {/* First-Time Setup Guide for Super Admin when database is initially empty */}
      {needsSetupBanner && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#0B1F3A]">
                Persiapan Awal Database Sekolah
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Database dimulai dalam kondisi kosong tanpa data fiktif. Lengkapi master data atau
                gunakan fitur Impor Excel untuk memulai lebih cepat.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('master')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#112D52] rounded-lg flex items-center gap-1.5 whitespace-nowrap self-start sm:self-center"
            >
              <Database className="w-3.5 h-3.5 text-[#FDE047]" />
              <span>Buka Master Data</span>
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            {setupChecklist.map((step, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onNavigate(step.nav)}
                className={`p-3 rounded-lg border text-left transition-colors flex items-start gap-2.5 ${
                  step.done
                    ? 'border-emerald-200 bg-emerald-50/40 text-slate-700'
                    : 'border-slate-200 bg-slate-50/60 hover:border-[#1D4ED8]/40 text-slate-800'
                }`}
              >
                {step.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                )}
                <span className="text-xs leading-snug font-medium">{step.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Primary KPI Grid (All strictly from live PostgreSQL queries) */}
      {isWakasekOrAdmin ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <StatCard label="Guru Terdaftar" value={st.kpis.teachers} sub={`${st.kpis.teachersWithAssessments} guru telah buat asesmen`} />
          <StatCard label="Peserta Didik" value={st.kpis.students} sub={`${st.kpis.classes} rombongan belajar`} />
          <StatCard label="Total Asesmen" value={st.kpis.totalAssessments} sub={`${st.kpis.subjects} mata pelajaran`} />
          <StatCard
            label="Formatif / Sumatif"
            value={`${st.kpis.formatifCount} / ${st.kpis.sumatifCount}`}
            sub="Distribusi kategori asesmen"
          />
          <StatCard label="Sedang Berlangsung" value={st.kpis.ongoingCount} sub="Dipublikasikan & aktif" accent="blue" />
          <StatCard label="Asesmen Selesai" value={st.kpis.completedCount} sub={`${st.kpis.totalSubmittedParticipants} lembar terkumpul`} accent="green" />
          <StatCard label="Menunggu Persetujuan" value={st.kpis.pendingApprovalCount} sub="Review Wakasek Kurikulum" accent={st.kpis.pendingApprovalCount > 0 ? 'amber' : undefined} />
          <StatCard label="Bank Soal & Butir" value={st.kpis.questions} sub={`dalam ${st.kpis.questionBanks} bank soal`} />
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Asesmen Saya" value={st.kpis.totalAssessments} sub={`${st.kpis.formatifCount} formatif · ${st.kpis.sumatifCount} sumatif`} />
          <StatCard label="Sedang Berlangsung" value={st.kpis.ongoingCount} sub={`${st.kpis.completedCount} telah selesai`} accent="blue" />
          <StatCard label="Butir Soal Saya" value={st.kpis.questions} sub={`dalam ${st.kpis.questionBanks} bank soal`} />
          <StatCard label="Uraian Belum Dikoreksi" value={st.kpis.pendingEssayCount} sub={`${st.kpis.totalSubmittedParticipants} lembar masuk`} accent={st.kpis.pendingEssayCount > 0 ? 'amber' : undefined} />
        </div>
      )}

      {/* Charts Row: Trend & Per Subject */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">
              Perkembangan Pelaksanaan Asesmen
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Jumlah asesmen formatif dan sumatif per bulan dari database aktual.
            </p>
          </div>
          {st.trend.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
              Belum ada data asesmen untuk ditampilkan pada grafik.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={st.trend} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    contentStyle={{
                      fontSize: 12,
                      borderRadius: 8,
                      borderColor: '#CBD5E1',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="formatif" name="Formatif" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sumatif" name="Sumatif" fill="#C9971A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">
              Rekapitulasi per Mata Pelajaran
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sebaran asesmen formatif dan sumatif pada tiap mata pelajaran.
            </p>
          </div>
          {st.bySubject.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
              Belum ada asesmen per mata pelajaran.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={st.bySubject.slice(0, 8)}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis
                    type="category"
                    dataKey="subjectName"
                    width={120}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#CBD5E1' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="formatif" name="Formatif" stackId="a" fill="#0B1F3A" />
                  <Bar dataKey="sumatif" name="Sumatif" stackId="a" fill="#1D4ED8" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Recap Per Class Table (Wakasek Kurikulum requirement) */}
      {isWakasekOrAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#0B1F3A]">
                Rekapitulasi Pelaksanaan Asesmen per Kelas
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Jumlah asesmen yang ditargetkan untuk masing-masing rombongan belajar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('laporan')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
            >
              Buka Laporan Lengkap
            </button>
          </div>
          {st.byClass.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada rombongan belajar terdaftar. Tambahkan rombel di menu Master Data.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-2.5">Rombongan Belajar</th>
                    <th className="text-left font-semibold px-4 py-2.5">Tingkat</th>
                    <th className="text-right font-semibold px-4 py-2.5">Formatif</th>
                    <th className="text-right font-semibold px-4 py-2.5">Sumatif</th>
                    <th className="text-right font-semibold px-5 py-2.5">Total Asesmen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {st.byClass.map((c) => (
                    <tr key={c.classId} className="hover:bg-slate-50/70">
                      <td className="px-5 py-2.5 font-medium text-slate-900">{c.className}</td>
                      <td className="px-4 py-2.5 text-slate-600">Kelas {c.gradeLevel}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {c.formatif}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {c.sumatif}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B1F3A]">
                        {c.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Recent Assessments & Not Yet Executed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Daftar Asesmen Terbaru</h3>
            <button
              type="button"
              onClick={() => onNavigate('buat_asesmen')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline"
            >
              Kelola semua
            </button>
          </div>
          {st.recentAssessments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada asesmen yang dibuat. Klik &ldquo;Buat Asesmen&rdquo; untuk memulai.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {st.recentAssessments.map((a) => (
                <div
                  key={a.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{a.title}</div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {a.subjectName} · Kelas {a.gradeLevel} ·{' '}
                      {a.category === 'formatif' ? 'Formatif' : 'Sumatif'} ({a.subType}) ·{' '}
                      {a.teacherName}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <StatusText status={a.status} />
                    <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {formatDateTimeId(a.startTime || a.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Belum Dilaksanakan</h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {st.notYetExecuted.length} item
            </span>
          </div>
          {st.notYetExecuted.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Tidak ada draf atau asesmen yang tertunda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {st.notYetExecuted.map((a) => (
                <div key={a.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{a.title}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {a.subjectName} · {a.teacherName}
                    </div>
                  </div>
                  <StatusText status={a.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

const StatCard: React.FC<{
  label: string;
  value: string | number;
  sub?: string;
  accent?: 'blue' | 'green' | 'amber';
}> = ({ label, value, sub, accent }) => {
  const valColor =
    accent === 'blue'
      ? 'text-[#1D4ED8]'
      : accent === 'green'
        ? 'text-emerald-700'
        : accent === 'amber'
          ? 'text-amber-700'
          : 'text-[#0B1F3A]';
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`text-2xl sm:text-[28px] font-bold font-mono tabular-nums mt-1.5 ${valColor}`}>
        {value}
      </div>
      {sub && <div className="text-[11px] text-slate-400 mt-1 truncate">{sub}</div>}
    </div>
  );
};
