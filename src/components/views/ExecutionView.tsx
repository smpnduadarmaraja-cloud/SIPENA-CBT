import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Copy,
  RotateCcw,
  StopCircle,
  Play,
  KeyRound,
  Clock,
  BookOpen,
  Search,
  MonitorPlay,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  StatusText,
  formatDateTimeId,
  useToast,
} from '../ui/Common.tsx';

// --- STAFF MONITORING TYPES ---
interface AssessmentOption {
  id: number;
  title: string;
  subjectName: string;
  gradeLevel: string;
  status: string;
  canEdit: boolean;
}

interface MonitoringParticipant {
  participantId: number;
  studentId: number;
  studentName: string;
  nis: string;
  nisn: string;
  className: string | null;
  username: string;
  status: string;
  roomName: string | null;
  sessionName: string | null;
  extraAttempts: number;
  attendanceStatus: string;
  sessionId: number | null;
  attemptNumber: number;
  totalAttemptsUsed: number;
  sessionStatus: string;
  startedAt: string | null;
  lastSavedAt: string | null;
  submittedAt: string | null;
  expiresAt: string | null;
  tabSwitchCount: number;
  answeredCount: number;
  finalScore: number | null;
}

interface MonitoringResponse {
  assessment: {
    id: number;
    title: string;
    category: string;
    subType: string;
    gradeLevel: string;
    durationMinutes: number;
    token: string;
    requireToken: boolean;
    maxAttempts: number;
    status: string;
    questionCount: number;
    startTime: string | null;
    endTime: string | null;
    subjectName: string;
  };
  summary: {
    total: number;
    notStarted: number;
    inProgress: number;
    submitted: number;
  };
  participants: MonitoringParticipant[];
}

// --- STUDENT CBT LIST TYPES ---
interface StudentAssessmentRow {
  assessmentId: number;
  participantStatus: string;
  roomName: string | null;
  sessionName: string | null;
  title: string;
  category: string;
  subType: string;
  subjectName: string;
  gradeLevel: string;
  teacherName: string;
  topics: string;
  instructions: string;
  questionCount: number;
  durationMinutes: number;
  startTime: string | null;
  endTime: string | null;
  requireToken: boolean;
  maxAttempts: number;
  activeSessionId: number | null;
  usedAttempts: number;
  allowedAttempts: number;
  canStart: boolean;
  isBeforeStart: boolean;
  isAfterEnd: boolean;
  latestSubmittedAt: string | null;
  status: string;
  publishedResult: {
    finalScore: number;
    isPassed: boolean;
  } | null;
}

export const ExecutionView: React.FC<{
  initialAssessmentId?: number | null;
  onStartSession: (sessionId: number) => void;
}> = ({ initialAssessmentId, onStartSession }) => {
  const { user } = useAuth();
  const isStudent = user?.role === 'peserta_didik';

  if (isStudent) {
    return <StudentExecutionLobby onStartSession={onStartSession} />;
  }
  return <StaffMonitoringBoard initialAssessmentId={initialAssessmentId} />;
};

