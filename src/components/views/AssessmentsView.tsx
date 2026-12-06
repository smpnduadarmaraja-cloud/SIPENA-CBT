import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  CheckCircle2,
  RotateCcw,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Shuffle,
  Copy,
  Eye,
  FilePlus2,
  ListChecks,
  Users,
  Clock,
  ShieldCheck,
  Send,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import {
  ConfirmDialog,
  EmptyState,
  MathText,
  Modal,
  StatusText,
  formatDateTimeId,
  toDatetimeLocalInput,
  useToast,
} from '../ui/Common.tsx';
import {
  DEFAULT_FORMATIF_SUBTYPES,
  DEFAULT_SUMATIF_SUBTYPES,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  STATUS_LABELS,
  type AssessmentCategory,
  type AssessmentStatus,
  type DifficultyLevel,
  type QuestionType,
} from '../../types/sipena.ts';

interface AssessmentListItem {
  id: number;
  title: string;
  category: AssessmentCategory;
  subType: string;
  subjectId: number;
  subjectName: string;
  subjectCode: string;
  academicYearId: number | null;
  academicYearName: string | null;
  semesterId: number | null;
  semesterName: string | null;
  gradeLevel: 'VII' | 'VIII' | 'IX';
  teacherId: number;
  teacherName: string;
  blueprintId: number | null;
  topics: string;
  instructions: string;
  questionCount: number;
  attachedQuestions: number;
  participantCount: number;
  submittedCount: number;
  inProgressCount: number;
  pendingGradingCount: number;
  durationMinutes: number;
  startTime: string | null;
  endTime: string | null;
  entryToleranceMinutes: number;
  submissionDeadline: string | null;
  allowEarlyView: boolean;
  allowLateSubmit: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  maxScore: number;
  passingScore: number;
  scoringSystem: 'weighted_100' | 'raw_sum';
  pgKompleksMethod: 'exact' | 'partial' | 'proportional';
  token: string;
  requireToken: boolean;
  maxAttempts: number;
  singleDevice: boolean;
  autoSubmitOnTimeout: boolean;
  showScoreToStudent: boolean;
  showAnswersToStudent: boolean;
  status: AssessmentStatus;
  approvalNote: string | null;
  targetMode: 'classes' | 'grade' | 'students';
  targetClassIds: number[];
  canEdit: boolean;
}

interface AttachedQuestion {
  questionId: number;
  sortOrder: number;
  weight: number;
  questionType: QuestionType;
  difficulty: DifficultyLevel;
  chapter: string;
  cognitiveLevel: string;
  prompt: string;
  bankId: number;
}

interface SubjectRow {
  id: number;
  code: string;
  name: string;
  kkm: number;
}

interface ClassRow {
  id: number;
  name: string;
  gradeLevel: 'VII' | 'VIII' | 'IX';
  studentCount?: number;
}

interface StudentRow {
  id: number;
  nis: string;
  fullName: string;
  classId: number | null;
  className: string | null;
  status: string;
}

interface YearRow {
  id: number;
  name: string;
  isActive: boolean;
  semesters?: Array<{ id: number; name: string; isActive: boolean }>;
}

interface BankRow {
  id: number;
  name: string;
  subjectId: number;
  gradeLevel: string;
  visibility: string;
}

interface QuestionItemRow {
  id: number;
  bankId: number;
  subjectId: number;
  questionType: QuestionType;
  difficulty: DifficultyLevel;
  chapter: string;
  cognitiveLevel: string;
  prompt: string;
  weight: number;
}

interface BlueprintRow {
  id: number;
  title: string;
  subjectId: number;
  gradeLevel: string;
}

type EditorTab = 'identitas' | 'peserta' | 'waktu' | 'soal' | 'keamanan';

interface AssessmentFormState {
  title: string;
  category: AssessmentCategory;
  subType: string;
  isCustomSubType: boolean;
  subjectId: number | '';
  academicYearId: number | '';
  semesterId: number | '';
  gradeLevel: 'VII' | 'VIII' | 'IX';
  blueprintId: number | '';
  topics: string;
  instructions: string;
  durationMinutes: number;
  startTime: string;
  endTime: string;
  entryToleranceMinutes: number;
  submissionDeadline: string;
  allowEarlyView: boolean;
  allowLateSubmit: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  maxScore: number;
  passingScore: number;
  scoringSystem: 'weighted_100' | 'raw_sum';
  pgKompleksMethod: 'exact' | 'partial' | 'proportional';
  token: string;
  requireToken: boolean;
  maxAttempts: number;
  singleDevice: boolean;
  autoSubmitOnTimeout: boolean;
  showScoreToStudent: boolean;
  showAnswersToStudent: boolean;
  status: AssessmentStatus;
  targetMode: 'classes' | 'grade' | 'students';
  targetClassIds: number[];
  targetStudentIds: number[];
}

const DEFAULT_INSTRUCTIONS =
  '1. Berdoalah sebelum mengerjakan asesmen.\n2. Bacalah setiap butir soal dengan cermat dan teliti.\n3. Jawaban tersimpan otomatis secara berkala.\n4. Periksa kembali seluruh jawaban sebelum menekan tombol Selesai dan Kumpulkan.';

