import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  Award,
  CheckCircle2,
  XCircle,
  BookOpen,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import {
  EmptyState,
  MathText,
  Modal,
  StatusText,
  formatDateTimeId,
  useToast,
} from '../ui/Common.tsx';
import { formatAnswerReadable } from './GradingView.tsx';
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../types/sipena.ts';

interface StaffResultRow {
  id: number;
  sessionId: number;
  assessmentId: number;
  assessmentTitle: string;
  category: string;
  subType: string;
  subjectId: number;
  subjectName: string;
  passingScore: number;
  showScoreToStudent: boolean;
  studentName: string;
  nis: string;
  classId: number | null;
  className: string | null;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  manualPendingCount: number;
  finalScore: number;
  achievementPct: number;
  isPassed: boolean;
  status: string;
  submittedAt: string | null;
}

interface StudentResultRow {
  id: number;
  sessionId: number;
  assessmentId: number;
  assessmentTitle: string;
  category: string;
  subType: string;
  subjectName: string;
  passingScore?: number;
  showScoreToStudent: boolean;
  showAnswersToStudent: boolean;
  totalQuestions: number;
  answeredCount: number;
  unansweredCount: number;
  correctCount: number | null;
  wrongCount: number | null;
  finalScore: number | null;
  achievementPct: number | null;
  isPassed: boolean | null;
  status: string;
  submittedAt: string | null;
}

interface AssessmentBrief {
  id: number;
  title: string;
  subjectName: string;
  showScoreToStudent: boolean;
  showAnswersToStudent: boolean;
  canEdit: boolean;
}

interface ReviewItem {
  questionId: number;
  prompt: string;
  questionType: QuestionType;
  answerPayload: unknown;
  isCorrect: boolean | null;
  finalScore: number | null;
  maxScore: number;
  graderNote: string | null;
  explanation: string | null;
  correctAnswer: unknown;
  options: Array<{
    id: number;
    label: string;
    content: string;
    matchTarget: string | null;
    isCorrect: boolean;
  }>;
}

export const ResultsView: React.FC = () => {
  const { user } = useAuth();
  if (user?.role === 'peserta_didik') {
    return <StudentResultsView />;
  }
  return <StaffResultsView />;
};