// ==========================================
// STUDENT LOBBY & PRE-EXAM CONFIRMATION
// ==========================================
const StudentExecutionLobby: React.FC<{
  onStartSession: (sessionId: number) => void;
}> = ({ onStartSession }) => {
  const { toast } = useToast();
  const [list, setList] = useState<StudentAssessmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmItem, setConfirmItem] = useState<StudentAssessmentRow | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [starting, setStarting] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<StudentAssessmentRow[]>('/api/cbt/assessments');
      setList(data);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat daftar asesmen.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const handleStart = async () => {
    if (!confirmItem) return;
    if (confirmItem.requireToken && !confirmItem.activeSessionId && !tokenInput.trim()) {
      toast('Masukkan token asesmen dari guru atau pengawas.', 'error');
      return;
    }
    setStarting(true);
    try {
      const res = await apiFetch<{ sessionId: number; resumed: boolean }>(
        `/api/cbt/assessments/${confirmItem.assessmentId}/start`,
        {
          method: 'POST',
          body: JSON.stringify({ token: tokenInput.trim().toUpperCase() }),
        }
      );
      setConfirmItem(null);
      setTokenInput('');
      onStartSession(res.sessionId);
    } catch (err: unknown) {
      toast((err as Error).message || 'Tidak dapat memulai asesmen.', 'error');
      loadList();
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Pelaksanaan Asesmen CBT</h2>
          <p className="text-xs text-slate-500 mt-1">
            Pilih asesmen yang tersedia untuk mulai atau melanjutkan pengerjaan.
          </p>
        </div>
        <button type="button" onClick={loadList} className="btn-secondary text-xs self-start">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Muat Ulang</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat daftar asesmen...
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={<MonitorPlay className="w-5 h-5" />}
          title="Belum ada asesmen tersedia"
          description="Saat guru mempublikasikan asesmen untuk kelas atau akun Anda, daftar asesmen akan otomatis tampil di sini."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {list.map((item) => {
            const isResume = Boolean(item.activeSessionId);
            const isFinished =
              !isResume &&
              item.participantStatus === 'submitted' &&
              item.usedAttempts >= item.allowedAttempts;

            return (
              <div
                key={item.assessmentId}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">
                      {item.category === 'formatif' ? 'Formatif' : 'Sumatif'} · {item.subType}
                    </span>
                    <StatusText
                      status={
                        isResume
                          ? 'in_progress'
                          : isFinished
                            ? 'submitted'
                            : item.isBeforeStart
                              ? 'draft'
                              : item.isAfterEnd
                                ? 'completed'
                                : 'published'
                      }
                      label={
                        isResume
                          ? 'Sedang Berlangsung'
                          : isFinished
                            ? 'Selesai Dikerjakan'
                            : item.isBeforeStart
                              ? 'Belum Dimulai'
                              : item.isAfterEnd
                                ? 'Jadwal Berakhir'
                                : 'Tersedia'
                      }
                    />
                  </div>

                  <h3 className="text-base font-bold text-[#0B1F3A] leading-snug">
                    {item.title}
                  </h3>
                  <div className="text-xs text-slate-600">
                    {item.subjectName} · Guru: {item.teacherName}
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 border-t border-slate-100 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                      {item.questionCount} soal
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {item.durationMinutes} menit
                    </span>
                    {item.requireToken && (
                      <span className="inline-flex items-center gap-1 text-[#0B1F3A] font-medium">
                        <KeyRound className="w-3.5 h-3.5 text-[#C9971A]" />
                        Perlu Token
                      </span>
                    )}
                    <span>
                      Percobaan: {item.usedAttempts}/{item.allowedAttempts}
                    </span>
                  </div>

                  {(item.startTime || item.endTime) && (
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Jadwal: {item.startTime ? formatDateTimeId(item.startTime) : 'Sekarang'} s.d.{' '}
                      {item.endTime ? formatDateTimeId(item.endTime) : 'Fleksibel'}
                    </div>
                  )}
                  {(item.roomName || item.sessionName) && (
                    <div className="text-[11px] text-slate-500">
                      {item.roomName || '-'} · {item.sessionName || '-'}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  {item.publishedResult ? (
                    <div className="text-xs">
                      <span className="text-slate-500">Nilai: </span>
                      <span className="font-mono font-bold text-[#0B1F3A] text-sm">
                        {item.publishedResult.finalScore}
                      </span>
                    </div>
                  ) : item.latestSubmittedAt ? (
                    <div className="text-[11px] text-slate-500">
                      Terkumpul {formatDateTimeId(item.latestSubmittedAt)}
                    </div>
                  ) : (
                    <div />
                  )}

                  {item.canStart ? (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmItem(item);
                        setTokenInput('');
                      }}
                      className={isResume ? 'btn-navy text-xs' : 'btn-primary text-xs'}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isResume ? 'Lanjutkan Asesmen' : 'Kerjakan'}</span>
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400 font-medium">
                      {isFinished
                        ? 'Terkunci'
                        : item.isBeforeStart
                          ? 'Menunggu Jadwal'
                          : 'Ditutup'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pre-Exam Confirmation Modal */}
      <Modal
        open={Boolean(confirmItem)}
        onClose={() => setConfirmItem(null)}
        title="Konfirmasi Mulai Asesmen"
        subtitle="Pastikan data asesmen dan petunjuk di bawah sudah Anda baca dengan saksama."
        maxWidth="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmItem(null)}
              className="btn-secondary text-xs"
              disabled={starting}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleStart}
              disabled={starting}
              className="btn-primary text-xs px-5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {starting
                  ? 'Membuka Lembar...'
                  : confirmItem?.activeSessionId
                    ? 'LANJUTKAN ASESMEN'
                    : 'MULAI ASESMEN'}
              </span>
            </button>
          </>
        }
      >
        {confirmItem && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div>
                <div className="text-slate-500">Nama Asesmen</div>
                <div className="text-sm font-bold text-[#0B1F3A] mt-0.5">{confirmItem.title}</div>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="text-slate-500">Mata Pelajaran</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {confirmItem.subjectName}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Guru Pengampu</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {confirmItem.teacherName}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Jumlah Soal</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">
                    {confirmItem.questionCount} butir
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Durasi Pengerjaan</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">
                    {confirmItem.durationMinutes} menit
                  </div>
                </div>
              </div>
              {(confirmItem.startTime || confirmItem.endTime) && (
                <div className="pt-1 border-t border-slate-200 text-slate-600 tabular-nums">
                  Waktu Akses: {confirmItem.startTime ? formatDateTimeId(confirmItem.startTime) : 'Sekarang'} –{' '}
                  {confirmItem.endTime ? formatDateTimeId(confirmItem.endTime) : 'Fleksibel'}
                </div>
              )}
            </div>

            {confirmItem.instructions && (
              <div>
                <div className="font-semibold text-[#0B1F3A] mb-1">Petunjuk Pengerjaan</div>
                <div className="p-3 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-wrap leading-relaxed bg-white">
                  {confirmItem.instructions}
                </div>
              </div>
            )}

            {confirmItem.activeSessionId ? (
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-[#0B1F3A]">
                Anda memiliki sesi pengerjaan yang masih aktif. Jawaban yang sebelumnya sudah disimpan akan dimuat kembali dan waktu terus berjalan sesuai sisa waktu Anda.
              </div>
            ) : (
              confirmItem.requireToken && (
                <div>
                  <label className="block font-semibold text-[#0B1F3A] mb-1">
                    Masukkan Token Asesmen <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                    placeholder="CONTOH: AB12CD"
                    maxLength={12}
                    className="input-field font-mono text-base uppercase tracking-widest text-center"
                    autoFocus
                  />
                </div>
              )
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// STAFF LIVE MONITORING & PROCTORING
// ==========================================
const StaffMonitoringBoard: React.FC<{ initialAssessmentId?: number | null }> = ({
  initialAssessmentId,
}) => {
  const { toast } = useToast();
  const [options, setOptions] = useState<AssessmentOption[]>([]);
  const [selectedId, setSelectedId] = useState<number | ''>(initialAssessmentId || '');
  const [data, setData] = useState<MonitoringResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Reset / Re-access modal
  const [resetTarget, setResetTarget] = useState<MonitoringParticipant | null>(null);
  const [resetMode, setResetMode] = useState<'resume_extend' | 'new_attempt'>('resume_extend');
  const [extraMinutes, setExtraMinutes] = useState(15);
  const [resetting, setResetting] = useState(false);

  // Force submit confirm
  const [forceTarget, setForceTarget] = useState<MonitoringParticipant | null>(null);
  const [forcing, setForcing] = useState(false);

  useEffect(() => {
    apiFetch<AssessmentOption[]>('/api/assessments')
      .then((rows) => {
        setOptions(rows);
        if (initialAssessmentId && rows.some((r) => r.id === initialAssessmentId)) {
          setSelectedId(initialAssessmentId);
        } else if (!selectedId && rows.length > 0) {
          const active = rows.find((r) => r.status === 'ongoing' || r.status === 'published');
          setSelectedId((active || rows[0]).id);
        } else if (rows.length === 0) {
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        toast((err as Error).message || 'Gagal memuat daftar asesmen.', 'error');
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAssessmentId]);

  const loadMonitoring = useCallback(async () => {
    if (!selectedId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<MonitoringResponse>(`/api/assessments/${selectedId}/monitoring`);
      setData(res);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat monitoring.', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedId, toast]);

  useEffect(() => {
    loadMonitoring();
  }, [loadMonitoring]);

  const handleRegenerateToken = async () => {
    if (!selectedId) return;
    try {
      const res = await apiFetch<{ token: string }>(`/api/assessments/${selectedId}/token`, {
        method: 'POST',
      });
      toast(`Token baru dibuat: ${res.token}`, 'success');
      loadMonitoring();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal membuat ulang token.', 'error');
    }
  };

  const handleAttendance = async (studentId: number, attendanceStatus: string) => {
    if (!selectedId) return;
    try {
      await apiFetch(`/api/assessments/${selectedId}/participants/${studentId}/attendance`, {
        method: 'PATCH',
        body: JSON.stringify({ attendanceStatus }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.studentId === studentId ? { ...p, attendanceStatus } : p
              ),
            }
          : prev
      );
      toast('Status kehadiran diperbarui.', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memperbarui kehadiran.', 'error');
    }
  };

  const handleReset = async () => {
    if (!selectedId || !resetTarget) return;
    setResetting(true);
    try {
      await apiFetch(
        `/api/assessments/${selectedId}/participants/${resetTarget.studentId}/reset`,
        {
          method: 'POST',
          body: JSON.stringify({ mode: resetMode, extraMinutes: Number(extraMinutes) || 15 }),
        }
      );
      toast(`Akses ulang berhasil diberikan untuk ${resetTarget.studentName}.`, 'success');
      setResetTarget(null);
      loadMonitoring();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memberikan akses ulang.', 'error');
    } finally {
      setResetting(false);
    }
  };

  const handleForceSubmit = async () => {
    if (!selectedId || !forceTarget) return;
    setForcing(true);
    try {
      await apiFetch(
        `/api/assessments/${selectedId}/participants/${forceTarget.studentId}/force-submit`,
        { method: 'POST' }
      );
      toast(`Sesi ${forceTarget.studentName} telah dikumpulkan dan dinilai.`, 'success');
      setForceTarget(null);
      loadMonitoring();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengakhiri sesi.', 'error');
    } finally {
      setForcing(false);
    }
  };

  const filteredParticipants = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.participants.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (
        q &&
        !p.studentName.toLowerCase().includes(q) &&
        !(p.nis || '').toLowerCase().includes(q) &&
        !(p.className || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, search, statusFilter]);

  const currentOpt = options.find((o) => o.id === selectedId);
  const canManage = Boolean(currentOpt?.canEdit);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Monitoring Pelaksanaan CBT</h2>
          <p className="text-xs text-slate-500 mt-1">
            Pantau kehadiran, progres pengerjaan, token ujian, reset akses ulang, dan pengumpulan paksa peserta.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value ? Number(e.target.value) : '')}
            className="input-field text-xs min-w-[260px]"
          >
            <option value="">-- Pilih Asesmen --</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title} ({o.subjectName} · {o.gradeLevel})
              </option>
            ))}
          </select>
          <button type="button" onClick={loadMonitoring} className="btn-secondary text-xs shrink-0">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {options.length === 0 && !loading ? (
        <EmptyState
          icon={<MonitorPlay className="w-5 h-5" />}
          title="Belum ada asesmen untuk dipantau"
          description="Buat dan publikasikan asesmen terlebih dahulu melalui menu Buat Asesmen."
        />
      ) : loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat data monitoring...
        </div>
      ) : data ? (
        <>
          {/* Summary + Token Row */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="bg-[#0B1F3A] text-white rounded-xl p-4 lg:col-span-1 flex flex-col justify-between">
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span>Token Ujian</span>
                <span className="text-[#FDE047]">
                  {data.assessment.requireToken ? 'Wajib' : 'Opsional'}
                </span>
              </div>
              <div className="font-mono text-2xl font-bold tracking-widest text-white my-2">
                {data.assessment.token || '------'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(data.assessment.token || '');
                    toast('Token disalin.', 'success');
                  }}
                  className="text-[11px] text-slate-200 hover:text-white inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Salin
                </button>
                {canManage && (
                  <button
                    type="button"
                    onClick={handleRegenerateToken}
                    className="text-[11px] text-[#FDE047] hover:underline inline-flex items-center gap-1 ml-auto"
                  >
                    <RefreshCw className="w-3 h-3" /> Acak Baru
                  </button>
                )}
              </div>
            </div>

            {[
              { label: 'Total Peserta', value: data.summary.total, color: 'text-[#0B1F3A]' },
              { label: 'Belum Mulai', value: data.summary.notStarted, color: 'text-slate-600' },
              {
                label: 'Sedang Mengerjakan',
                value: data.summary.inProgress,
                color: 'text-amber-700',
              },
              {
                label: 'Sudah Mengumpulkan',
                value: data.summary.submitted,
                color: 'text-emerald-700',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between"
              >
                <div className="text-xs text-slate-500">{kpi.label}</div>
                <div className={`text-2xl font-bold font-mono tabular-nums mt-2 ${kpi.color}`}>
                  {kpi.value}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                  {data.summary.total > 0
                    ? `${Math.round((kpi.value / data.summary.total) * 100)}% dari total`
                    : '0%'}
                </div>
              </div>
            ))}
          </div>

          {/* Search & Status Filter */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama peserta, NIS, atau kelas..."
                className="input-field pl-9 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input-field text-xs sm:w-52"
            >
              <option value="all">Semua Status Pengerjaan</option>
              <option value="not_started">Belum Mulai</option>
              <option value="in_progress">Sedang Mengerjakan</option>
              <option value="submitted">Sudah Mengumpulkan</option>
              <option value="reset">Akses Ulang (Reset)</option>
            </select>
          </div>

          {/* Table */}
          {filteredParticipants.length === 0 ? (
            <EmptyState
              title="Belum ada peserta terdaftar"
              description="Atur target kelas atau peserta pada tab Peserta di menu Buat Asesmen."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                      <th className="py-3 px-4">Peserta Didik</th>
                      <th className="py-3 px-4">Kelas · Ruang</th>
                      <th className="py-3 px-4">Kehadiran</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Progres</th>
                      <th className="py-3 px-4">Waktu</th>
                      <th className="py-3 px-4 text-right">Pindah Tab</th>
                      <th className="py-3 px-4 text-right">Nilai</th>
                      {canManage && <th className="py-3 px-4 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredParticipants.map((p) => (
                      <tr key={p.participantId} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0B1F3A]">{p.studentName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {p.nis || '-'} · {p.username}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                          <div>{p.className || '-'}</div>
                          {(p.roomName || p.sessionName) && (
                            <div className="text-[11px] text-slate-400">
                              {p.roomName || '-'} · {p.sessionName || '-'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {canManage ? (
                            <select
                              value={p.attendanceStatus}
                              onChange={(e) => handleAttendance(p.studentId, e.target.value)}
                              className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
                            >
                              <option value="belum_hadir">Belum Hadir</option>
                              <option value="hadir">Hadir</option>
                              <option value="izin">Izin</option>
                              <option value="sakit">Sakit</option>
                              <option value="alpa">Alpa</option>
                            </select>
                          ) : (
                            <StatusText status={p.attendanceStatus} />
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusText status={p.status} />
                          {p.totalAttemptsUsed > 0 && (
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              Ke-{p.attemptNumber} ({p.totalAttemptsUsed}/
                              {data.assessment.maxAttempts + p.extraAttempts})
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {p.answeredCount} / {data.assessment.questionCount}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                          {p.submittedAt
                            ? `Selesai ${formatDateTimeId(p.submittedAt)}`
                            : p.startedAt
                              ? `Mulai ${formatDateTimeId(p.startedAt)}`
                              : '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {p.tabSwitchCount > 0 ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <AlertTriangle className="w-3 h-3" />
                              {p.tabSwitchCount}
                            </span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-[#0B1F3A] tabular-nums">
                          {p.finalScore !== null ? p.finalScore : '-'}
                        </td>
                        {canManage && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {p.status !== 'not_started' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetTarget(p);
                                    setResetMode(p.sessionId ? 'resume_extend' : 'new_attempt');
                                    setExtraMinutes(15);
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-blue-50 rounded inline-flex items-center gap-1"
                                  title="Beri akses ulang atau perpanjang waktu"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reset</span>
                                </button>
                              )}
                              {p.status === 'in_progress' && (
                                <button
                                  type="button"
                                  onClick={() => setForceTarget(p)}
                                  className="px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 rounded inline-flex items-center gap-1"
                                  title="Paksa selesai dan nilai"
                                >
                                  <StopCircle className="w-3 h-3" />
                                  <span>Selesaikan</span>
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* Reset / Re-access Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Akses Ulang & Perpanjangan Waktu"
        subtitle={resetTarget ? `${resetTarget.studentName} (${resetTarget.className || '-'})` : ''}
        maxWidth="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="btn-secondary text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              className="btn-primary text-xs"
            >
              {resetting ? 'Memproses...' : 'Terapkan Akses Ulang'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
            <input
              type="radio"
              name="resetMode"
              checked={resetMode === 'resume_extend'}
              onChange={() => setResetMode('resume_extend')}
              className="mt-0.5"
            />
            <div>
              <div className="font-semibold text-[#0B1F3A]">
                Lanjutkan sesi terakhir + tambah waktu
              </div>
              <div className="text-slate-500 mt-0.5">
                Semua jawaban yang sudah tersimpan tetap dipertahankan. Cocok jika siswa mengalami gangguan koneksi/perangkat.
              </div>
            </div>
          </label>
          {resetMode === 'resume_extend' && (
            <div className="pl-7">
              <label className="block text-slate-600 mb-1">Tambahan waktu (menit)</label>
              <input
                type="number"
                min={1}
                max={240}
                value={extraMinutes}
                onChange={(e) => setExtraMinutes(Number(e.target.value) || 15)}
                className="input-field w-28 tabular-nums"
              />
            </div>
          )}
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
            <input
              type="radio"
              name="resetMode"
              checked={resetMode === 'new_attempt'}
              onChange={() => setResetMode('new_attempt')}
              className="mt-0.5"
            />
            <div>
              <div className="font-semibold text-[#0B1F3A]">Izinkan percobaan baru dari awal</div>
              <div className="text-slate-500 mt-0.5">
                Menambah kuota 1 percobaan baru agar siswa dapat memulai lembar soal dari awal (misal ujian ulang/remedial).
              </div>
            </div>
          </label>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(forceTarget)}
        onClose={() => setForceTarget(null)}
        onConfirm={handleForceSubmit}
        title="Paksa Selesai Sesi Peserta"
        message={`Akhiri dan kumpulkan jawaban tersimpan milik ${forceTarget?.studentName || ''}? Nilai objektif akan langsung dihitung otomatis.`}
        confirmLabel="Paksa Selesai"
        danger
        loading={forcing}
      />
    </div>
  );
};