export const AssessmentsView: React.FC<{
  onOpenMonitoring?: (assessmentId: number) => void;
}> = ({ onOpenMonitoring }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const isApprover = user?.role === 'super_admin' || user?.role === 'wakasek';

  const [items, setItems] = useState<AssessmentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [years, setYears] = useState<YearRow[]>([]);
  const [banks, setBanks] = useState<BankRow[]>([]);
  const [blueprints, setBlueprints] = useState<BlueprintRow[]>([]);
  const [customSubtypes, setCustomSubtypes] = useState<{
    formatif: string[];
    sumatif: string[];
  }>({
    formatif: DEFAULT_FORMATIF_SUBTYPES,
    sumatif: DEFAULT_SUMATIF_SUBTYPES,
  });
  const [defaultKkm, setDefaultKkm] = useState(75);
  const [requireApprovalSetting, setRequireApprovalSetting] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterSubject, setFilterSubject] = useState('all');

  // Editor modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>('identitas');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<AssessmentFormState>({
    title: '',
    category: 'formatif',
    subType: DEFAULT_FORMATIF_SUBTYPES[0],
    isCustomSubType: false,
    subjectId: '',
    academicYearId: '',
    semesterId: '',
    gradeLevel: 'VII',
    blueprintId: '',
    topics: '',
    instructions: DEFAULT_INSTRUCTIONS,
    durationMinutes: 60,
    startTime: '',
    endTime: '',
    entryToleranceMinutes: 15,
    submissionDeadline: '',
    allowEarlyView: true,
    allowLateSubmit: false,
    shuffleQuestions: false,
    shuffleOptions: false,
    maxScore: 100,
    passingScore: 75,
    scoringSystem: 'weighted_100',
    pgKompleksMethod: 'partial',
    token: '',
    requireToken: false,
    maxAttempts: 1,
    singleDevice: true,
    autoSubmitOnTimeout: true,
    showScoreToStudent: false,
    showAnswersToStudent: false,
    status: 'draft',
    targetMode: 'classes',
    targetClassIds: [],
    targetStudentIds: [],
  });
  const [studentSearch, setStudentSearch] = useState('');

  // Question selector inside editor
  const [attachedQuestions, setAttachedQuestions] = useState<AttachedQuestion[]>([]);
  const [poolQuestions, setPoolQuestions] = useState<QuestionItemRow[]>([]);
  const [loadingPool, setLoadingPool] = useState(false);
  const [poolBankFilter, setPoolBankFilter] = useState('all');
  const [poolTypeFilter, setPoolTypeFilter] = useState('all');
  const [poolSearch, setPoolSearch] = useState('');
  const [savingQuestions, setSavingQuestions] = useState(false);

  // Random pick dialog inside editor
  const [randomOpen, setRandomOpen] = useState(false);
  const [randBankId, setRandBankId] = useState('');
  const [randType, setRandType] = useState('all');
  const [randDiff, setRandDiff] = useState('all');
  const [randChapter, setRandChapter] = useState('');
  const [randCount, setRandCount] = useState(10);
  const [randReplace, setRandReplace] = useState(false);
  const [pickingRandom, setPickingRandom] = useState(false);

  // Approval dialog (Wakasek / Admin)
  const [approvalTarget, setApprovalTarget] = useState<AssessmentListItem | null>(null);
  const [approvalNote, setApprovalNote] = useState('');
  const [approvalSaving, setApprovalSaving] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<AssessmentListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, subRes, clsRes, yrRes, bankRes, bpRes, setRes] = await Promise.all([
        apiFetch<AssessmentListItem[]>('/api/assessments'),
        apiFetch<SubjectRow[]>('/api/master/subjects'),
        apiFetch<ClassRow[]>('/api/master/classes'),
        apiFetch<YearRow[]>('/api/master/academic-years'),
        apiFetch<BankRow[]>('/api/questions/banks'),
        apiFetch<BlueprintRow[]>('/api/questions/blueprints'),
        apiFetch<{ map: Record<string, unknown> }>('/api/settings'),
      ]);
      setItems(aRes);
      setSubjects(subRes);
      setClasses(clsRes);
      setYears(yrRes);
      setBanks(bankRes);
      setBlueprints(bpRes);

      const m = setRes?.map || {};
      if (typeof m.default_kkm === 'number') setDefaultKkm(m.default_kkm);
      setRequireApprovalSetting(Boolean(m.require_assessment_approval));
      const subObj = m.custom_assessment_subtypes as
        | { formatif?: string[]; sumatif?: string[] }
        | undefined;
      if (subObj) {
        setCustomSubtypes({
          formatif:
            Array.isArray(subObj.formatif) && subObj.formatif.length > 0
              ? subObj.formatif
              : DEFAULT_FORMATIF_SUBTYPES,
          sumatif:
            Array.isArray(subObj.sumatif) && subObj.sumatif.length > 0
              ? subObj.sumatif
              : DEFAULT_SUMATIF_SUBTYPES,
        });
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat daftar asesmen.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const loadStudentsIfNeeded = useCallback(async () => {
    if (students.length > 0) return;
    try {
      const rows = await apiFetch<StudentRow[]>('/api/master/students');
      setStudents(rows.filter((s) => s.status === 'aktif'));
    } catch {
      // ignore
    }
  }, [students.length]);

  const loadPoolQuestions = useCallback(
    async (subjectId: number | '') => {
      if (!subjectId) {
        setPoolQuestions([]);
        return;
      }
      setLoadingPool(true);
      try {
        const rows = await apiFetch<QuestionItemRow[]>(
          `/api/questions/items?subjectId=${subjectId}`
        );
        setPoolQuestions(rows);
      } catch (err: unknown) {
        toast((err as Error).message || 'Gagal memuat bank soal.', 'error');
      } finally {
        setLoadingPool(false);
      }
    },
    [toast]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((a) => {
      if (filterCategory !== 'all' && a.category !== filterCategory) return false;
      if (filterStatus !== 'all' && a.status !== filterStatus) return false;
      if (filterSubject !== 'all' && String(a.subjectId) !== filterSubject) return false;
      if (
        q &&
        !a.title.toLowerCase().includes(q) &&
        !a.subjectName.toLowerCase().includes(q) &&
        !a.subType.toLowerCase().includes(q) &&
        !a.teacherName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, search, filterCategory, filterStatus, filterSubject]);

  const openCreateModal = () => {
    const activeYr = years.find((y) => y.isActive) || years[0];
    const activeSem =
      activeYr?.semesters?.find((s) => s.isActive) || activeYr?.semesters?.[0];
    const defaultSub = subjects[0];
    setEditingId(null);
    setActiveTab('identitas');
    setAttachedQuestions([]);
    setForm({
      title: '',
      category: 'formatif',
      subType: customSubtypes.formatif[0] || 'Kuis',
      isCustomSubType: false,
      subjectId: defaultSub ? defaultSub.id : '',
      academicYearId: activeYr ? activeYr.id : '',
      semesterId: activeSem ? activeSem.id : '',
      gradeLevel: 'VII',
      blueprintId: '',
      topics: '',
      instructions: DEFAULT_INSTRUCTIONS,
      durationMinutes: 60,
      startTime: '',
      endTime: '',
      entryToleranceMinutes: 15,
      submissionDeadline: '',
      allowEarlyView: true,
      allowLateSubmit: false,
      shuffleQuestions: false,
      shuffleOptions: false,
      maxScore: 100,
      passingScore: defaultSub?.kkm || defaultKkm,
      scoringSystem: 'weighted_100',
      pgKompleksMethod: 'partial',
      token: '',
      requireToken: false,
      maxAttempts: 1,
      singleDevice: true,
      autoSubmitOnTimeout: true,
      showScoreToStudent: false,
      showAnswersToStudent: false,
      status: 'draft',
      targetMode: 'classes',
      targetClassIds: [],
      targetStudentIds: [],
    });
    setEditorOpen(true);
    if (defaultSub) loadPoolQuestions(defaultSub.id);
    loadStudentsIfNeeded();
  };

  const openEditModal = async (item: AssessmentListItem, initialTab: EditorTab = 'identitas') => {
    try {
      const detail = await apiFetch<
        AssessmentListItem & {
          questions: AttachedQuestion[];
          participants: Array<{ studentId: number }>;
        }
      >(`/api/assessments/${item.id}`);

      const presetList =
        detail.category === 'formatif' ? customSubtypes.formatif : customSubtypes.sumatif;
      const isCustom = !presetList.includes(detail.subType);

      setEditingId(detail.id);
      setActiveTab(initialTab);
      setAttachedQuestions(detail.questions || []);
      setForm({
        title: detail.title,
        category: detail.category,
        subType: detail.subType,
        isCustomSubType: isCustom,
        subjectId: detail.subjectId,
        academicYearId: detail.academicYearId ?? '',
        semesterId: detail.semesterId ?? '',
        gradeLevel: detail.gradeLevel,
        blueprintId: detail.blueprintId ?? '',
        topics: detail.topics || '',
        instructions: detail.instructions || '',
        durationMinutes: detail.durationMinutes,
        startTime: toDatetimeLocalInput(detail.startTime),
        endTime: toDatetimeLocalInput(detail.endTime),
        entryToleranceMinutes: detail.entryToleranceMinutes ?? 15,
        submissionDeadline: toDatetimeLocalInput(detail.submissionDeadline),
        allowEarlyView: detail.allowEarlyView,
        allowLateSubmit: detail.allowLateSubmit,
        shuffleQuestions: detail.shuffleQuestions,
        shuffleOptions: detail.shuffleOptions,
        maxScore: detail.maxScore,
        passingScore: detail.passingScore,
        scoringSystem: detail.scoringSystem,
        pgKompleksMethod: detail.pgKompleksMethod,
        token: detail.token || '',
        requireToken: detail.requireToken,
        maxAttempts: detail.maxAttempts,
        singleDevice: detail.singleDevice,
        autoSubmitOnTimeout: detail.autoSubmitOnTimeout,
        showScoreToStudent: detail.showScoreToStudent,
        showAnswersToStudent: detail.showAnswersToStudent,
        status: detail.status,
        targetMode: detail.targetMode,
        targetClassIds: detail.targetClassIds || [],
        targetStudentIds: (detail.participants || []).map((p) => p.studentId),
      });
      setEditorOpen(true);
      loadPoolQuestions(detail.subjectId);
      loadStudentsIfNeeded();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal membuka detail asesmen.', 'error');
    }
  };

  const buildPayload = (overrideStatus?: AssessmentStatus) => ({
    title: form.title.trim(),
    category: form.category,
    subType: form.subType.trim(),
    subjectId: Number(form.subjectId),
    academicYearId: form.academicYearId ? Number(form.academicYearId) : null,
    semesterId: form.semesterId ? Number(form.semesterId) : null,
    gradeLevel: form.gradeLevel,
    blueprintId: form.blueprintId ? Number(form.blueprintId) : null,
    topics: form.topics,
    instructions: form.instructions,
    questionCount: attachedQuestions.length,
    durationMinutes: Number(form.durationMinutes) || 60,
    startTime: form.startTime ? new Date(form.startTime).toISOString() : null,
    endTime: form.endTime ? new Date(form.endTime).toISOString() : null,
    entryToleranceMinutes: Number(form.entryToleranceMinutes) || 0,
    submissionDeadline: form.submissionDeadline
      ? new Date(form.submissionDeadline).toISOString()
      : null,
    allowEarlyView: form.allowEarlyView,
    allowLateSubmit: form.allowLateSubmit,
    shuffleQuestions: form.shuffleQuestions,
    shuffleOptions: form.shuffleOptions,
    maxScore: Number(form.maxScore) || 100,
    passingScore: Number(form.passingScore) || 75,
    scoringSystem: form.scoringSystem,
    pgKompleksMethod: form.pgKompleksMethod,
    token: form.token.trim() || undefined,
    requireToken: form.requireToken,
    maxAttempts: Number(form.maxAttempts) || 1,
    singleDevice: form.singleDevice,
    autoSubmitOnTimeout: form.autoSubmitOnTimeout,
    showScoreToStudent: form.showScoreToStudent,
    showAnswersToStudent: form.showAnswersToStudent,
    status: overrideStatus ?? form.status,
    targetMode: form.targetMode,
    targetClassIds: form.targetMode === 'classes' ? form.targetClassIds : [],
    targetStudentIds: form.targetMode === 'students' ? form.targetStudentIds : undefined,
  });

  const handleSaveAssessment = async (
    overrideStatus?: AssessmentStatus,
    keepOpen = false
  ): Promise<number | null> => {
    if (!form.title.trim()) {
      toast('Nama asesmen wajib diisi.', 'error');
      setActiveTab('identitas');
      return null;
    }
    if (!form.subType.trim()) {
      toast('Jenis asesmen spesifik wajib diisi.', 'error');
      setActiveTab('identitas');
      return null;
    }
    if (!form.subjectId) {
      toast('Mata pelajaran wajib dipilih. Tambahkan terlebih dahulu di Master Data.', 'error');
      setActiveTab('identitas');
      return null;
    }
    setSaving(true);
    try {
      const payload = buildPayload(overrideStatus);
      let savedId = editingId;
      let savedStatus = payload.status;
      if (editingId) {
        const res = await apiFetch<AssessmentListItem>(`/api/assessments/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        savedStatus = res.status;
        setForm((prev) => ({ ...prev, token: res.token, status: res.status }));
      } else {
        const res = await apiFetch<AssessmentListItem>('/api/assessments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        savedId = res.id;
        savedStatus = res.status;
        setEditingId(res.id);
        setForm((prev) => ({ ...prev, token: res.token, status: res.status }));
      }

      // Sync attached questions if any or when editing
      if (savedId && attachedQuestions.length >= 0) {
        await apiFetch(`/api/assessments/${savedId}/questions`, {
          method: 'PUT',
          body: JSON.stringify({
            items: attachedQuestions.map((q, idx) => ({
              questionId: q.questionId,
              sortOrder: idx + 1,
              weight: Number(q.weight) > 0 ? Number(q.weight) : 1,
            })),
          }),
        });
      }

      if (
        overrideStatus === 'published' &&
        savedStatus === 'pending_approval'
      ) {
        toast('Asesmen dikirim untuk persetujuan Wakasek Kurikulum.', 'info');
      } else {
        toast('Data asesmen berhasil disimpan.', 'success');
      }

      await loadData();
      if (!keepOpen) setEditorOpen(false);
      return savedId;
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan asesmen.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (item: AssessmentListItem, next: AssessmentStatus) => {
    try {
      const updated = await apiFetch<AssessmentListItem>(`/api/assessments/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: next }),
      });
      if (next === 'published' && updated.status === 'pending_approval') {
        toast('Asesmen diajukan menunggu persetujuan Wakasek Kurikulum.', 'info');
      } else {
        toast(`Status asesmen diubah menjadi ${STATUS_LABELS[updated.status] || updated.status}.`, 'success');
      }
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengubah status asesmen.', 'error');
    }
  };

  const handleRegenerateToken = async () => {
    if (!editingId) {
      toast('Simpan asesmen terlebih dahulu untuk membuat ulang token.', 'info');
      return;
    }
    try {
      const res = await apiFetch<{ token: string }>(`/api/assessments/${editingId}/token`, {
        method: 'POST',
      });
      setForm((prev) => ({ ...prev, token: res.token }));
      toast(`Token baru: ${res.token}`, 'success');
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal membuat ulang token.', 'error');
    }
  };

  const handleCopyToken = (token: string) => {
    if (!token) return;
    navigator.clipboard?.writeText(token).then(() => {
      toast('Token disalin ke clipboard.', 'success');
    });
  };

  const addQuestionToAssessment = (q: QuestionItemRow) => {
    if (attachedQuestions.some((a) => a.questionId === q.id)) return;
    setAttachedQuestions((prev) => [
      ...prev,
      {
        questionId: q.id,
        sortOrder: prev.length + 1,
        weight: q.weight || 1,
        questionType: q.questionType,
        difficulty: q.difficulty,
        chapter: q.chapter || '',
        cognitiveLevel: q.cognitiveLevel || '',
        prompt: q.prompt,
        bankId: q.bankId,
      },
    ]);
  };

  const removeQuestionFromAssessment = (questionId: number) => {
    setAttachedQuestions((prev) =>
      prev
        .filter((q) => q.questionId !== questionId)
        .map((q, idx) => ({ ...q, sortOrder: idx + 1 }))
    );
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= attachedQuestions.length) return;
    setAttachedQuestions((prev) => {
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy.map((q, i) => ({ ...q, sortOrder: i + 1 }));
    });
  };

  const handleSaveQuestionsOnly = async () => {
    let targetId = editingId;
    if (!targetId) {
      targetId = await handleSaveAssessment(undefined, true);
      if (!targetId) return;
    }
    setSavingQuestions(true);
    try {
      await apiFetch(`/api/assessments/${targetId}/questions`, {
        method: 'PUT',
        body: JSON.stringify({
          items: attachedQuestions.map((q, idx) => ({
            questionId: q.questionId,
            sortOrder: idx + 1,
            weight: Number(q.weight) > 0 ? Number(q.weight) : 1,
          })),
        }),
      });
      toast(`${attachedQuestions.length} butir soal tersimpan.`, 'success');
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan daftar soal.', 'error');
    } finally {
      setSavingQuestions(false);
    }
  };

  const handleRandomPick = async () => {
    let targetId = editingId;
    if (!targetId) {
      targetId = await handleSaveAssessment(undefined, true);
      if (!targetId) return;
    }
    setPickingRandom(true);
    try {
      const res = await apiFetch<{ picked: number; available: number }>(
        `/api/assessments/${targetId}/questions/random-pick`,
        {
          method: 'POST',
          body: JSON.stringify({
            bankId: randBankId ? Number(randBankId) : null,
            questionType: randType,
            difficulty: randDiff,
            chapter: randChapter.trim() || undefined,
            count: Number(randCount) || 5,
            replaceExisting: randReplace,
          }),
        }
      );
      const detail = await apiFetch<{ questions: AttachedQuestion[] }>(
        `/api/assessments/${targetId}`
      );
      setAttachedQuestions(detail.questions || []);
      setRandomOpen(false);
      toast(
        res.picked > 0
          ? `${res.picked} soal berhasil dipilih acak (dari ${res.available} kandidat).`
          : 'Tidak ditemukan soal yang sesuai kriteria.',
        res.picked > 0 ? 'success' : 'info'
      );
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memilih soal acak.', 'error');
    } finally {
      setPickingRandom(false);
    }
  };

  const handleApprovalDecision = async (decision: 'approve' | 'publish' | 'return') => {
    if (!approvalTarget) return;
    setApprovalSaving(true);
    try {
      await apiFetch(`/api/assessments/${approvalTarget.id}/approval`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: approvalNote }),
      });
      toast(
        decision === 'return'
          ? 'Asesmen dikembalikan kepada guru dengan catatan.'
          : decision === 'publish'
            ? 'Asesmen disetujui dan langsung dipublikasikan.'
            : 'Asesmen disetujui.',
        'success'
      );
      setApprovalTarget(null);
      setApprovalNote('');
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memproses persetujuan.', 'error');
    } finally {
      setApprovalSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/assessments/${deleteTarget.id}`, { method: 'DELETE' });
      toast('Asesmen berhasil dihapus.', 'success');
      setDeleteTarget(null);
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menghapus asesmen.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const selectedYear = years.find((y) => y.id === Number(form.academicYearId));
  const gradeClasses = classes.filter((c) => c.gradeLevel === form.gradeLevel);
  const subtypeOptions =
    form.category === 'formatif' ? customSubtypes.formatif : customSubtypes.sumatif;
  const attachedSet = new Set(attachedQuestions.map((q) => q.questionId));
  const totalWeight = attachedQuestions.reduce((sum, q) => sum + (Number(q.weight) || 0), 0);

  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return poolQuestions.filter((item) => {
      if (poolBankFilter !== 'all' && String(item.bankId) !== poolBankFilter) return false;
      if (poolTypeFilter !== 'all' && item.questionType !== poolTypeFilter) return false;
      if (
        q &&
        !item.prompt.toLowerCase().includes(q) &&
        !(item.chapter || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [poolQuestions, poolBankFilter, poolTypeFilter, poolSearch]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter(
      (s) =>
        !q ||
        s.fullName.toLowerCase().includes(q) ||
        (s.nis || '').toLowerCase().includes(q) ||
        (s.className || '').toLowerCase().includes(q)
    );
  }, [students, studentSearch]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Daftar &amp; Pembuatan Asesmen</h2>
          <p className="text-xs text-slate-500 mt-1">
            Kelola asesmen formatif dan sumatif, pilih peserta, atur jadwal, susun butir soal, dan publikasikan ke ruang CBT.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={loadData} className="btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Muat Ulang</span>
          </button>
          <button type="button" onClick={openCreateModal} className="btn-primary text-xs">
            <Plus className="w-4 h-4" />
            <span>Buat Asesmen Baru</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama asesmen, mapel, guru..."
            className="input-field pl-9 text-sm"
          />
        </div>
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="input-field text-sm"
        >
          <option value="all">Semua Kategori</option>
          <option value="formatif">Asesmen Formatif</option>
          <option value="sumatif">Asesmen Sumatif</option>
        </select>
        <select
          value={filterSubject}
          onChange={(e) => setFilterSubject(e.target.value)}
          className="input-field text-sm"
        >
          <option value="all">Semua Mata Pelajaran</option>
          {subjects.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="input-field text-sm"
        >
          <option value="all">Semua Status</option>
          <option value="draft">Draf</option>
          <option value="pending_approval">Menunggu Persetujuan</option>
          <option value="approved">Disetujui</option>
          <option value="returned">Dikembalikan</option>
          <option value="published">Dipublikasikan</option>
          <option value="ongoing">Berlangsung</option>
          <option value="completed">Selesai</option>
          <option value="archived">Diarsipkan</option>
        </select>
      </div>

      {/* List Table */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat daftar asesmen...
        </div>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={<FilePlus2 className="w-5 h-5" />}
          title={items.length === 0 ? 'Belum ada asesmen dibuat' : 'Tidak ada asesmen yang cocok'}
          description={
            items.length === 0
              ? 'Buat asesmen formatif atau sumatif pertama Anda, lalu pilih butir soal dari Bank Soal dan tentukan kelas peserta.'
              : 'Ubah kata kunci pencarian atau filter kategori/status untuk menampilkan asesmen lainnya.'
          }
          action={
            items.length === 0 ? (
              <button type="button" onClick={openCreateModal} className="btn-primary text-xs">
                <Plus className="w-4 h-4" />
                <span>Buat Asesmen Pertama</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Asesmen &amp; Jenis</th>
                  <th className="py-3 px-4">Mapel &amp; Tingkat</th>
                  <th className="py-3 px-4">Jadwal &amp; Durasi</th>
                  <th className="py-3 px-4 text-right">Soal</th>
                  <th className="py-3 px-4 text-right">Peserta</th>
                  <th className="py-3 px-4">Token</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredItems.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-4 max-w-[280px]">
                      <div className="font-semibold text-[#0B1F3A] truncate">{a.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {a.category === 'formatif' ? 'Formatif' : 'Sumatif'} · {a.subType}
                        {isApprover ? ` · ${a.teacherName}` : ''}
                      </div>
                      {a.approvalNote && a.status === 'returned' && (
                        <div className="text-[11px] text-red-700 mt-1 line-clamp-2">
                          Catatan Wakasek: {a.approvalNote}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-800">{a.subjectName}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Kelas {a.gradeLevel}
                        {a.semesterName ? ` · ${a.semesterName}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-slate-600">
                      <div className="tabular-nums">
                        {a.startTime ? formatDateTimeId(a.startTime) : 'Fleksibel'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {a.durationMinutes} menit · KKM {a.passingScore}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums font-medium text-slate-800">
                      <button
                        type="button"
                        onClick={() => openEditModal(a, 'soal')}
                        className="hover:text-[#1D4ED8] underline decoration-dotted underline-offset-2"
                        title="Kelola butir soal"
                      >
                        {a.attachedQuestions}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                      <span className="font-medium text-slate-800">{a.submittedCount}</span>
                      <span className="text-slate-400"> / {a.participantCount}</span>
                      {a.inProgressCount > 0 && (
                        <div className="text-[11px] text-amber-700">
                          {a.inProgressCount} aktif
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {a.requireToken ? (
                        <button
                          type="button"
                          onClick={() => handleCopyToken(a.token)}
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#0B1F3A] hover:text-[#1D4ED8]"
                          title="Salin token"
                        >
                          <span>{a.token}</span>
                          <Copy className="w-3 h-3 text-slate-400" />
                        </button>
                      ) : (
                        <span className="text-slate-400">Tanpa token</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusText status={a.status} />
                      {a.canEdit && (
                        <div className="mt-1">
                          <select
                            aria-label={`Ubah status ${a.title}`}
                            value={a.status}
                            onChange={(e) =>
                              handleQuickStatusChange(a, e.target.value as AssessmentStatus)
                            }
                            className="text-[11px] text-slate-600 border border-slate-200 rounded px-1.5 py-0.5 bg-white hover:border-slate-300"
                          >
                            <option value="draft">Draf</option>
                            {a.status === 'pending_approval' && (
                              <option value="pending_approval">Menunggu Persetujuan</option>
                            )}
                            {a.status === 'approved' && (
                              <option value="approved">Disetujui</option>
                            )}
                            {a.status === 'returned' && (
                              <option value="returned">Dikembalikan</option>
                            )}
                            <option value="published">Publikasikan</option>
                            <option value="ongoing">Berlangsung</option>
                            <option value="completed">Selesai</option>
                            <option value="archived">Arsipkan</option>
                          </select>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isApprover && a.status === 'pending_approval' && (
                          <button
                            type="button"
                            onClick={() => {
                              setApprovalTarget(a);
                              setApprovalNote(a.approvalNote || '');
                            }}
                            className="p-1.5 rounded-md text-amber-700 hover:bg-amber-50"
                            title="Tinjau / Setujui Asesmen"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}
                        {onOpenMonitoring && (
                          <button
                            type="button"
                            onClick={() => onOpenMonitoring(a.id)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-[#1D4ED8] hover:bg-slate-100"
                            title="Pantau Pelaksanaan"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        {a.canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(a, 'identitas')}
                              className="p-1.5 rounded-md text-slate-600 hover:text-[#1D4ED8] hover:bg-slate-100"
                              title="Edit Asesmen"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(a)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50"
                              title="Hapus Asesmen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Multi-Tab Assessment Wizard / Editor Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingId ? 'Edit Rancangan Asesmen' : 'Buat Asesmen Baru'}
        subtitle="Lengkapi identitas, peserta, jadwal, butir soal, serta pengaturan keamanan dan penilaian."
        maxWidth="max-w-5xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="text-xs text-slate-500">
              {attachedQuestions.length} soal terpasang · Total bobot{' '}
              <span className="font-mono font-semibold text-slate-700">{totalWeight}</span>
              {requireApprovalSetting && user?.role === 'guru' && (
                <span className="text-amber-700"> · Perlu persetujuan Wakasek</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="btn-secondary text-xs"
                disabled={saving}
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => handleSaveAssessment(undefined, false)}
                className="btn-navy text-xs"
                disabled={saving}
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
              <button
                type="button"
                onClick={() => handleSaveAssessment('published', false)}
                className="btn-primary text-xs"
                disabled={saving}
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {requireApprovalSetting && user?.role === 'guru'
                    ? 'Ajukan Persetujuan'
                    : 'Simpan & Publikasikan'}
                </span>
              </button>
            </div>
          </div>
        }
      >
        {/* Tab Bar */}
        <div className="flex items-center gap-1 border-b border-slate-200 mb-5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'identitas', label: '1. Identitas & Jenis', icon: FilePlus2 },
              { id: 'peserta', label: '2. Peserta', icon: Users },
              { id: 'waktu', label: '3. Waktu & Akses', icon: Clock },
              {
                id: 'soal',
                label: `4. Soal & Bobot (${attachedQuestions.length})`,
                icon: ListChecks,
              },
              { id: 'keamanan', label: '5. Keamanan & Penilaian', icon: ShieldCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap -mb-[3px] ${
                  active
                    ? 'border-[#1D4ED8] text-[#1D4ED8]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: IDENTITAS & JENIS */}
        {activeTab === 'identitas' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Asesmen <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Contoh: Sumatif Lingkup Materi 1 - Bilangan Bulat Kelas VII"
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kategori Asesmen <span className="text-red-600">*</span>
              </label>
              <select
                value={form.category}
                onChange={(e) => {
                  const nextCat = e.target.value as AssessmentCategory;
                  const nextOpts =
                    nextCat === 'formatif' ? customSubtypes.formatif : customSubtypes.sumatif;
                  setForm({
                    ...form,
                    category: nextCat,
                    subType: nextOpts[0] || '',
                    isCustomSubType: false,
                  });
                }}
                className="input-field"
              >
                <option value="formatif">Asesmen Formatif</option>
                <option value="sumatif">Asesmen Sumatif</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jenis Asesmen Spesifik <span className="text-red-600">*</span>
              </label>
              <select
                value={form.isCustomSubType ? '__custom__' : form.subType}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setForm({ ...form, isCustomSubType: true, subType: '' });
                  } else {
                    setForm({ ...form, isCustomSubType: false, subType: e.target.value });
                  }
                }}
                className="input-field"
              >
                {subtypeOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
                <option value="__custom__">+ Tulis jenis asesmen sendiri...</option>
              </select>
              {form.isCustomSubType && (
                <input
                  type="text"
                  value={form.subType}
                  onChange={(e) => setForm({ ...form, subType: e.target.value })}
                  placeholder="Ketik jenis asesmen khusus..."
                  className="input-field mt-2"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mata Pelajaran <span className="text-red-600">*</span>
              </label>
              <select
                value={form.subjectId}
                onChange={(e) => {
                  const sid = e.target.value ? Number(e.target.value) : '';
                  const sub = subjects.find((s) => s.id === sid);
                  setForm({
                    ...form,
                    subjectId: sid,
                    passingScore: sub?.kkm || form.passingScore,
                  });
                  loadPoolQuestions(sid);
                }}
                className="input-field"
              >
                <option value="">-- Pilih Mata Pelajaran --</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tingkat Kelas <span className="text-red-600">*</span>
              </label>
              <select
                value={form.gradeLevel}
                onChange={(e) =>
                  setForm({
                    ...form,
                    gradeLevel: e.target.value as 'VII' | 'VIII' | 'IX',
                    targetClassIds: [],
                  })
                }
                className="input-field"
              >
                <option value="VII">Kelas VII</option>
                <option value="VIII">Kelas VIII</option>
                <option value="IX">Kelas IX</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tahun Pelajaran
              </label>
              <select
                value={form.academicYearId}
                onChange={(e) => {
                  const yid = e.target.value ? Number(e.target.value) : '';
                  const yr = years.find((y) => y.id === yid);
                  setForm({
                    ...form,
                    academicYearId: yid,
                    semesterId: yr?.semesters?.[0]?.id || '',
                  });
                }}
                className="input-field"
              >
                <option value="">-- Pilih Tahun Pelajaran --</option>
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name} {y.isActive ? '(Aktif)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
              <select
                value={form.semesterId}
                onChange={(e) =>
                  setForm({ ...form, semesterId: e.target.value ? Number(e.target.value) : '' })
                }
                className="input-field"
              >
                <option value="">-- Pilih Semester --</option>
                {(selectedYear?.semesters || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.isActive ? '(Aktif)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tautkan Kisi-Kisi Asesmen (Opsional)
              </label>
              <select
                value={form.blueprintId}
                onChange={(e) =>
                  setForm({ ...form, blueprintId: e.target.value ? Number(e.target.value) : '' })
                }
                className="input-field"
              >
                <option value="">-- Tanpa Kisi-Kisi --</option>
                {blueprints
                  .filter((b) => !form.subjectId || b.subjectId === Number(form.subjectId))
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} (Kelas {b.gradeLevel})
                    </option>
                  ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Materi / Lingkup Pokok Bahasan
              </label>
              <input
                type="text"
                value={form.topics}
                onChange={(e) => setForm({ ...form, topics: e.target.value })}
                placeholder="Contoh: Operasi Hitung Bilangan Bulat, FPB dan KPK"
                className="input-field"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Petunjuk Pengerjaan (Ditampilkan kepada Peserta Didik sebelum mulai)
              </label>
              <textarea
                rows={4}
                value={form.instructions}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
        )}

        {/* TAB 2: PESERTA */}
        {activeTab === 'peserta' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  {
                    value: 'classes',
                    title: 'Per Rombongan Belajar',
                    desc: 'Pilih satu atau beberapa kelas tertentu.',
                  },
                  {
                    value: 'grade',
                    title: `Seluruh Tingkat ${form.gradeLevel}`,
                    desc: `Otomatis mencakup semua siswa aktif kelas ${form.gradeLevel}.`,
                  },
                  {
                    value: 'students',
                    title: 'Peserta Didik Tertentu',
                    desc: 'Cocok untuk remedial, susulan, atau pengayaan.',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setForm({ ...form, targetMode: opt.value })}
                  className={`p-3.5 rounded-lg border text-left transition-colors ${
                    form.targetMode === opt.value
                      ? 'border-[#1D4ED8] bg-blue-50/40'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#0B1F3A]">{opt.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{opt.desc}</div>
                </button>
              ))}
            </div>

            {form.targetMode === 'classes' && (
              <div className="border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#0B1F3A]">
                    Pilih Rombel Kelas {form.gradeLevel}
                  </span>
                  {gradeClasses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = gradeClasses.every((c) =>
                          form.targetClassIds.includes(c.id)
                        );
                        setForm({
                          ...form,
                          targetClassIds: allSelected ? [] : gradeClasses.map((c) => c.id),
                        });
                      }}
                      className="text-xs text-[#1D4ED8] hover:underline"
                    >
                      {gradeClasses.every((c) => form.targetClassIds.includes(c.id))
                        ? 'Batal pilih semua'
                        : 'Pilih semua'}
                    </button>
                  )}
                </div>
                {gradeClasses.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Belum ada rombongan belajar untuk tingkat {form.gradeLevel}. Tambahkan di menu Master Data.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {gradeClasses.map((c) => {
                      const checked = form.targetClassIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                            checked
                              ? 'border-[#1D4ED8] bg-blue-50/50 text-[#0B1F3A] font-medium'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setForm((prev) => ({
                                ...prev,
                                targetClassIds: checked
                                  ? prev.targetClassIds.filter((id) => id !== c.id)
                                  : [...prev.targetClassIds, c.id],
                              }))
                            }
                          />
                          <span>{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {form.targetMode === 'grade' && (
              <div className="border border-slate-200 rounded-lg p-4 text-xs text-slate-600 bg-slate-50/60">
                Saat disimpan, seluruh peserta didik berstatus aktif pada tingkat{' '}
                <strong className="text-[#0B1F3A]">Kelas {form.gradeLevel}</strong> ({gradeClasses.length}{' '}
                rombel terdaftar) akan otomatis didaftarkan sebagai peserta asesmen ini.
              </div>
            )}

            {form.targetMode === 'students' && (
              <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Cari nama siswa, NIS, atau kelas..."
                    className="input-field text-xs max-w-sm"
                  />
                  <span className="text-xs text-slate-500 tabular-nums">
                    {form.targetStudentIds.length} peserta dipilih
                  </span>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {filteredStudents.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      Belum ada data peserta didik aktif.
                    </div>
                  ) : (
                    filteredStudents.map((s) => {
                      const checked = form.targetStudentIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  targetStudentIds: checked
                                    ? prev.targetStudentIds.filter((id) => id !== s.id)
                                    : [...prev.targetStudentIds, s.id],
                                }))
                              }
                            />
                            <span className="font-medium text-slate-800 truncate">
                              {s.fullName}
                            </span>
                            <span className="text-slate-400 font-mono">{s.nis || '-'}</span>
                          </div>
                          <span className="text-slate-500 shrink-0">{s.className || '-'}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: WAKTU & AKSES */}
        {activeTab === 'waktu' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Durasi Pengerjaan (menit) <span className="text-red-600">*</span>
              </label>
              <input
                type="number"
                min={1}
                max={600}
                value={form.durationMinutes}
                onChange={(e) =>
                  setForm({ ...form, durationMinutes: Number(e.target.value) || 60 })
                }
                className="input-field tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Toleransi Keterlambatan Masuk (menit)
              </label>
              <input
                type="number"
                min={0}
                max={180}
                value={form.entryToleranceMinutes}
                onChange={(e) =>
                  setForm({ ...form, entryToleranceMinutes: Number(e.target.value) || 0 })
                }
                className="input-field tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Waktu Mulai Dibuka (Opsional)
              </label>
              <input
                type="datetime-local"
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Waktu Selesai Ditutup (Opsional)
              </label>
              <input
                type="datetime-local"
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                className="input-field"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Batas Akhir Pengumpulan Khusus (Opsional)
              </label>
              <input
                type="datetime-local"
                value={form.submissionDeadline}
                onChange={(e) => setForm({ ...form, submissionDeadline: e.target.value })}
                className="input-field max-w-sm"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Kosongkan waktu mulai/selesai bila asesmen bersifat fleksibel (dapat langsung dikerjakan begitu dipublikasikan).
              </p>
            </div>

            <div className="md:col-span-2 pt-2 space-y-2.5 border-t border-slate-200">
              <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allowEarlyView}
                  onChange={(e) => setForm({ ...form, allowEarlyView: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-slate-800">Tampilkan di daftar peserta sebelum dimulai</strong>
                  <span className="block text-slate-500">
                    Peserta dapat melihat jadwal dan informasi asesmen, namun belum dapat membuka soal.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allowLateSubmit}
                  onChange={(e) => setForm({ ...form, allowLateSubmit: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-slate-800">Izinkan pengumpulan melewati batas waktu</strong>
                  <span className="block text-slate-500">
                    Aktifkan khusus untuk latihan formatif atau tugas mandiri yang longgar.
                  </span>
                </span>
              </label>
            </div>
          </div>
        )}

        {/* TAB 4: SOAL & BOBOT */}
        {activeTab === 'soal' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                Terpilih <strong className="text-[#0B1F3A]">{attachedQuestions.length}</strong> butir soal · Total bobot{' '}
                <strong className="text-[#0B1F3A] font-mono">{totalWeight}</strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRandomOpen(true)}
                  className="btn-secondary text-xs"
                  disabled={!form.subjectId}
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Pilih Soal Acak</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveQuestionsOnly}
                  className="btn-navy text-xs"
                  disabled={savingQuestions}
                >
                  {savingQuestions ? 'Menyimpan...' : 'Simpan Susunan Soal'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Left: Pool from Question Bank */}
              <div className="border border-slate-200 rounded-lg flex flex-col max-h-[420px]">
                <div className="p-3 border-b border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="text-xs font-semibold text-[#0B1F3A]">
                    Katalog Bank Soal ({filteredPool.length})
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={poolBankFilter}
                      onChange={(e) => setPoolBankFilter(e.target.value)}
                      className="input-field text-xs py-1.5"
                    >
                      <option value="all">Semua Bank Soal</option>
                      {banks
                        .filter((b) => !form.subjectId || b.subjectId === Number(form.subjectId))
                        .map((b) => (
                          <option key={b.id} value={String(b.id)}>
                            {b.name}
                          </option>
                        ))}
                    </select>
                    <select
                      value={poolTypeFilter}
                      onChange={(e) => setPoolTypeFilter(e.target.value)}
                      className="input-field text-xs py-1.5"
                    >
                      <option value="all">Semua Bentuk</option>
                      {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((qt) => (
                        <option key={qt} value={qt}>
                          {QUESTION_TYPE_LABELS[qt]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={poolSearch}
                    onChange={(e) => setPoolSearch(e.target.value)}
                    placeholder="Cari teks soal atau materi..."
                    className="input-field text-xs py-1.5"
                  />
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {!form.subjectId ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Pilih mata pelajaran pada tab Identitas terlebih dahulu.
                    </div>
                  ) : loadingPool ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Memuat bank soal...
                    </div>
                  ) : filteredPool.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Belum ada butir soal untuk mata pelajaran ini. Tambahkan di menu Bank Soal.
                    </div>
                  ) : (
                    filteredPool.map((q) => {
                      const already = attachedSet.has(q.id);
                      return (
                        <div key={q.id} className="p-3 flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] text-slate-500">
                              {QUESTION_TYPE_LABELS[q.questionType]} ·{' '}
                              {DIFFICULTY_LABELS[q.difficulty]}
                              {q.chapter ? ` · ${q.chapter}` : ''}
                            </div>
                            <div className="text-slate-800 mt-0.5 line-clamp-2">
                              <MathText text={q.prompt} />
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={already}
                            onClick={() => addQuestionToAssessment(q)}
                            className={`px-2.5 py-1 rounded text-[11px] font-medium shrink-0 ${
                              already
                                ? 'bg-slate-100 text-slate-400 cursor-default'
                                : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                            }`}
                          >
                            {already ? 'Terpilih' : '+ Tambah'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: Attached Questions */}
              <div className="border border-slate-200 rounded-lg flex flex-col max-h-[420px]">
                <div className="p-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0B1F3A]">
                    Susunan Soal Asesmen ({attachedQuestions.length})
                  </span>
                  {attachedQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAttachedQuestions([])}
                      className="text-[11px] text-red-600 hover:underline"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {attachedQuestions.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Belum ada soal dipilih. Klik &ldquo;+ Tambah&rdquo; di sebelah kiri atau gunakan &ldquo;Pilih Soal Acak&rdquo;.
                    </div>
                  ) : (
                    attachedQuestions.map((q, idx) => (
                      <div key={q.questionId} className="p-3 flex items-start gap-2.5 text-xs">
                        <div className="w-6 h-6 rounded bg-[#0B1F3A] text-white text-[11px] font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] text-slate-500">
                            {QUESTION_TYPE_LABELS[q.questionType]} ·{' '}
                            {DIFFICULTY_LABELS[q.difficulty]}
                          </div>
                          <div className="text-slate-800 mt-0.5 line-clamp-2">
                            <MathText text={q.prompt} />
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            max={1000}
                            value={q.weight}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setAttachedQuestions((prev) =>
                                prev.map((it) =>
                                  it.questionId === q.questionId ? { ...it, weight: val } : it
                                )
                              );
                            }}
                            title="Bobot skor"
                            className="w-14 px-1.5 py-1 text-xs font-mono text-right border border-slate-300 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            title="Naikkan urutan"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, 1)}
                            disabled={idx === attachedQuestions.length - 1}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            title="Turunkan urutan"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeQuestionFromAssessment(q.questionId)}
                            className="p-1 text-slate-400 hover:text-red-600"
                            title="Keluarkan soal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: KEAMANAN & PENILAIAN */}
        {activeTab === 'keamanan' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            {/* Security */}
            <div className="space-y-3.5">
              <h4 className="font-semibold text-[#0B1F3A] border-b border-slate-200 pb-1.5">
                Keamanan &amp; Pelaksanaan CBT
              </h4>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.requireToken}
                  onChange={(e) => setForm({ ...form, requireToken: e.target.checked })}
                />
                <span className="font-medium text-slate-800">Wajibkan Token Ujian saat mulai</span>
              </label>

              <div>
                <label className="block text-slate-600 mb-1">Token Asesmen</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={form.token}
                    onChange={(e) => setForm({ ...form, token: e.target.value.toUpperCase() })}
                    placeholder="Otomatis saat disimpan"
                    maxLength={12}
                    className="input-field font-mono uppercase tracking-wider"
                  />
                  {editingId && (
                    <button
                      type="button"
                      onClick={handleRegenerateToken}
                      className="btn-secondary text-xs shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak</span>
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1">Batas Percobaan (Maksimal)</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={form.maxAttempts}
                  onChange={(e) =>
                    setForm({ ...form, maxAttempts: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="input-field w-32 tabular-nums"
                />
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.shuffleQuestions}
                    onChange={(e) => setForm({ ...form, shuffleQuestions: e.target.checked })}
                  />
                  <span>Acak urutan butir soal per peserta</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.shuffleOptions}
                    onChange={(e) => setForm({ ...form, shuffleOptions: e.target.checked })}
                  />
                  <span>Acak urutan opsi jawaban (PG / PG Kompleks)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.singleDevice}
                    onChange={(e) => setForm({ ...form, singleDevice: e.target.checked })}
                  />
                  <span>Batasi satu perangkat aktif per sesi</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoSubmitOnTimeout}
                    onChange={(e) => setForm({ ...form, autoSubmitOnTimeout: e.target.checked })}
                  />
                  <span>Kumpulkan jawaban otomatis saat waktu habis</span>
                </label>
              </div>
            </div>

            {/* Scoring */}
            <div className="space-y-3.5">
              <h4 className="font-semibold text-[#0B1F3A] border-b border-slate-200 pb-1.5">
                Sistem Penskoran &amp; Publikasi Nilai
              </h4>

              <div>
                <label className="block text-slate-600 mb-1">Metode Perhitungan Nilai</label>
                <select
                  value={form.scoringSystem}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      scoringSystem: e.target.value as 'weighted_100' | 'raw_sum',
                    })
                  }
                  className="input-field"
                >
                  <option value="weighted_100">Skala Konversi Berbobot (0 – Nilai Maksimal)</option>
                  <option value="raw_sum">Jumlah Skor Mentah (Akumulasi Bobot Soal)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">Nilai Maksimal</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={form.maxScore}
                    onChange={(e) =>
                      setForm({ ...form, maxScore: Number(e.target.value) || 100 })
                    }
                    className="input-field tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">KKM / KKTP</label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={form.passingScore}
                    onChange={(e) =>
                      setForm({ ...form, passingScore: Number(e.target.value) || 75 })
                    }
                    className="input-field tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1">
                  Penskoran Pilihan Ganda Kompleks
                </label>
                <select
                  value={form.pgKompleksMethod}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      pgKompleksMethod: e.target.value as 'exact' | 'partial' | 'proportional',
                    })
                  }
                  className="input-field"
                >
                  <option value="partial">Parsial — (Benar - Salah) / Total Kunci</option>
                  <option value="proportional">Proporsional — penalti ringan 0,5 per opsi salah</option>
                  <option value="exact">Mutlak — harus tepat semua opsi benar</option>
                </select>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.showScoreToStudent}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        showScoreToStudent: e.target.checked,
                        showAnswersToStudent: e.target.checked ? form.showAnswersToStudent : false,
                      })
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-800">Tampilkan nilai kepada peserta didik</strong>
                    <span className="block text-slate-500">
                      Jika dinonaktifkan, nilai tetap tersembunyi hingga Anda mempublikasikannya.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.showAnswersToStudent}
                    disabled={!form.showScoreToStudent}
                    onChange={(e) =>
                      setForm({ ...form, showAnswersToStudent: e.target.checked })
                    }
                    className="mt-0.5 disabled:opacity-40"
                  />
                  <span className={!form.showScoreToStudent ? 'opacity-50' : ''}>
                    <strong className="text-slate-800">Tampilkan pembahasan &amp; kunci jawaban</strong>
                    <span className="block text-slate-500">
                      Hanya aktif setelah nilai dipublikasikan dan peserta selesai mengerjakan.
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Random Pick Sub-Modal */}
      <Modal
        open={randomOpen}
        onClose={() => setRandomOpen(false)}
        title="Pilih Soal Acak Berdasarkan Kriteria"
        maxWidth="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRandomOpen(false)}
              className="btn-secondary text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleRandomPick}
              disabled={pickingRandom}
              className="btn-primary text-xs"
            >
              {pickingRandom ? 'Memilih...' : 'Ambil Soal Acak'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Bank Soal (Opsional)</label>
            <select
              value={randBankId}
              onChange={(e) => setRandBankId(e.target.value)}
              className="input-field"
            >
              <option value="">Semua Bank Soal Mapel Ini</option>
              {banks
                .filter((b) => !form.subjectId || b.subjectId === Number(form.subjectId))
                .map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Bentuk Soal</label>
              <select
                value={randType}
                onChange={(e) => setRandType(e.target.value)}
                className="input-field"
              >
                <option value="all">Semua Bentuk</option>
                {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((qt) => (
                  <option key={qt} value={qt}>
                    {QUESTION_TYPE_LABELS[qt]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tingkat Kesulitan</label>
              <select
                value={randDiff}
                onChange={(e) => setRandDiff(e.target.value)}
                className="input-field"
              >
                <option value="all">Semua</option>
                <option value="mudah">Mudah</option>
                <option value="sedang">Sedang</option>
                <option value="sulit">Sulit</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Filter Materi / Bab</label>
            <input
              type="text"
              value={randChapter}
              onChange={(e) => setRandChapter(e.target.value)}
              placeholder="Kosongkan untuk semua materi"
              className="input-field"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Jumlah Soal Diambil</label>
            <input
              type="number"
              min={1}
              max={200}
              value={randCount}
              onChange={(e) => setRandCount(Number(e.target.value) || 5)}
              className="input-field w-28 tabular-nums"
            />
          </div>
          <label className="flex items-center gap-2 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={randReplace}
              onChange={(e) => setRandReplace(e.target.checked)}
            />
            <span>Ganti semua soal yang sudah terpasang saat ini</span>
          </label>
        </div>
      </Modal>

      {/* Wakasek Kurikulum Approval Modal */}
      <Modal
        open={Boolean(approvalTarget)}
        onClose={() => setApprovalTarget(null)}
        title="Tinjauan Persetujuan Asesmen"
        subtitle={
          approvalTarget
            ? `${approvalTarget.title} · ${approvalTarget.teacherName}`
            : undefined
        }
        maxWidth="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => handleApprovalDecision('return')}
              disabled={approvalSaving}
              className="btn-danger text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Kembalikan</span>
            </button>
            <button
              type="button"
              onClick={() => handleApprovalDecision('approve')}
              disabled={approvalSaving}
              className="btn-navy text-xs"
            >
              Setujui Saja
            </button>
            <button
              type="button"
              onClick={() => handleApprovalDecision('publish')}
              disabled={approvalSaving}
              className="btn-primary text-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Setujui &amp; Publikasikan</span>
            </button>
          </>
        }
      >
        {approvalTarget && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <div className="text-slate-500">Mata Pelajaran</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {approvalTarget.subjectName} (Kelas {approvalTarget.gradeLevel})
                </div>
              </div>
              <div>
                <div className="text-slate-500">Kategori &amp; Jenis</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {approvalTarget.category === 'formatif' ? 'Formatif' : 'Sumatif'} ·{' '}
                  {approvalTarget.subType}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Jumlah Soal &amp; Durasi</div>
                <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {approvalTarget.attachedQuestions} soal · {approvalTarget.durationMinutes} menit
                </div>
              </div>
              <div>
                <div className="text-slate-500">Peserta Terdaftar</div>
                <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {approvalTarget.participantCount} siswa
                </div>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Catatan / Masukan Wakasek Kurikulum (Opsional)
              </label>
              <textarea
                rows={3}
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder="Tuliskan catatan revisi bila asesmen dikembalikan..."
                className="input-field"
              />
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Hapus Asesmen"
        message={`Anda yakin ingin menghapus asesmen "${deleteTarget?.title || ''}"? Seluruh jadwal, peserta, dan lembar jawaban terkait juga akan terhapus permanen.`}
        confirmLabel="Hapus Permanen"
        danger
        loading={deleting}
      />
    </div>
  );
};
