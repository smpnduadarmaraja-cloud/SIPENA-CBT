import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  CheckCircle2,
  Clock,
  LayoutGrid,
  X,
  Send,
  AlertTriangle,
  WifiOff,
  Save,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { AuthMedia, MathText, Modal, SchoolCrest, useToast } from '../ui/Common.tsx';
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../types/sipena.ts';

interface ExamOption {
  id: number;
  displayLabel: string;
  content: string;
}

interface ExamMedia {
  id: number;
  mediaType: string;
  fileName: string;
  mimeType: string;
  caption: string | null;
}

interface ExamQuestion {
  number: number;
  id: number;
  questionType: QuestionType;
  prompt: string;
  tableData: unknown;
  weight: number;
  isMultiStatementBS: boolean;
  options: ExamOption[];
  matchPool: string[];
  media: ExamMedia[];
}

interface SessionPayload {
  session: {
    id: number;
    attemptNumber: number;
    status: string;
    startedAt: string;
    expiresAt: string;
    lastSavedAt: string | null;
    submittedAt: string | null;
    tabSwitchCount: number;
  };
  serverTime: string;
  remainingSeconds: number;
  autosaveIntervalSeconds: number;
  warningTimeMinutes: number;
  assessment: {
    id: number;
    title: string;
    category: string;
    subType: string;
    subjectName: string;
    teacherName: string;
    durationMinutes: number;
    instructions: string;
    autoSubmitOnTimeout: boolean;
    allowLateSubmit: boolean;
    showScoreToStudent: boolean;
  };
  questions: ExamQuestion[];
  answers: Record<string, { answerPayload: unknown; isFlagged: boolean }>;
}

interface SubmitReceipt {
  submittedAt: string;
  status: string;
  showScore: boolean;
  result: {
    finalScore?: number;
    achievementPct?: number;
    totalQuestions: number;
    answeredCount: number;
    correctCount?: number;
    wrongCount?: number;
    unansweredCount: number;
    manualPendingCount?: number;
    isPassed?: boolean;
    status: string;
  };
}

