import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Save,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { EmptyState, MathText, StatusText, formatDateTimeId, useToast } from '../ui/Common.tsx';
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../types/sipena.ts';

interface AssessmentOpt {
  id: number;
  title: string;
  subjectName: string;
  gradeLevel: string;
  pendingGradingCount: number;
  submittedCount: number;
}

interface SessionSummaryRow {
  sessionId: number;
  attemptNumber: number;
  submittedAt: string | null;
  sessionStatus: string;
  studentId: number;
  studentName: string;
  nis: string;
  className: string | null;
  totalQuestions: number | null;
  answeredCount: number | null;
  correctCount: number | null;
  wrongCount: number | null;
  manualPendingCount: number | null;
  finalScore: number | null;
  achievementPct: number | null;
  isPassed: boolean | null;
  resultStatus: string | null;
}

interface GradingOption {
  id: number;
  label: string;
  content: string;
  matchTarget: string | null;
  isCorrect: boolean;
}

interface GradingRubric {
  id: number;
  criterion: string;
  description: string;
  maxPoints: number;
}

interface GradingItem {
  number: number;
  questionId: number;
  questionType: QuestionType;
  prompt: string;
  chapter: string;
  correctAnswer: unknown;
  explanation: string;
  maxScore: number;
  options: GradingOption[];
  rubrics: GradingRubric[];
  answerPayload: unknown;
  isCorrect: boolean | null;
  autoScore: number | null;
  manualScore: number | null;
  finalScore: number | null;
  graderNote: string;
}

interface SessionDetailResponse {
  assessment: { id: number; title: string; passingScore: number; maxScore: number };
  student: { id: number; fullName: string; nis: string; nisn: string; className: string | null };
  result: { finalScore: number; manualPendingCount: number; status: string } | null;
  items: GradingItem[];
}

export function formatAnswerReadable(item: {
  questionType: QuestionType;
  options: GradingOption[];
  answerPayload: unknown;
}): string {
  const { questionType, options, answerPayload } = item;
  if (answerPayload === null || answerPayload === undefined) return '(Tidak dijawab)';

  if (questionType === 'pg') {
    const id =
      typeof answerPayload === 'object' && 'optionId' in (answerPayload as Record<string, unknown>)
        ? Number((answerPayload as { optionId: number }).optionId)
        : Number(answerPayload);
    const opt = options.find((o) => o.id === id);
    return opt ? `${opt.label}. ${opt.content}` : String(answerPayload);
  }

  if (questionType === 'pg_kompleks') {
    const arr = Array.isArray(answerPayload)
      ? answerPayload
      : typeof answerPayload === 'object' &&
          'optionIds' in (answerPayload as Record<string, unknown>)
        ? (answerPayload as { optionIds?: unknown[] }).optionIds || []
        : [];
    if (arr.length === 0) return '(Tidak dijawab)';
    const ids = new Set(arr.map(Number));
    const chosen = options.filter((o) => ids.has(o.id)).map((o) => `${o.label}. ${o.content}`);
    return chosen.length > 0 ? chosen.join(' | ') : '(Tidak dijawab)';
  }

  if (questionType === 'benar_salah') {
    const isMulti = options.length >= 2 && options.some((o) => o.label !== 'B' && o.label !== 'S');
    if (isMulti && typeof answerPayload === 'object') {
      const m = answerPayload as Record<string, string>;
      return options
        .map((o, i) => `${i + 1}) ${m[String(o.id)] ? String(m[String(o.id)]).toUpperCase() : '-'}`)
        .join(' · ');
    }
    const v =
      typeof answerPayload === 'object' && 'value' in (answerPayload as Record<string, unknown>)
        ? (answerPayload as { value: unknown }).value
        : answerPayload;
    return v ? String(v).toUpperCase() : '(Tidak dijawab)';
  }

  if (questionType === 'menjodohkan') {
    const pairs =
      typeof answerPayload === 'object' && 'pairs' in (answerPayload as Record<string, unknown>)
        ? (answerPayload as { pairs?: Record<string, string> }).pairs || {}
        : (answerPayload as Record<string, string>);
    const lines = options.map(
      (o, i) => `${i + 1}) ${o.content} -> ${pairs[String(o.id)] || '(kosong)'}`
    );
    return lines.join('\n');
  }

  if (typeof answerPayload === 'string') return answerPayload.trim() || '(Tidak dijawab)';
  if (typeof answerPayload === 'object' && 'text' in (answerPayload as Record<string, unknown>)) {
    return String((answerPayload as { text?: string }).text || '').trim() || '(Tidak dijawab)';
  }
  return JSON.stringify(answerPayload);
}

