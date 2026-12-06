import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { BarChart3, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { EmptyState, MathText, StatusText, useToast } from '../ui/Common.tsx';
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../types/sipena.ts';

interface AssessmentOpt {
  id: number;
  title: string;
  subjectName: string;
  gradeLevel: string;
  passingScore: number;
  submittedCount: number;
}

interface AnalysisResponse {
  assessment: {
    id: number;
    title: string;
    subjectName: string;
    gradeLevel: string;
    teacherName: string;
    passingScore: number;
    maxScore: number;
  };
  kkm: number;
  classSummary: {
    participantCount: number;
    highest: number;
    lowest: number;
    average: number;
    median: number;
    passedCount: number;
    failedCount: number;
    passPct: number;
    distribution: Array<{ range: string; count: number }>;
    perClass: Array<{
      className: string;
      count: number;
      avg: number;
      max: number;
      min: number;
      passed: number;
      passPct: number;
    }>;
  };
  itemAnalysis: Array<{
    questionId: number;
    sortOrder: number;
    weight: number;
    prompt: string;
    questionType: QuestionType;
    chapter: string;
    cognitiveLevel: string;
    totalResponses: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    correctPct: number;
    difficultyIndex: number;
    difficultyCategory: string;
    discriminationIndex: number | null;
    discriminationCategory: string;
    optionDistribution: Record<string, number> | null;
    recommendation: string;
  }>;
  learningObjectiveAnalysis: Array<{
    code: string;
    description: string;
    chapter: string;
    questionCount: number;
    avgPct: number;
    masteryPct: number;
    status: string;
  }>;
  individuals: Array<{
    studentId: number;
    studentName: string;
    nis: string;
    className: string | null;
    finalScore: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    isPassed: boolean;
    chapters: Array<{ chapter: string; pct: number; correct: number; total: number }>;
    weakChapters: string[];
    followUp: string;
  }>;
}

type AnalysisTab = 'kelas' | 'butir' | 'tp' | 'individu';

export const AnalyticsView: React.FC = () => {
  const { toast } = useToast();
  const [assessments, setAssessments] = useState<AssessmentOpt[]>([]);
  const [classes, setClasses] = useState<Array<{ id: number; name: string }>>([]);
  const [selectedId, setSelectedId] = useState<number | ''>('');
  const [classId, setClassId] = useState('');
  const [kkmInput, setKkmInput] = useState<string>('');
  const [tab, setTab] = useState<AnalysisTab>('kelas');
  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedStudentId, setSelectedStudentId] = useState<number | ''>('');

  useEffect(() => {
    Promise.all([
      apiFetch<AssessmentOpt[]>('/api/assessments'),
      apiFetch<Array<{ id: number; name: string }>>('/api/master/classes'),
    ])
      .then(([aRes, cRes]) => {
        setAssessments(aRes);
        setClasses(cRes);
        if (aRes.length > 0) {
          const picked = aRes.find((a) => a.submittedCount > 0) || aRes[0];
          setSelectedId(picked.id);
          setKkmInput(String(picked.passingScore));
        } else {
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        toast((err as Error).message || 'Gagal memuat daftar asesmen.', 'error');
        setLoading(false);
      });
  }, [toast]);

  const loadAnalysis = useCallback(async () => {
    if (!selectedId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (classId) qs.set('classId', classId);
      if (kkmInput !== '' && !Number.isNaN(Number(kkmInput))) qs.set('kkm', kkmInput);
      const res = await apiFetch<AnalysisResponse>(
        `/api/analysis/${selectedId}?${qs.toString()}`
      );
      setData(res);
      if (res.individuals.length > 0) {
        setSelectedStudentId((prev) =>
          prev && res.individuals.some((x) => x.studentId === prev)
            ? prev
            : res.individuals[0].studentId
        );
      } else {
        setSelectedStudentId('');
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyusun analisis asesmen.', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedId, classId, kkmInput, toast]);

  useEffect(() => {
    loadAnalysis();
  }, [loadAnalysis]);

  const selectedStudent = data?.individuals.find((x) => x.studentId === selectedStudentId);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Analisis Hasil Asesmen</h2>
          <p className="text-xs text-slate-500 mt-1">
            Analisis statistik kelas, indeks kesulitan &amp; daya pembeda butir soal, ketercapaian Tujuan Pembelajaran (TP), dan tindak lanjut individu.
          </p>
        </div>
        <button type="button" onClick={loadAnalysis} className="btn-secondary text-xs self-start">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Hitung Ulang Analisis</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
        <div className="md:col-span-6">
          <label className="block text-slate-500 mb-1">Pilih Asesmen</label>
          <select
            value={selectedId}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : '';
              setSelectedId(id);
              const found = assessments.find((a) => a.id === id);
              if (found) setKkmInput(String(found.passingScore));
            }}
            className="input-field"
          >
            <option value="">-- Pilih Asesmen --</option>
            {assessments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} ({a.subjectName} · {a.submittedCount} responden)
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-4">
          <label className="block text-slate-500 mb-1">Filter Rombel (Opsional)</label>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="input-field"
          >
            <option value="">Semua Kelas Peserta</option>
            {classes.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <label className="block text-slate-500 mb-1">KKM / KKTP Dinamis</label>
          <input
            type="number"
            min={0}
            max={1000}
            value={kkmInput}
            onChange={(e) => setKkmInput(e.target.value)}
            className="input-field font-mono tabular-nums"
          />
        </div>
      </div>

      {assessments.length === 0 && !loading ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Belum ada asesmen untuk dianalisis"
          description="Buat asesmen dan tunggu peserta didik mengumpulkan jawaban untuk melihat grafik serta analisis psikometrik butir soal."
        />
      ) : loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Menghitung analisis asesmen...
        </div>
      ) : data ? (
        <>
          {/* Sub-Tabs */}
          <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
            {(
              [
                { id: 'kelas', label: 'Analisis Kelas' },
                { id: 'butir', label: `Analisis Butir Soal (${data.itemAnalysis.length})` },
                {
                  id: 'tp',
                  label: `Ketercapaian TP (${data.learningObjectiveAnalysis.length})`,
                },
                { id: 'individu', label: `Analisis Individu (${data.individuals.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap -mb-px ${
                  tab === t.id
                    ? 'border-[#1D4ED8] text-[#1D4ED8]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* TAB A: ANALISIS KELAS */}
          {tab === 'kelas' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Responden', value: data.classSummary.participantCount },
                  { label: 'Nilai Tertinggi', value: data.classSummary.highest },
                  { label: 'Nilai Terendah', value: data.classSummary.lowest },
                  { label: 'Rata-Rata (Mean)', value: data.classSummary.average },
                  { label: 'Median', value: data.classSummary.median },
                  { label: `Ketuntasan (≥${data.kkm})`, value: `${data.classSummary.passPct}%` },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white border border-slate-200 rounded-xl p-4"
                  >
                    <div className="text-[11px] text-slate-500">{kpi.label}</div>
                    <div className="text-xl font-bold font-mono text-[#0B1F3A] tabular-nums mt-1.5">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              {data.classSummary.participantCount === 0 ? (
                <EmptyState
                  title="Belum ada peserta yang mengumpulkan"
                  description="Grafik sebaran nilai dan perbandingan kelas akan terisi otomatis setelah peserta menyelesaikan asesmen."
                />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 className="text-sm font-bold text-[#0B1F3A] mb-4">
                      Distribusi Rentang Nilai
                    </h3>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.classSummary.distribution}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="range" tick={{ fontSize: 11, fill: '#475569' }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                          <Tooltip />
                          <Bar dataKey="count" name="Jumlah Siswa" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-bold text-[#0B1F3A]">
                        Perbandingan Antar Rombongan Belajar
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-2.5 px-4">Kelas</th>
                            <th className="py-2.5 px-4 text-right">Siswa</th>
                            <th className="py-2.5 px-4 text-right">Rata-Rata</th>
                            <th className="py-2.5 px-4 text-right">Min / Maks</th>
                            <th className="py-2.5 px-4 text-right">Tuntas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {data.classSummary.perClass.map((c) => (
                            <tr key={c.className}>
                              <td className="py-2.5 px-4 font-semibold text-[#0B1F3A]">
                                {c.className}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono">{c.count}</td>
                              <td className="py-2.5 px-4 text-right font-mono font-semibold">
                                {c.avg}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                {c.min} / {c.max}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-emerald-700">
                                {c.passed} ({c.passPct}%)
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB B: ANALISIS BUTIR SOAL */}
          {tab === 'butir' && (
            <div className="space-y-5">
              {data.itemAnalysis.length === 0 ? (
                <EmptyState
                  title="Belum ada butir soal untuk dianalisis"
                  description="Pasang butir soal pada asesmen ini dan kumpulkan respons peserta didik."
                />
              ) : (
                <>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 className="text-sm font-bold text-[#0B1F3A] mb-4">
                      Persentase Menjawab Benar per Nomor Soal
                    </h3>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={data.itemAnalysis.map((it) => ({
                            no: `No ${it.sortOrder}`,
                            correctPct: it.correctPct,
                          }))}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="no" tick={{ fontSize: 11, fill: '#475569' }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                          <Tooltip formatter={(val: unknown) => [`${val}%`, 'Benar']} />
                          <Bar dataKey="correctPct" name="% Benar" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-3 px-4">No</th>
                            <th className="py-3 px-4">Materi &amp; Bentuk</th>
                            <th className="py-3 px-4 text-right">B / S / K</th>
                            <th className="py-3 px-4 text-right">% Benar</th>
                            <th className="py-3 px-4">Kesulitan (P)</th>
                            <th className="py-3 px-4">Daya Pembeda (D)</th>
                            <th className="py-3 px-4">Distribusi Opsi</th>
                            <th className="py-3 px-4">Rekomendasi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.itemAnalysis.map((it) => (
                            <tr key={it.questionId} className="hover:bg-slate-50/60">
                              <td className="py-3 px-4 font-mono font-bold text-[#0B1F3A]">
                                {it.sortOrder}
                              </td>
                              <td className="py-3 px-4 max-w-[230px]">
                                <div className="font-medium text-slate-800 truncate">
                                  <MathText text={it.prompt} />
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {QUESTION_TYPE_LABELS[it.questionType]}
                                  {it.chapter ? ` · ${it.chapter}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                                {it.correctCount}/{it.wrongCount}/{it.unansweredCount}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                                {it.correctPct}%
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span className="font-mono font-semibold">
                                  {it.difficultyIndex}
                                </span>{' '}
                                <span className="text-slate-500">· {it.difficultyCategory}</span>
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span className="font-mono font-semibold">
                                  {it.discriminationIndex ?? '-'}
                                </span>{' '}
                                <span className="text-slate-500">
                                  {it.discriminationCategory ? `· ${it.discriminationCategory}` : ''}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                                {it.optionDistribution &&
                                Object.keys(it.optionDistribution).length > 0
                                  ? Object.entries(it.optionDistribution)
                                      .map(([k, v]) => `${k}:${v}`)
                                      .join(' ')
                                  : '-'}
                              </td>
                              <td className="py-3 px-4 text-slate-700 max-w-[220px]">
                                {it.recommendation}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB C: KETERCAPAIAN TP */}
          {tab === 'tp' && (
            <div className="space-y-5">
              {data.learningObjectiveAnalysis.length === 0 ? (
                <EmptyState
                  title="Belum ada Tujuan Pembelajaran (TP) tertaut"
                  description="Tautkan butir soal ke Tujuan Pembelajaran (TP) pada menu Bank Soal agar sistem menghitung ketercapaian setiap TP."
                />
              ) : (
                <>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 className="text-sm font-bold text-[#0B1F3A] mb-4">
                      Rata-Rata Capaian &amp; Ketuntasan per TP (%)
                    </h3>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.learningObjectiveAnalysis}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#475569' }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                          <Tooltip formatter={(val: unknown) => `${val}%`} />
                          <Bar dataKey="avgPct" name="Rata-Rata Skor (%)" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="masteryPct" name="Siswa Tuntas (%)" fill="#C9971A" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-3 px-4">Kode TP</th>
                            <th className="py-3 px-4">Deskripsi Tujuan Pembelajaran</th>
                            <th className="py-3 px-4 text-right">Soal</th>
                            <th className="py-3 px-4 text-right">Rata-Rata</th>
                            <th className="py-3 px-4 text-right">Ketuntasan</th>
                            <th className="py-3 px-4">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.learningObjectiveAnalysis.map((tp) => (
                            <tr key={tp.code}>
                              <td className="py-3 px-4 font-mono font-semibold text-[#0B1F3A] whitespace-nowrap">
                                {tp.code}
                              </td>
                              <td className="py-3 px-4 text-slate-700">{tp.description}</td>
                              <td className="py-3 px-4 text-right font-mono">{tp.questionCount}</td>
                              <td className="py-3 px-4 text-right font-mono font-semibold">
                                {tp.avgPct}%
                              </td>
                              <td className="py-3 px-4 text-right font-mono">
                                {tp.masteryPct}%
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <StatusText
                                  status={
                                    tp.status === 'Tercapai'
                                      ? 'tuntas'
                                      : tp.status === 'Perlu Penguatan'
                                        ? 'pending_grading'
                                        : 'belum_tuntas'
                                  }
                                  label={tp.status}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB D: ANALISIS INDIVIDU */}
          {tab === 'individu' && (
            <div className="space-y-5">
              {data.individuals.length === 0 ? (
                <EmptyState
                  title="Belum ada respons individu"
                  description="Analisis kekuatan materi dan rekomendasi tindak lanjut guru akan muncul setelah peserta mengumpulkan asesmen."
                />
              ) : (
                <>
                  {/* Detail Selector Card */}
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <h3 className="text-sm font-bold text-[#0B1F3A]">
                        Profil Penguasaan Materi Peserta Didik
                      </h3>
                      <select
                        value={selectedStudentId}
                        onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                        className="input-field text-xs sm:w-72"
                      >
                        {data.individuals.map((ind) => (
                          <option key={ind.studentId} value={ind.studentId}>
                            {ind.studentName} ({ind.className || '-'}) — Nilai {ind.finalScore}
                          </option>
                        ))}
                      </select>
                    </div>
                    {selectedStudent && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-y border-slate-100 py-3">
                          <div>
                            <div className="text-slate-500">Nilai Akhir</div>
                            <div className="text-lg font-bold font-mono text-[#0B1F3A]">
                              {selectedStudent.finalScore}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Status (KKM {data.kkm})</div>
                            <div className="mt-1">
                              <StatusText
                                status={selectedStudent.isPassed ? 'tuntas' : 'belum_tuntas'}
                                label={selectedStudent.isPassed ? 'Tuntas' : 'Belum Tuntas'}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Benar / Salah / Kosong</div>
                            <div className="font-mono font-semibold text-slate-800 mt-1">
                              {selectedStudent.correctCount} / {selectedStudent.wrongCount} /{' '}
                              {selectedStudent.unansweredCount}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Materi Perlu Diperkuat</div>
                            <div className="text-slate-800 font-medium mt-1">
                              {selectedStudent.weakChapters.length > 0
                                ? selectedStudent.weakChapters.join(', ')
                                : 'Semua tercapai'}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {selectedStudent.chapters.map((ch) => (
                            <div key={ch.chapter} className="text-xs">
                              <div className="flex justify-between mb-1">
                                <span className="font-medium text-slate-800">{ch.chapter}</span>
                                <span className="font-mono text-slate-600 tabular-nums">
                                  {ch.pct}% ({ch.correct}/{ch.total} benar)
                                </span>
                              </div>
                              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    ch.pct >= data.kkm ? 'bg-emerald-600' : 'bg-amber-500'
                                  }`}
                                  style={{ width: `${Math.min(100, Math.max(2, ch.pct))}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                          <strong className="text-[#0B1F3A]">Rekomendasi Tindak Lanjut:</strong>{' '}
                          {selectedStudent.followUp}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* All students summary table */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-3 px-4">Peserta Didik</th>
                            <th className="py-3 px-4">Kelas</th>
                            <th className="py-3 px-4 text-right">Nilai</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4">Materi Perlu Penguatan</th>
                            <th className="py-3 px-4">Rekomendasi Tindak Lanjut</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.individuals.map((ind) => (
                            <tr
                              key={ind.studentId}
                              onClick={() => setSelectedStudentId(ind.studentId)}
                              className={`cursor-pointer hover:bg-slate-50 ${
                                ind.studentId === selectedStudentId ? 'bg-blue-50/40' : ''
                              }`}
                            >
                              <td className="py-3 px-4">
                                <div className="font-semibold text-[#0B1F3A]">
                                  {ind.studentName}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  {ind.nis || '-'}
                                </div>
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">{ind.className || '-'}</td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-[#0B1F3A]">
                                {ind.finalScore}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <StatusText
                                  status={ind.isPassed ? 'tuntas' : 'belum_tuntas'}
                                  label={ind.isPassed ? 'Tuntas' : 'Belum Tuntas'}
                                />
                              </td>
                              <td className="py-3 px-4 text-slate-600">
                                {ind.weakChapters.length > 0 ? ind.weakChapters.join(', ') : '—'}
                              </td>
                              <td className="py-3 px-4 text-slate-700">{ind.followUp}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