function isAnswerFilled(q: ExamQuestion, payload: unknown): boolean {
  if (payload === null || payload === undefined) return false;
  if (q.questionType === 'pg') {
    const id =
      typeof payload === 'object' && 'optionId' in (payload as Record<string, unknown>)
        ? (payload as { optionId?: unknown }).optionId
        : payload;
    return id !== null && id !== undefined && id !== '';
  }
  if (q.questionType === 'pg_kompleks') {
    const arr = Array.isArray(payload)
      ? payload
      : typeof payload === 'object' && 'optionIds' in (payload as Record<string, unknown>)
        ? (payload as { optionIds?: unknown[] }).optionIds || []
        : [];
    return arr.length > 0;
  }
  if (q.questionType === 'benar_salah') {
    if (q.isMultiStatementBS) {
      const m = typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
      return Object.values(m).some((v) => v === 'benar' || v === 'salah' || typeof v === 'boolean');
    }
    const v =
      typeof payload === 'object' && 'value' in (payload as Record<string, unknown>)
        ? (payload as { value?: unknown }).value
        : payload;
    return v === 'benar' || v === 'salah' || typeof v === 'boolean';
  }
  if (q.questionType === 'menjodohkan') {
    const m =
      typeof payload === 'object' && 'pairs' in (payload as Record<string, unknown>)
        ? (payload as { pairs?: Record<string, string> }).pairs || {}
        : typeof payload === 'object'
          ? (payload as Record<string, string>)
          : {};
    return Object.values(m).some((v) => String(v || '').trim() !== '');
  }
  if (q.questionType === 'isian_singkat' || q.questionType === 'uraian') {
    const txt =
      typeof payload === 'string'
        ? payload
        : typeof payload === 'object' && 'text' in (payload as Record<string, unknown>)
          ? String((payload as { text?: string }).text || '')
          : '';
    return txt.trim().length > 0;
  }
  return false;
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

const QuestionTable: React.FC<{ data: unknown }> = ({ data }) => {
  if (!data) return null;
  let headers: string[] = [];
  let rows: string[][] = [];

  if (Array.isArray(data) && data.length > 0 && Array.isArray(data[0])) {
    headers = (data[0] as unknown[]).map((c) => String(c ?? ''));
    rows = (data.slice(1) as unknown[][]).map((r) => r.map((c) => String(c ?? '')));
  } else if (typeof data === 'object' && data !== null) {
    const obj = data as { headers?: unknown[]; rows?: unknown[][] };
    if (Array.isArray(obj.headers)) headers = obj.headers.map((c) => String(c ?? ''));
    if (Array.isArray(obj.rows)) {
      rows = obj.rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : []));
    }
  }
  if (headers.length === 0 && rows.length === 0) return null;

  return (
    <div className="my-3 overflow-x-auto">
      <table className="border-collapse border border-slate-300 text-xs bg-white min-w-[280px]">
        {headers.length > 0 && (
          <thead>
            <tr className="bg-slate-100">
              {headers.map((h, i) => (
                <th
                  key={i}
                  className="border border-slate-300 px-3 py-1.5 text-left font-semibold text-[#0B1F3A]"
                >
                  <MathText text={h} />
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => (
                <td key={ci} className="border border-slate-300 px-3 py-1.5 text-slate-800">
                  <MathText text={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const CbtExamRoom: React.FC<{
  sessionId: number;
  onExit: () => void;
}> = ({ sessionId, onExit }) => {
  const { user, school } = useAuth();
  const { toast } = useToast();

  const [data, setData] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<
    Record<number, { answerPayload: unknown; isFlagged: boolean }>
  >({});
  const dirtySetRef = useRef<Set<number>>(new Set());
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved' | 'queued'>('idle');
  const [lastSavedLabel, setLastSavedLabel] = useState<string>('');
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<SubmitReceipt | null>(null);
  const [tabWarnCount, setTabWarnCount] = useState(0);

  const idempotencyKeyRef = useRef(`cbt_${sessionId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const submittedOnceRef = useRef(false);

  // Load session
  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<SessionPayload>(`/api/cbt/sessions/${sessionId}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setRemainingSec(res.remainingSeconds);
        const mapped: Record<number, { answerPayload: unknown; isFlagged: boolean }> = {};
        for (const [qidStr, val] of Object.entries(res.answers || {})) {
          mapped[Number(qidStr)] = {
            answerPayload: val.answerPayload,
            isFlagged: Boolean(val.isFlagged),
          };
        }
        setAnswers(mapped);
        if (res.session.lastSavedAt) {
          setLastSavedLabel(
            new Date(res.session.lastSavedAt).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        }
        if (res.session.status !== 'in_progress') {
          setReceipt({
            submittedAt: res.session.submittedAt || new Date().toISOString(),
            status: res.session.status,
            showScore: false,
            result: {
              totalQuestions: res.questions.length,
              answeredCount: Object.keys(mapped).length,
              unansweredCount: Math.max(0, res.questions.length - Object.keys(mapped).length),
              status: res.session.status,
            },
          });
        }
      })
      .catch((err: unknown) => {
        if (active) setLoadError((err as Error).message || 'Gagal memuat lembar asesmen.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  // Flush dirty answers to server (with offline queuing)
  const flushDirtyAnswers = useCallback(async () => {
    if (submittedOnceRef.current) return;
    const dirtyIds = Array.from(dirtySetRef.current);
    if (dirtyIds.length === 0) return;

    if (!navigator.onLine) {
      setSavingState('queued');
      return;
    }

    const batch = dirtyIds.map((qid) => ({
      questionId: qid,
      answerPayload: answersRef.current[qid]?.answerPayload ?? null,
      isFlagged: Boolean(answersRef.current[qid]?.isFlagged),
    }));

    setSavingState('saving');
    try {
      const res = await apiFetch<{ savedAt: string }>(`/api/cbt/sessions/${sessionId}/save`, {
        method: 'POST',
        body: JSON.stringify({ answers: batch }),
      });
      for (const qid of dirtyIds) dirtySetRef.current.delete(qid);
      setSavingState('saved');
      setLastSavedLabel(
        new Date(res.savedAt).toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch {
      setSavingState('queued');
    }
  }, [sessionId]);

  // Submit handler (idempotent)
  const handleSubmit = useCallback(
    async (autoTimeout = false) => {
      if (submittedOnceRef.current || submitting) return;
      submittedOnceRef.current = true;
      setSubmitting(true);
      try {
        const dirtyIds = Array.from(dirtySetRef.current);
        const pendingBatch = dirtyIds.map((qid) => ({
          questionId: qid,
          answerPayload: answersRef.current[qid]?.answerPayload ?? null,
          isFlagged: Boolean(answersRef.current[qid]?.isFlagged),
        }));

        const res = await apiFetch<SubmitReceipt>(`/api/cbt/sessions/${sessionId}/submit`, {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: idempotencyKeyRef.current,
            autoTimeout,
            answers: pendingBatch,
          }),
        });
        dirtySetRef.current.clear();
        setSubmitModalOpen(false);
        setReceipt(res);
      } catch (err: unknown) {
        submittedOnceRef.current = false;
        toast(
          (err as Error).message || 'Gagal mengumpulkan jawaban. Periksa koneksi lalu coba lagi.',
          'error'
        );
      } finally {
        setSubmitting(false);
      }
    },
    [sessionId, submitting, toast]
  );

  // Periodic autosave
  useEffect(() => {
    if (!data || receipt) return;
    const ms = Math.max(5, data.autosaveIntervalSeconds || 15) * 1000;
    const timer = window.setInterval(() => {
      flushDirtyAnswers();
    }, ms);
    return () => window.clearInterval(timer);
  }, [data, receipt, flushDirtyAnswers]);

  // Online / Offline recovery
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      toast('Koneksi kembali tersambung. Menyimpan jawaban...', 'info');
      flushDirtyAnswers();
      apiFetch(`/api/cbt/sessions/${sessionId}/event`, {
        method: 'POST',
        body: JSON.stringify({ type: 'reconnect', detail: 'Kembali daring' }),
      }).catch(() => {});
    };
    const onOffline = () => {
      setIsOffline(true);
      setSavingState('queued');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushDirtyAnswers, sessionId, toast]);

  // Tab switch detection
  useEffect(() => {
    if (!data || receipt) return;
    const onVis = () => {
      if (document.hidden && !submittedOnceRef.current) {
        setTabWarnCount((c) => c + 1);
        apiFetch(`/api/cbt/sessions/${sessionId}/event`, {
          method: 'POST',
          body: JSON.stringify({
            type: 'tab_switch',
            detail: 'Peserta meninggalkan tab asesmen',
          }),
        }).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [data, receipt, sessionId]);

  // Countdown timer
  useEffect(() => {
    if (!data || receipt) return;
    const interval = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          if (data.assessment.autoSubmitOnTimeout && !data.assessment.allowLateSubmit) {
            handleSubmit(true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [data, receipt, handleSubmit]);

  const updateAnswer = (questionId: number, nextPayload: unknown) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        answerPayload: nextPayload,
        isFlagged: Boolean(prev[questionId]?.isFlagged),
      },
    }));
    dirtySetRef.current.add(questionId);
  };

  const toggleFlag = (questionId: number) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        answerPayload: prev[questionId]?.answerPayload ?? null,
        isFlagged: !prev[questionId]?.isFlagged,
      },
    }));
    dirtySetRef.current.add(questionId);
  };

  const goToQuestion = (nextIdx: number) => {
    if (!data) return;
    if (nextIdx < 0 || nextIdx >= data.questions.length) return;
    flushDirtyAnswers();
    setCurrentIdx(nextIdx);
    setNavDrawerOpen(false);
  };

  const counts = useMemo(() => {
    if (!data) return { answered: 0, unanswered: 0, flagged: 0 };
    let answered = 0;
    let flagged = 0;
    for (const q of data.questions) {
      const entry = answers[q.id];
      if (isAnswerFilled(q, entry?.answerPayload)) answered++;
      if (entry?.isFlagged) flagged++;
    }
    return {
      answered,
      unanswered: data.questions.length - answered,
      flagged,
    };
  }, [data, answers]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-8 py-10 text-center max-w-sm w-full">
          <div className="text-sm font-semibold text-[#0B1F3A]">Memuat Lembar Asesmen...</div>
          <div className="text-xs text-slate-500 mt-1">
            Mohon tunggu, soal dan waktu sedang disinkronkan.
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-md w-full space-y-4">
          <div className="text-sm font-bold text-red-700">Tidak dapat membuka sesi asesmen</div>
          <p className="text-xs text-slate-600">{loadError || 'Sesi tidak ditemukan.'}</p>
          <button type="button" onClick={onExit} className="btn-navy text-xs">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Daftar Asesmen</span>
          </button>
        </div>
      </div>
    );
  }

  // COMPLETION RECEIPT VIEW
  if (receipt) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-4 sm:p-6">
        <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-[#0B1F3A]">Asesmen Berhasil Dikumpulkan</h1>
            <p className="text-xs text-slate-500">
              {data.assessment.title} · {data.assessment.subjectName}
            </p>
          </div>

          <div className="border-y border-slate-200 py-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Peserta Didik</span>
              <span className="font-semibold text-slate-900">{user?.fullName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Kelas / NIS</span>
              <span className="font-mono text-slate-800">
                {user?.studentProfile?.className || '-'} · {user?.studentProfile?.nis || '-'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Waktu Pengumpulan</span>
              <span className="font-mono text-slate-800">
                {new Date(receipt.submittedAt).toLocaleString('id-ID')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Soal Terjawab</span>
              <span className="font-mono font-semibold text-slate-900">
                {receipt.result.answeredCount} / {receipt.result.totalQuestions}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Status</span>
              <span className="font-medium text-emerald-700">
                {receipt.status === 'auto_submitted'
                  ? 'Terkumpul Otomatis (Waktu Habis)'
                  : 'Terkumpul & Terkunci'}
              </span>
            </div>
          </div>

          {receipt.showScore && receipt.result.finalScore !== undefined ? (
            <div className="text-center p-5 rounded-xl bg-[#0B1F3A] text-white space-y-1">
              <div className="text-xs text-slate-300">
                {receipt.result.manualPendingCount && receipt.result.manualPendingCount > 0
                  ? 'Nilai Sementara (Menunggu Koreksi Uraian)'
                  : 'Nilai Akhir Anda'}
              </div>
              <div className="text-4xl font-bold font-mono tabular-nums text-[#FDE047]">
                {receipt.result.finalScore}
              </div>
              <div className="text-xs text-slate-300 pt-1 tabular-nums">
                Benar {receipt.result.correctCount ?? 0} · Salah {receipt.result.wrongCount ?? 0} ·
                Kosong {receipt.result.unansweredCount}
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
              Jawaban Anda telah tersimpan aman di server. Nilai akan tampil pada menu{' '}
              <strong className="text-[#0B1F3A]">Hasil Asesmen</strong> setelah dipublikasikan oleh guru pengampu.
            </div>
          )}

          <button type="button" onClick={onExit} className="btn-primary w-full justify-center py-2.5">
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  const currentQ = data.questions[currentIdx];
  const currentEntry = currentQ ? answers[currentQ.id] : undefined;
  const isWarningTime = remainingSec <= (data.warningTimeMinutes || 5) * 60 && remainingSec > 60;
  const isCriticalTime = remainingSec <= 60;

  const renderNavigatorGrid = () => (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-slate-200 flex items-center justify-between">
        <div>
          <div className="text-xs font-bold text-[#0B1F3A]">Navigasi Soal</div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {counts.answered} terjawab · {counts.unanswered} belum · {counts.flagged} ditandai
          </div>
        </div>
        <button
          type="button"
          onClick={() => setNavDrawerOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-slate-700"
          aria-label="Tutup navigasi"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 overflow-y-auto flex-1">
        <div className="grid grid-cols-5 gap-2">
          {data.questions.map((q, idx) => {
            const entry = answers[q.id];
            const filled = isAnswerFilled(q, entry?.answerPayload);
            const flagged = Boolean(entry?.isFlagged);
            const isActive = idx === currentIdx;

            let cls = 'bg-white border-slate-300 text-slate-700 hover:border-slate-400';
            if (flagged) {
              cls = 'bg-amber-50 border-amber-400 text-amber-900 font-semibold';
            } else if (filled) {
              cls = 'bg-[#1D4ED8] border-[#1D4ED8] text-white font-semibold';
            }
            if (isActive) {
              cls += ' ring-2 ring-[#0B1F3A] ring-offset-1';
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => goToQuestion(idx)}
                className={`relative h-10 rounded-lg border text-xs font-mono tabular-nums transition-all ${cls}`}
              >
                {q.number}
                {flagged && (
                  <span
                    className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-500"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-600">
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded bg-[#1D4ED8] inline-block" />
            <span>Sudah dijawab</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded bg-amber-50 border border-amber-400 inline-block" />
            <span>Ditandai untuk ditinjau</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded bg-white border border-slate-300 inline-block" />
            <span>Belum dijawab</span>
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-slate-200 bg-slate-50/70">
        <button
          type="button"
          onClick={() => {
            flushDirtyAnswers();
            setSubmitModalOpen(true);
          }}
          className="btn-navy w-full justify-center py-2.5 text-xs"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Selesai dan Kumpulkan</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9FC] text-[#0F172A] select-none">
      {/* Sticky Top Exam Header */}
      <header className="sticky top-0 z-30 bg-[#0B1F3A] text-white border-b border-white/10 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <SchoolCrest school={school} sizeClass="w-8 h-8" />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">{data.assessment.title}</div>
            <div className="text-[11px] text-slate-300 truncate">
              {user?.fullName}
              {user?.studentProfile?.className ? ` · ${user.studentProfile.className}` : ''}
              {` · ${data.assessment.subjectName}`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Save indicator */}
          <button
            type="button"
            onClick={flushDirtyAnswers}
            className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-slate-300 hover:text-white"
            title="Simpan jawaban sementara sekarang"
          >
            {isOffline ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-amber-300">Luring (antre)</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {savingState === 'saving'
                    ? 'Menyimpan...'
                    : savingState === 'queued'
                      ? 'Menunggu simpan'
                      : lastSavedLabel
                        ? `Tersimpan ${lastSavedLabel}`
                        : 'Simpan'}
                </span>
              </>
            )}
          </button>

          {/* Countdown Timer */}
          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono text-sm font-bold tabular-nums border ${
              isCriticalTime
                ? 'bg-red-600 border-red-400 text-white'
                : isWarningTime
                  ? 'bg-amber-500 border-amber-300 text-[#0B1F3A]'
                  : 'bg-[#132E52] border-white/15 text-[#FDE047]'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>{formatCountdown(remainingSec)}</span>
          </div>

          <button
            type="button"
            onClick={() => setNavDrawerOpen(true)}
            className="lg:hidden p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
            aria-label="Buka daftar nomor soal"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Warning Banners (Time / Offline / Tab Switch) */}
      {(isWarningTime || isCriticalTime || isOffline || tabWarnCount > 0) && (
        <div className="no-print">
          {isOffline && (
            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-center gap-2">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                Koneksi internet terputus. Tetap lanjutkan pengerjaan — jawaban akan disinkronkan otomatis begitu koneksi kembali.
              </span>
            </div>
          )}
          {(isWarningTime || isCriticalTime) && (
            <div
              className={`border-b px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 ${
                isCriticalTime
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isCriticalTime
                  ? 'Perhatian: Sisa waktu kurang dari 1 menit! Segera periksa dan kumpulkan jawaban Anda.'
                  : `Sisa waktu kurang dari ${data.warningTimeMinutes} menit.`}
              </span>
            </div>
          )}
          {tabWarnCount > 0 && (
            <div className="bg-slate-100 border-b border-slate-200 px-4 py-1.5 text-[11px] text-slate-600 text-center">
              Perpindahan tab tercatat ({tabWarnCount}x). Harap tetap berada pada halaman asesmen selama ujian berlangsung.
            </div>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        {/* Question Canvas */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 flex flex-col">
          {currentQ && (
            <div className="bg-white border border-slate-200 rounded-xl flex-1 flex flex-col">
              {/* Question Header */}
              <div className="px-5 sm:px-7 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg bg-[#0B1F3A] text-white font-mono text-sm font-bold flex items-center justify-center">
                    {currentQ.number}
                  </span>
                  <div className="text-xs">
                    <div className="font-semibold text-[#0B1F3A]">
                      Soal {currentQ.number} dari {data.questions.length}
                    </div>
                    <div className="text-slate-500">
                      {QUESTION_TYPE_LABELS[currentQ.questionType]} · Bobot {currentQ.weight}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => toggleFlag(currentQ.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    currentEntry?.isFlagged
                      ? 'bg-amber-50 border-amber-400 text-amber-900'
                      : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>
                    {currentEntry?.isFlagged
                      ? 'Ditandai untuk ditinjau'
                      : 'Tandai untuk ditinjau'}
                  </span>
                </button>
              </div>

              {/* Question Body */}
              <div className="p-5 sm:p-7 flex-1 space-y-5 select-text">
                {/* Media attachments */}
                {currentQ.media && currentQ.media.length > 0 && (
                  <div className="space-y-3">
                    {currentQ.media.map((m) => (
                      <AuthMedia
                        key={m.id}
                        mediaId={m.id}
                        mediaType={m.mediaType}
                        fileName={m.fileName}
                        caption={m.caption}
                      />
                    ))}
                  </div>
                )}

                {/* Prompt */}
                <div className="text-[15px] leading-relaxed text-slate-900">
                  <MathText text={currentQ.prompt} />
                </div>

                {/* Optional embedded table */}
                <QuestionTable data={currentQ.tableData} />

                {/* Dynamic Answer Input by Question Type */}
                <div className="pt-2">
                  {/* 1. PILIHAN GANDA */}
                  {currentQ.questionType === 'pg' && (
                    <div className="space-y-2.5">
                      {currentQ.options.map((opt) => {
                        const selectedId =
                          typeof currentEntry?.answerPayload === 'object' &&
                          currentEntry.answerPayload !== null &&
                          'optionId' in (currentEntry.answerPayload as Record<string, unknown>)
                            ? Number(
                                (currentEntry.answerPayload as { optionId: number }).optionId
                              )
                            : Number(currentEntry?.answerPayload);
                        const checked = selectedId === opt.id;
                        return (
                          <label
                            key={opt.id}
                            className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                              checked
                                ? 'border-[#1D4ED8] bg-blue-50/50'
                                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`q_${currentQ.id}`}
                              checked={checked}
                              onChange={() => updateAnswer(currentQ.id, { optionId: opt.id })}
                              className="sr-only"
                            />
                            <span
                              className={`w-7 h-7 rounded-md font-mono text-xs font-bold flex items-center justify-center shrink-0 border ${
                                checked
                                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                                  : 'bg-slate-50 border-slate-300 text-slate-700'
                              }`}
                            >
                              {opt.displayLabel}
                            </span>
                            <span className="text-sm text-slate-800 leading-relaxed pt-0.5">
                              <MathText text={opt.content} />
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* 2. PILIHAN GANDA KOMPLEKS */}
                  {currentQ.questionType === 'pg_kompleks' && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-500 mb-2">
                        Pilih satu atau lebih jawaban yang benar.
                      </p>
                      {currentQ.options.map((opt) => {
                        const rawArr = Array.isArray(currentEntry?.answerPayload)
                          ? currentEntry.answerPayload
                          : typeof currentEntry?.answerPayload === 'object' &&
                              currentEntry.answerPayload !== null &&
                              'optionIds' in
                                (currentEntry.answerPayload as Record<string, unknown>)
                            ? (currentEntry.answerPayload as { optionIds?: number[] }).optionIds ||
                              []
                            : [];
                        const selected = rawArr.map(Number);
                        const checked = selected.includes(opt.id);
                        return (
                          <label
                            key={opt.id}
                            className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                              checked
                                ? 'border-[#1D4ED8] bg-blue-50/50'
                                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? selected.filter((id) => id !== opt.id)
                                  : [...selected, opt.id];
                                updateAnswer(currentQ.id, { optionIds: next });
                              }}
                              className="mt-1.5"
                            />
                            <span className="font-mono text-xs font-bold text-[#0B1F3A] pt-1">
                              {opt.displayLabel}.
                            </span>
                            <span className="text-sm text-slate-800 leading-relaxed pt-0.5">
                              <MathText text={opt.content} />
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* 3. BENAR - SALAH (MULTI-STATEMENT) */}
                  {currentQ.questionType === 'benar_salah' && currentQ.isMultiStatementBS && (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                            <th className="py-2.5 px-4">Pernyataan</th>
                            <th className="py-2.5 px-4 text-center w-24">Benar</th>
                            <th className="py-2.5 px-4 text-center w-24">Salah</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {currentQ.options.map((opt) => {
                            const map =
                              typeof currentEntry?.answerPayload === 'object' &&
                              currentEntry.answerPayload !== null
                                ? (currentEntry.answerPayload as Record<string, string>)
                                : {};
                            const val = map[String(opt.id)];
                            return (
                              <tr key={opt.id}>
                                <td className="py-3 px-4 text-slate-800">
                                  <MathText text={opt.content} />
                                </td>
                                <td className="py-3 px-4 text-center">
                                  <input
                                    type="radio"
                                    name={`bs_${currentQ.id}_${opt.id}`}
                                    checked={val === 'benar'}
                                    onChange={() =>
                                      updateAnswer(currentQ.id, {
                                        ...map,
                                        [String(opt.id)]: 'benar',
                                      })
                                    }
                                    className="w-4 h-4 accent-[#1D4ED8] cursor-pointer"
                                  />
                                </td>
                                <td className="py-3 px-4 text-center">
                                  <input
                                    type="radio"
                                    name={`bs_${currentQ.id}_${opt.id}`}
                                    checked={val === 'salah'}
                                    onChange={() =>
                                      updateAnswer(currentQ.id, {
                                        ...map,
                                        [String(opt.id)]: 'salah',
                                      })
                                    }
                                    className="w-4 h-4 accent-[#1D4ED8] cursor-pointer"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* 3b. BENAR - SALAH (SINGLE STATEMENT) */}
                  {currentQ.questionType === 'benar_salah' && !currentQ.isMultiStatementBS && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                      {(['benar', 'salah'] as const).map((choice) => {
                        const cur =
                          typeof currentEntry?.answerPayload === 'object' &&
                          currentEntry.answerPayload !== null &&
                          'value' in (currentEntry.answerPayload as Record<string, unknown>)
                            ? (currentEntry.answerPayload as { value: string }).value
                            : currentEntry?.answerPayload;
                        const checked = String(cur || '').toLowerCase() === choice;
                        return (
                          <button
                            key={choice}
                            type="button"
                            onClick={() => updateAnswer(currentQ.id, { value: choice })}
                            className={`py-3.5 px-5 rounded-lg border text-sm font-semibold capitalize transition-colors ${
                              checked
                                ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {choice === 'benar' ? 'Benar' : 'Salah'}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* 4. MENJODOHKAN */}
                  {currentQ.questionType === 'menjodohkan' && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-500">
                        Pasangkan setiap pernyataan di sisi kiri dengan jawaban yang sesuai di sisi kanan.
                      </p>
                      {currentQ.options.map((opt, idx) => {
                        const pairs =
                          typeof currentEntry?.answerPayload === 'object' &&
                          currentEntry.answerPayload !== null &&
                          'pairs' in (currentEntry.answerPayload as Record<string, unknown>)
                            ? (currentEntry.answerPayload as { pairs?: Record<string, string> })
                                .pairs || {}
                            : {};
                        const chosen = pairs[String(opt.id)] || '';
                        return (
                          <div
                            key={opt.id}
                            className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-3 rounded-lg border border-slate-200 bg-slate-50/40"
                          >
                            <div className="md:col-span-6 text-sm text-slate-800 flex items-start gap-2">
                              <span className="font-mono text-xs font-bold text-[#0B1F3A] mt-0.5">
                                {idx + 1}.
                              </span>
                              <MathText text={opt.content} />
                            </div>
                            <div className="md:col-span-6">
                              <select
                                value={chosen}
                                onChange={(e) =>
                                  updateAnswer(currentQ.id, {
                                    pairs: { ...pairs, [String(opt.id)]: e.target.value },
                                  })
                                }
                                className="input-field text-sm bg-white"
                              >
                                <option value="">-- Pilih pasangan jawaban --</option>
                                {currentQ.matchPool.map((target, tIdx) => (
                                  <option key={tIdx} value={target}>
                                    {target}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 5. ISIAN SINGKAT */}
                  {currentQ.questionType === 'isian_singkat' && (
                    <div className="max-w-lg">
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Tuliskan jawaban singkat Anda:
                      </label>
                      <input
                        type="text"
                        value={
                          typeof currentEntry?.answerPayload === 'string'
                            ? currentEntry.answerPayload
                            : typeof currentEntry?.answerPayload === 'object' &&
                                currentEntry.answerPayload !== null &&
                                'text' in (currentEntry.answerPayload as Record<string, unknown>)
                              ? String((currentEntry.answerPayload as { text?: string }).text || '')
                              : ''
                        }
                        onChange={(e) => updateAnswer(currentQ.id, e.target.value)}
                        placeholder="Ketik jawaban singkat..."
                        className="input-field text-sm py-2.5"
                      />
                    </div>
                  )}

                  {/* 6. URAIAN / ESSAY */}
                  {currentQ.questionType === 'uraian' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Tuliskan uraian jawaban Anda dengan jelas dan lengkap:
                      </label>
                      <textarea
                        rows={7}
                        value={
                          typeof currentEntry?.answerPayload === 'string'
                            ? currentEntry.answerPayload
                            : typeof currentEntry?.answerPayload === 'object' &&
                                currentEntry.answerPayload !== null &&
                                'text' in (currentEntry.answerPayload as Record<string, unknown>)
                              ? String((currentEntry.answerPayload as { text?: string }).text || '')
                              : ''
                        }
                        onChange={(e) => updateAnswer(currentQ.id, e.target.value)}
                        placeholder="Ketik jawaban uraian Anda di sini..."
                        className="input-field text-sm leading-relaxed"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Navigation Controls */}
              <div className="px-5 sm:px-7 py-4 border-t border-slate-200 bg-slate-50/70 rounded-b-xl flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => goToQuestion(currentIdx - 1)}
                  disabled={currentIdx === 0}
                  className="btn-secondary text-xs disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Sebelumnya</span>
                </button>

                <button
                  type="button"
                  onClick={flushDirtyAnswers}
                  className="text-xs text-slate-500 hover:text-[#0B1F3A] hidden sm:inline-flex items-center gap-1"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Sementara</span>
                </button>

                {currentIdx < data.questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => goToQuestion(currentIdx + 1)}
                    className="btn-primary text-xs"
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      flushDirtyAnswers();
                      setSubmitModalOpen(true);
                    }}
                    className="btn-navy text-xs"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Selesai &amp; Kumpulkan</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </main>

        {/* Desktop Right Navigator Sidebar */}
        <aside className="hidden lg:block w-72 shrink-0 bg-white border-l border-slate-200 sticky top-16 h-[calc(100vh-4rem)]">
          {renderNavigatorGrid()}
        </aside>
      </div>

      {/* Mobile Navigator Drawer */}
      {navDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex justify-end bg-slate-950/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNavDrawerOpen(false);
          }}
        >
          <aside className="w-80 max-w-[88vw] h-full bg-white shadow-2xl">
            {renderNavigatorGrid()}
          </aside>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      <Modal
        open={submitModalOpen}
        onClose={() => !submitting && setSubmitModalOpen(false)}
        title="Konfirmasi Pengumpulan Asesmen"
        maxWidth="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSubmitModalOpen(false)}
              disabled={submitting}
              className="btn-secondary text-xs"
            >
              Periksa Kembali
            </button>
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              disabled={submitting}
              className="btn-primary text-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Mengumpulkan...' : 'Ya, Kumpulkan Sekarang'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
              <div className="text-lg font-bold font-mono text-[#1D4ED8]">{counts.answered}</div>
              <div className="text-slate-600 mt-0.5">Terjawab</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-lg font-bold font-mono text-slate-700">{counts.unanswered}</div>
              <div className="text-slate-600 mt-0.5">Kosong</div>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <div className="text-lg font-bold font-mono text-amber-800">{counts.flagged}</div>
              <div className="text-slate-600 mt-0.5">Ditandai</div>
            </div>
          </div>

          {(counts.unanswered > 0 || counts.flagged > 0) && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
              Masih terdapat{' '}
              {counts.unanswered > 0 ? `${counts.unanswered} soal belum dijawab` : ''}
              {counts.unanswered > 0 && counts.flagged > 0 ? ' dan ' : ''}
              {counts.flagged > 0 ? `${counts.flagged} soal ditandai untuk ditinjau` : ''}.
            </div>
          )}

          <p className="text-slate-600 leading-relaxed">
            Setelah dikumpulkan, lembar jawaban Anda akan terkunci dan tidak dapat diubah lagi. Pastikan seluruh jawaban sudah sesuai.
          </p>
        </div>
      </Modal>
    </div>
  );
};