export const GradingView: React.FC = () => {
  const { toast } = useToast();
  const [assessments, setAssessments] = useState<AssessmentOpt[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<number | ''>('');
  const [sessions, setSessions] = useState<SessionSummaryRow[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [recalculating, setRecalculating] = useState(false);

  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [essayOnly, setEssayOnly] = useState(false);
  const [edits, setEdits] = useState<Record<number, { score: string; note: string }>>({});
  const [savingScore, setSavingScore] = useState(false);

  useEffect(() => {
    apiFetch<AssessmentOpt[]>('/api/assessments')
      .then((rows) => {
        setAssessments(rows);
        if (rows.length > 0) {
          const withPending = rows.find((r) => r.pendingGradingCount > 0);
          const withSubs = rows.find((r) => r.submittedCount > 0);
          setSelectedAssessmentId((withPending || withSubs || rows[0]).id);
        } else {
          setLoadingSessions(false);
        }
      })
      .catch((err: unknown) => {
        toast((err as Error).message || 'Gagal memuat daftar asesmen.', 'error');
        setLoadingSessions(false);
      });
  }, [toast]);

  const loadSessions = useCallback(async () => {
    if (!selectedAssessmentId) {
      setSessions([]);
      setSelectedSessionId(null);
      setDetail(null);
      setLoadingSessions(false);
      return;
    }
    setLoadingSessions(true);
    try {
      const res = await apiFetch<{ sessions: SessionSummaryRow[] }>(
        `/api/grading/${selectedAssessmentId}/sessions`
      );
      setSessions(res.sessions);
      if (res.sessions.length > 0) {
        setSelectedSessionId((prev) =>
          prev && res.sessions.some((s) => s.sessionId === prev)
            ? prev
            : res.sessions[0].sessionId
        );
      } else {
        setSelectedSessionId(null);
        setDetail(null);
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat lembar jawaban.', 'error');
    } finally {
      setLoadingSessions(false);
    }
  }, [selectedAssessmentId, toast]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const loadSessionDetail = useCallback(
    async (sid: number) => {
      setLoadingDetail(true);
      try {
        const res = await apiFetch<SessionDetailResponse>(`/api/grading/session/${sid}`);
        setDetail(res);
        const initEdits: Record<number, { score: string; note: string }> = {};
        for (const it of res.items) {
          const val = it.manualScore ?? it.finalScore ?? it.autoScore;
          initEdits[it.questionId] = {
            score: val !== null && val !== undefined ? String(val) : '',
            note: it.graderNote || '',
          };
        }
        setEdits(initEdits);
      } catch (err: unknown) {
        toast((err as Error).message || 'Gagal memuat detail lembar jawaban.', 'error');
      } finally {
        setLoadingDetail(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (selectedSessionId) loadSessionDetail(selectedSessionId);
  }, [selectedSessionId, loadSessionDetail]);

  const handleRecalculate = async () => {
    if (!selectedAssessmentId) return;
    setRecalculating(true);
    try {
      const res = await apiFetch<{ recalculated: number }>(
        `/api/grading/${selectedAssessmentId}/recalculate`,
        { method: 'POST' }
      );
      toast(`Nilai otomatis dihitung ulang untuk ${res.recalculated} lembar jawaban.`, 'success');
      await loadSessions();
      if (selectedSessionId) loadSessionDetail(selectedSessionId);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menghitung ulang nilai.', 'error');
    } finally {
      setRecalculating(false);
    }
  };

  const handleSaveScores = async () => {
    if (!selectedSessionId || !detail) return;
    const payloadScores: Array<{ questionId: number; manualScore: number; graderNote: string }> =
      [];

    for (const it of detail.items) {
      const ed = edits[it.questionId];
      if (!ed) continue;
      const numScore = Number(ed.score);
      const changedManual =
        it.questionType === 'uraian' ||
        (ed.score !== '' && numScore !== (it.finalScore ?? it.autoScore)) ||
        ed.note !== (it.graderNote || '');
      if (changedManual && ed.score !== '' && !Number.isNaN(numScore)) {
        if (numScore < 0 || numScore > it.maxScore) {
          toast(
            `Skor soal no. ${it.number} harus antara 0 sampai ${it.maxScore}.`,
            'error'
          );
          return;
        }
        payloadScores.push({
          questionId: it.questionId,
          manualScore: numScore,
          graderNote: ed.note,
        });
      }
    }

    if (payloadScores.length === 0) {
      toast('Tidak ada perubahan skor untuk disimpan.', 'info');
      return;
    }

    setSavingScore(true);
    try {
      await apiFetch(`/api/grading/session/${selectedSessionId}/score`, {
        method: 'POST',
        body: JSON.stringify({ scores: payloadScores }),
      });
      toast('Skor koreksi berhasil disimpan dan nilai akhir diperbarui.', 'success');
      await loadSessions();
      await loadSessionDetail(selectedSessionId);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan koreksi.', 'error');
    } finally {
      setSavingScore(false);
    }
  };

  const currentSessIdx = sessions.findIndex((s) => s.sessionId === selectedSessionId);
  const visibleItems = useMemo(() => {
    if (!detail) return [];
    return essayOnly ? detail.items.filter((i) => i.questionType === 'uraian') : detail.items;
  }, [detail, essayOnly]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Pemeriksaan Jawaban &amp; Koreksi Uraian</h2>
          <p className="text-xs text-slate-500 mt-1">
            Soal objektif dikoreksi otomatis. Berikan skor manual dan catatan umpan balik untuk soal uraian berdasarkan rubrik.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedAssessmentId}
            onChange={(e) =>
              setSelectedAssessmentId(e.target.value ? Number(e.target.value) : '')
            }
            className="input-field text-xs min-w-[260px]"
          >
            <option value="">-- Pilih Asesmen --</option>
            {assessments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} ({a.submittedCount} terkumpul
                {a.pendingGradingCount > 0 ? ` · ${a.pendingGradingCount} perlu koreksi` : ''})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleRecalculate}
            disabled={!selectedAssessmentId || recalculating}
            className="btn-secondary text-xs"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>{recalculating ? 'Menghitung...' : 'Hitung Ulang Otomatis'}</span>
          </button>
          <button type="button" onClick={loadSessions} className="btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loadingSessions ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat daftar lembar jawaban...
        </div>
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="w-5 h-5" />}
          title="Belum ada lembar jawaban terkumpul"
          description="Lembar jawaban peserta didik akan muncul di sini setelah mereka menyelesaikan dan mengumpulkan asesmen."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Student Sessions List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[72vh]">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#0B1F3A]">
              Lembar Jawaban ({sessions.length})
            </div>
            <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
              {sessions.map((s) => {
                const active = s.sessionId === selectedSessionId;
                return (
                  <button
                    key={s.sessionId}
                    type="button"
                    onClick={() => setSelectedSessionId(s.sessionId)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0B1F3A] truncate">
                          {s.studentName}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {s.className || '-'} · {s.nis || '-'} · #{s.attemptNumber}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-bold text-[#0B1F3A] tabular-nums">
                          {s.finalScore ?? '-'}
                        </div>
                        {s.manualPendingCount && s.manualPendingCount > 0 ? (
                          <div className="text-[10px] text-amber-700 font-medium">
                            {s.manualPendingCount} uraian
                          </div>
                        ) : (
                          <StatusText status={s.resultStatus || 'graded'} />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Per-Student Grading Panel */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            {loadingDetail || !detail ? (
              <div className="p-12 text-center text-xs text-slate-500">
                Memuat detail jawaban peserta...
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#0B1F3A]">
                      {detail.student?.fullName}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {detail.student?.className || '-'} · NIS {detail.student?.nis || '-'} · Nilai
                      saat ini:{' '}
                      <strong className="font-mono text-[#0B1F3A]">
                        {detail.result?.finalScore ?? 0}
                      </strong>
                      {sessions[currentSessIdx]?.submittedAt
                        ? ` · ${formatDateTimeId(sessions[currentSessIdx].submittedAt)}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex border border-slate-300 rounded-lg bg-white p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setEssayOnly(false)}
                        className={`px-2.5 py-1 rounded font-medium ${
                          !essayOnly ? 'bg-[#0B1F3A] text-white' : 'text-slate-600'
                        }`}
                      >
                        Semua Soal
                      </button>
                      <button
                        type="button"
                        onClick={() => setEssayOnly(true)}
                        className={`px-2.5 py-1 rounded font-medium ${
                          essayOnly ? 'bg-[#0B1F3A] text-white' : 'text-slate-600'
                        }`}
                      >
                        Hanya Uraian
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={currentSessIdx <= 0}
                      onClick={() => setSelectedSessionId(sessions[currentSessIdx - 1].sessionId)}
                      className="p-1.5 border border-slate-300 rounded-lg bg-white text-slate-600 disabled:opacity-40"
                      title="Peserta sebelumnya"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={currentSessIdx >= sessions.length - 1}
                      onClick={() => setSelectedSessionId(sessions[currentSessIdx + 1].sessionId)}
                      className="p-1.5 border border-slate-300 rounded-lg bg-white text-slate-600 disabled:opacity-40"
                      title="Peserta berikutnya"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveScores}
                      disabled={savingScore}
                      className="btn-primary text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingScore ? 'Menyimpan...' : 'Simpan Koreksi'}</span>
                    </button>
                  </div>
                </div>

                <div className="p-5 space-y-5 overflow-y-auto max-h-[62vh]">
                  {visibleItems.length === 0 ? (
                    <div className="text-center py-10 text-xs text-slate-500">
                      Tidak ada soal uraian pada asesmen ini.
                    </div>
                  ) : (
                    visibleItems.map((it) => {
                      const ed = edits[it.questionId] || { score: '', note: '' };
                      const isEssay = it.questionType === 'uraian';
                      return (
                        <div
                          key={it.questionId}
                          className="pb-5 border-b border-slate-200 last:border-b-0 space-y-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="w-6 h-6 rounded bg-[#0B1F3A] text-white font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                                {it.number}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] text-slate-500">
                                  {QUESTION_TYPE_LABELS[it.questionType]} · Skor maks.{' '}
                                  <span className="font-mono">{it.maxScore}</span>
                                  {it.chapter ? ` · ${it.chapter}` : ''}
                                </div>
                                <div className="text-sm text-slate-900 mt-1 leading-relaxed">
                                  <MathText text={it.prompt} />
                                </div>
                              </div>
                            </div>
                            {!isEssay && it.isCorrect !== null && (
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                                  it.isCorrect ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {it.isCorrect ? (
                                  <CheckCircle2 className="w-4 h-4" />
                                ) : (
                                  <XCircle className="w-4 h-4" />
                                )}
                                {it.isCorrect ? 'Benar' : 'Salah/Parsial'}
                              </span>
                            )}
                          </div>

                          <div className="pl-8 space-y-2.5">
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                              <div className="text-[11px] font-semibold text-slate-500 mb-1">
                                Jawaban Peserta Didik:
                              </div>
                              <div className="text-sm text-slate-900 whitespace-pre-wrap">
                                <MathText text={formatAnswerReadable(it)} />
                              </div>
                            </div>

                            {/* Reference key or explanation */}
                            {it.questionType === 'isian_singkat' && it.correctAnswer !== null && (
                              <div className="text-[11px] text-slate-600">
                                <strong>Kunci jawaban:</strong> {String(it.correctAnswer)}
                              </div>
                            )}
                            {it.questionType === 'pg' && (
                              <div className="text-[11px] text-slate-600">
                                <strong>Kunci jawaban:</strong>{' '}
                                {it.options
                                  .filter((o) => o.isCorrect)
                                  .map((o) => `${o.label}. ${o.content}`)
                                  .join(', ') || '-'}
                              </div>
                            )}
                            {it.explanation && (
                              <div className="text-[11px] text-slate-600">
                                <strong>Pedoman / Pembahasan:</strong>{' '}
                                <MathText text={it.explanation} />
                              </div>
                            )}

                            {/* Rubrics for essay */}
                            {it.rubrics && it.rubrics.length > 0 && (
                              <div className="border border-slate-200 rounded-lg overflow-hidden">
                                <table className="w-full text-left border-collapse text-[11px]">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                      <th className="py-1.5 px-3">Kriteria Rubrik</th>
                                      <th className="py-1.5 px-3">Deskriptor</th>
                                      <th className="py-1.5 px-3 text-right">Maks. Poin</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {it.rubrics.map((rb) => (
                                      <tr key={rb.id}>
                                        <td className="py-1.5 px-3 font-medium text-slate-800">
                                          {rb.criterion}
                                        </td>
                                        <td className="py-1.5 px-3 text-slate-600">
                                          {rb.description}
                                        </td>
                                        <td className="py-1.5 px-3 text-right font-mono">
                                          {rb.maxPoints}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {/* Manual score & note inputs */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Skor (0 – {it.maxScore})
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={it.maxScore}
                                  step={0.5}
                                  value={ed.score}
                                  onChange={(e) =>
                                    setEdits((prev) => ({
                                      ...prev,
                                      [it.questionId]: { ...ed, score: e.target.value },
                                    }))
                                  }
                                  className="input-field font-mono text-xs tabular-nums"
                                />
                              </div>
                              <div className="sm:col-span-9">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Catatan / Umpan Balik Guru (Opsional)
                                </label>
                                <input
                                  type="text"
                                  value={ed.note}
                                  onChange={(e) =>
                                    setEdits((prev) => ({
                                      ...prev,
                                      [it.questionId]: { ...ed, note: e.target.value },
                                    }))
                                  }
                                  placeholder="Contoh: Langkah penyelesaian sudah tepat, kurang satuan akhir."
                                  className="input-field text-xs"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