// ==========================================
// STUDENT RESULTS & OPTIONAL REVIEW
// ==========================================
const StudentResultsView: React.FC = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<StudentResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewData, setReviewData] = useState<{
    title: string;
    subjectName: string;
    items: ReviewItem[];
  } | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<StudentResultRow[]>('/api/cbt/results');
      setRows(res);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat hasil asesmen.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openReview = async (sessionId: number) => {
    setLoadingReview(true);
    try {
      const res = await apiFetch<{
        title: string;
        subjectName: string;
        items: ReviewItem[];
      }>(`/api/cbt/results/${sessionId}/review`);
      setReviewData(res);
    } catch (err: unknown) {
      toast((err as Error).message || 'Pembahasan belum tersedia.', 'error');
    } finally {
      setLoadingReview(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Hasil Asesmen Saya</h2>
          <p className="text-xs text-slate-500 mt-1">
            Riwayat asesmen yang telah Anda selesaikan beserta nilai yang sudah dipublikasikan guru.
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary text-xs">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Segarkan</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat hasil asesmen...
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Award className="w-5 h-5" />}
          title="Belum ada hasil asesmen"
          description="Selesaikan asesmen pada menu Pelaksanaan Asesmen untuk melihat riwayat dan nilai Anda di sini."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Asesmen</th>
                  <th className="py-3 px-4">Mata Pelajaran</th>
                  <th className="py-3 px-4">Waktu Kumpul</th>
                  <th className="py-3 px-4 text-right">B / S / K</th>
                  <th className="py-3 px-4 text-right">Nilai Akhir</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4 text-right">Pembahasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0B1F3A]">{r.assessmentTitle}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.category === 'formatif' ? 'Formatif' : 'Sumatif'} · {r.subType}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{r.subjectName}</td>
                    <td className="py-3 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTimeId(r.submittedAt)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {r.showScoreToStudent
                        ? `${r.correctCount ?? 0} / ${r.wrongCount ?? 0} / ${r.unansweredCount}`
                        : `${r.answeredCount}/${r.totalQuestions} dijawab`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-sm font-bold text-[#0B1F3A] tabular-nums">
                      {r.showScoreToStudent && r.finalScore !== null ? r.finalScore : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {r.showScoreToStudent ? (
                        <StatusText
                          status={r.isPassed ? 'tuntas' : 'belum_tuntas'}
                          label={r.isPassed ? 'Tuntas' : 'Belum Tuntas'}
                        />
                      ) : (
                        <span className="text-xs text-slate-500">Menunggu publikasi guru</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {r.showScoreToStudent && r.showAnswersToStudent ? (
                        <button
                          type="button"
                          onClick={() => openReview(r.sessionId)}
                          disabled={loadingReview}
                          className="text-xs font-medium text-[#1D4ED8] hover:underline inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Lihat</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(reviewData)}
        onClose={() => setReviewData(null)}
        title={reviewData?.title || 'Pembahasan Soal'}
        subtitle={reviewData?.subjectName}
        maxWidth="max-w-3xl"
      >
        {reviewData && (
          <div className="space-y-4 text-xs">
            {reviewData.items.map((it, idx) => (
              <div key={it.questionId} className="pb-4 border-b border-slate-200 last:border-b-0 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-[#0B1F3A]">
                    No. {idx + 1} · {QUESTION_TYPE_LABELS[it.questionType]}
                  </div>
                  <div className="font-mono text-slate-700">
                    Skor: <strong>{it.finalScore ?? 0}</strong> / {it.maxScore}
                  </div>
                </div>
                <div className="text-sm text-slate-900">
                  <MathText text={it.prompt} />
                </div>
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                  <span className="text-slate-500">Jawaban Anda: </span>
                  <span className="font-medium text-slate-900 whitespace-pre-wrap">
                    <MathText text={formatAnswerReadable(it)} />
                  </span>
                </div>
                {it.questionType === 'pg' && (
                  <div className="text-emerald-700">
                    Kunci:{' '}
                    {it.options
                      .filter((o) => o.isCorrect)
                      .map((o) => `${o.label}. ${o.content}`)
                      .join(', ')}
                  </div>
                )}
                {it.explanation && (
                  <div className="text-slate-600">
                    <strong>Pembahasan:</strong> <MathText text={it.explanation} />
                  </div>
                )}
                {it.graderNote && (
                  <div className="text-[#1D4ED8]">
                    <strong>Catatan Guru:</strong> {it.graderNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// STAFF RESULTS EXPLORER & PUBLICATION
// ==========================================
const StaffResultsView: React.FC = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<StaffResultRow[]>([]);
  const [assessments, setAssessments] = useState<AssessmentBrief[]>([]);
  const [classes, setClasses] = useState<Array<{ id: number; name: string }>>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [years, setYears] = useState<
    Array<{ id: number; name: string; semesters?: Array<{ id: number; name: string }> }>
  >([]);
  const [loading, setLoading] = useState(true);

  const [assessmentId, setAssessmentId] = useState('');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [category, setCategory] = useState('all');
  const [yearId, setYearId] = useState('');
  const [semesterId, setSemesterId] = useState('');
  const [search, setSearch] = useState('');

  const [detailModal, setDetailModal] = useState<{
    studentName: string;
    assessmentTitle: string;
    finalScore: number;
    items: ReviewItem[];
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<AssessmentBrief[]>('/api/assessments'),
      apiFetch<Array<{ id: number; name: string }>>('/api/master/classes'),
      apiFetch<Array<{ id: number; name: string }>>('/api/master/subjects'),
      apiFetch<
        Array<{ id: number; name: string; semesters?: Array<{ id: number; name: string }> }>
      >('/api/master/academic-years'),
    ])
      .then(([aRes, cRes, sRes, yRes]) => {
        setAssessments(aRes);
        setClasses(cRes);
        setSubjects(sRes);
        setYears(yRes);
      })
      .catch(() => {});
  }, []);

  const loadResults = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (assessmentId) qs.set('assessmentId', assessmentId);
      if (classId) qs.set('classId', classId);
      if (subjectId) qs.set('subjectId', subjectId);
      if (category !== 'all') qs.set('category', category);
      if (yearId) qs.set('academicYearId', yearId);
      if (semesterId) qs.set('semesterId', semesterId);
      const data = await apiFetch<StaffResultRow[]>(`/api/results?${qs.toString()}`);
      setRows(data);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat hasil asesmen.', 'error');
    } finally {
      setLoading(false);
    }
  }, [assessmentId, classId, subjectId, category, yearId, semesterId, toast]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const selectedAssessment = assessments.find((a) => String(a.id) === assessmentId);

  const togglePublish = async (
    target: AssessmentBrief,
    field: 'showScoreToStudent' | 'showAnswersToStudent'
  ) => {
    const nextVal = !target[field];
    const body =
      field === 'showScoreToStudent' && !nextVal
        ? { showScoreToStudent: false, showAnswersToStudent: false }
        : { [field]: nextVal };
    try {
      await apiFetch(`/api/assessments/${target.id}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      setAssessments((prev) =>
        prev.map((a) => (a.id === target.id ? { ...a, ...body } : a))
      );
      toast(
        field === 'showScoreToStudent'
          ? nextVal
            ? 'Nilai dipublikasikan kepada peserta didik.'
            : 'Publikasi nilai disembunyikan.'
          : nextVal
            ? 'Pembahasan soal ditampilkan kepada peserta didik.'
            : 'Pembahasan soal disembunyikan.',
        'success'
      );
      loadResults();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memperbarui publikasi.', 'error');
    }
  };

  const openBreakdown = async (row: StaffResultRow) => {
    try {
      const res = await apiFetch<{ items: ReviewItem[] }>(
        `/api/grading/session/${row.sessionId}`
      );
      setDetailModal({
        studentName: `${row.studentName} (${row.className || '-'})`,
        assessmentTitle: row.assessmentTitle,
        finalScore: row.finalScore,
        items: res.items,
      });
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat rincian jawaban.', 'error');
    }
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        (r.nis || '').toLowerCase().includes(q) ||
        r.assessmentTitle.toLowerCase().includes(q) ||
        (r.className || '').toLowerCase().includes(q)
    );
  }, [rows, search]);

  const selectedYear = years.find((y) => String(y.id) === yearId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Hasil &amp; Rekapitulasi Nilai Asesmen</h2>
          <p className="text-xs text-slate-500 mt-1">
            Telusuri nilai peserta didik lintas kelas dan mata pelajaran, serta atur publikasi nilai kepada peserta.
          </p>
        </div>
        <button type="button" onClick={loadResults} className="btn-secondary text-xs self-start">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama siswa / NIS..."
            className="input-field pl-9"
          />
        </div>
        <select
          value={assessmentId}
          onChange={(e) => setAssessmentId(e.target.value)}
          className="input-field"
        >
          <option value="">Semua Asesmen</option>
          {assessments.map((a) => (
            <option key={a.id} value={String(a.id)}>
              {a.title}
            </option>
          ))}
        </select>
        <select
          value={classId}
          onChange={(e) => setClassId(e.target.value)}
          className="input-field"
        >
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={subjectId}
          onChange={(e) => setSubjectId(e.target.value)}
          className="input-field"
        >
          <option value="">Semua Mata Pelajaran</option>
          {subjects.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="input-field"
        >
          <option value="all">Semua Kategori</option>
          <option value="formatif">Formatif</option>
          <option value="sumatif">Sumatif</option>
        </select>
        <select
          value={yearId}
          onChange={(e) => {
            setYearId(e.target.value);
            setSemesterId('');
          }}
          className="input-field"
        >
          <option value="">Semua Tahun Pelajaran</option>
          {years.map((y) => (
            <option key={y.id} value={String(y.id)}>
              {y.name}
            </option>
          ))}
        </select>
        <select
          value={semesterId}
          onChange={(e) => setSemesterId(e.target.value)}
          className="input-field"
          disabled={!selectedYear}
        >
          <option value="">Semua Semester</option>
          {(selectedYear?.semesters || []).map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {/* Publish / Unpublish quick bar when single assessment selected */}
      {selectedAssessment && selectedAssessment.canEdit && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-semibold text-[#0B1F3A]">{selectedAssessment.title}</span>
            <span className="text-slate-500"> · Pengaturan Publikasi ke Peserta Didik</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => togglePublish(selectedAssessment, 'showScoreToStudent')}
              className={
                selectedAssessment.showScoreToStudent ? 'btn-primary text-xs' : 'btn-secondary text-xs'
              }
            >
              {selectedAssessment.showScoreToStudent ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
              <span>
                {selectedAssessment.showScoreToStudent
                  ? 'Nilai Dipublikasikan'
                  : 'Publikasikan Nilai'}
              </span>
            </button>
            <button
              type="button"
              disabled={!selectedAssessment.showScoreToStudent}
              onClick={() => togglePublish(selectedAssessment, 'showAnswersToStudent')}
              className="btn-secondary text-xs disabled:opacity-40"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>
                {selectedAssessment.showAnswersToStudent
                  ? 'Sembunyikan Pembahasan'
                  : 'Tampilkan Pembahasan'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Results Table */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat hasil asesmen...
        </div>
      ) : filteredRows.length === 0 ? (
        <EmptyState
          icon={<Award className="w-5 h-5" />}
          title="Belum ada data hasil asesmen"
          description="Hasil nilai otomatis terhitung segera setelah peserta didik mengumpulkan lembar asesmen."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">NIS · Nama Peserta Didik</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Mata Pelajaran</th>
                  <th className="py-3 px-4">Asesmen</th>
                  <th className="py-3 px-4 text-right">B / S / K</th>
                  <th className="py-3 px-4 text-right">Nilai Akhir</th>
                  <th className="py-3 px-4 text-right">Capaian</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Rincian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0B1F3A]">{r.studentName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{r.nis || '-'}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                      {r.className || '-'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-700">{r.subjectName}</td>
                    <td className="py-3 px-4 max-w-[240px]">
                      <div className="truncate font-medium text-slate-800">{r.assessmentTitle}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.category === 'formatif' ? 'Formatif' : 'Sumatif'} · {r.subType}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {r.correctCount} / {r.wrongCount} / {r.unansweredCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-sm font-bold text-[#0B1F3A] tabular-nums">
                      {r.finalScore}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {r.achievementPct}%
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {r.manualPendingCount > 0 ? (
                        <StatusText status="pending_grading" label="Menunggu Uraian" />
                      ) : (
                        <StatusText
                          status={r.isPassed ? 'tuntas' : 'belum_tuntas'}
                          label={r.isPassed ? 'Tuntas' : 'Belum Tuntas'}
                        />
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openBreakdown(r)}
                        className="text-xs font-medium text-[#1D4ED8] hover:underline"
                      >
                        Rincian
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Breakdown Modal */}
      <Modal
        open={Boolean(detailModal)}
        onClose={() => setDetailModal(null)}
        title={detailModal?.studentName || 'Rincian Jawaban'}
        subtitle={
          detailModal
            ? `${detailModal.assessmentTitle} · Nilai Akhir: ${detailModal.finalScore}`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {detailModal && (
          <div className="space-y-3 text-xs">
            {detailModal.items.map((it, i) => (
              <div
                key={it.questionId}
                className="p-3 rounded-lg border border-slate-200 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0B1F3A]">
                    No. {i + 1} · {QUESTION_TYPE_LABELS[it.questionType]}
                  </span>
                  <div className="inline-flex items-center gap-2 font-mono">
                    {it.isCorrect === true && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                    {it.isCorrect === false && <XCircle className="w-3.5 h-3.5 text-red-600" />}
                    <span>
                      {it.finalScore ?? 0} / {it.maxScore}
                    </span>
                  </div>
                </div>
                <div className="text-slate-800">
                  <MathText text={it.prompt} />
                </div>
                <div className="text-slate-600 whitespace-pre-wrap">
                  <strong>Jawaban:</strong> <MathText text={formatAnswerReadable(it)} />
                </div>
                {it.graderNote && (
                  <div className="text-[#1D4ED8]">
                    <strong>Catatan:</strong> {it.graderNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};
