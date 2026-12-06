import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Copy,
  Upload,
  Download,
  FileSpreadsheet,
  Search,
  ImagePlus,
  Volume2,
  Table2,
  Lock,
  Globe,
  Eye,
  X,
} from 'lucide-react';
import { apiDownloadFile, apiFetch, fileToBase64 } from '../../lib/api.ts';
import {
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  type DifficultyLevel,
  type QuestionType,
} from '../../types/sipena.ts';
import {
  AuthMedia,
  ConfirmDialog,
  EmptyState,
  MathText,
  Modal,
  useToast,
} from '../ui/Common.tsx';

interface SubjectOption {
  id: number;
  code: string;
  name: string;
}

interface BankRow {
  id: number;
  name: string;
  subjectId: number;
  subjectName: string;
  subjectCode: string;
  gradeLevel: 'VII' | 'VIII' | 'IX';
  semesterName: 'Ganjil' | 'Genap';
  description: string;
  visibility: 'private' | 'shared';
  ownerId: number;
  ownerName: string;
  questionCount: number;
  canEdit: boolean;
}

interface LearningObjectiveRow {
  id: number;
  subjectId: number;
  subjectName: string;
  gradeLevel: 'VII' | 'VIII' | 'IX';
  semesterName: 'Ganjil' | 'Genap';
  code: string;
  chapter: string;
  description: string;
}

interface QuestionItem {
  id: number;
  bankId: number;
  bankName: string;
  bankVisibility: string;
  subjectId: number;
  subjectName: string;
  learningObjectiveId: number | null;
  loCode: string | null;
  gradeLevel: string;
  semesterName: string;
  chapter: string;
  indicator: string;
  cognitiveLevel: string;
  questionType: QuestionType;
  difficulty: DifficultyLevel;
  prompt: string;
  tableData: { headers: string[]; rows: string[][] } | null;
  correctAnswer: unknown;
  scoringMethod: 'exact' | 'partial' | 'proportional';
  explanation: string;
  weight: number;
  caseSensitive: boolean;
  canEdit: boolean;
  options: Array<{
    id?: number;
    label: string;
    content: string;
    matchTarget: string;
    isCorrect: boolean;
  }>;
  media: Array<{
    id: number;
    mediaType: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    caption: string;
  }>;
  rubrics: Array<{
    id?: number;
    criteria: string;
    description: string;
    maxScore: number;
  }>;
}

const MATH_SYMBOLS = [
  '×',
  '÷',
  '±',
  '≠',
  '≤',
  '≥',
  '≈',
  '√',
  'π',
  '°',
  '²',
  '³',
  'α',
  'β',
  'θ',
  'Δ',
  '∑',
  '∞',
  '½',
  '¼',
  '¾',
];

const LATEX_SNIPPETS = [
  { label: 'Pecahan', code: '$\\frac{a}{b}$' },
  { label: 'Akar', code: '$\\sqrt{x}$' },
  { label: 'Pangkat', code: '$x^{2}$' },
  { label: 'Indeks', code: '$x_{1}$' },
  { label: 'Blok Rumus', code: '$$\nax^2 + bx + c = 0\n$$' },
];

export const QuestionBankView: React.FC = () => {
  const { toast } = useToast();
  const [subTab, setSubTab] = useState<'banks' | 'questions' | 'tp'>('banks');
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [banks, setBanks] = useState<BankRow[]>([]);
  const [los, setLos] = useState<LearningObjectiveRow[]>([]);
  const [items, setItems] = useState<QuestionItem[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [diffFilter, setDiffFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  // Modals
  const [bankModal, setBankModal] = useState<Partial<BankRow> | null>(null);
  const [loModal, setLoModal] = useState<Partial<LearningObjectiveRow> | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingQ, setEditingQ] = useState<QuestionItem | null>(null);
  const [previewQ, setPreviewQ] = useState<QuestionItem | null>(null);
  const [confirmDel, setConfirmDel] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const importRef = useRef<HTMLInputElement>(null);
  const [importBankId, setImportBankId] = useState<number | null>(null);

  const loadBase = useCallback(async () => {
    try {
      const [s, b, l] = await Promise.all([
        apiFetch<SubjectOption[]>('/api/master/subjects'),
        apiFetch<BankRow[]>('/api/questions/banks'),
        apiFetch<LearningObjectiveRow[]>('/api/questions/learning-objectives'),
      ]);
      setSubjects(s);
      setBanks(b);
      setLos(l);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat data bank soal.', 'error');
    }
  }, [toast]);

  const loadQuestions = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedBankId) qs.set('bankId', String(selectedBankId));
      if (subjectFilter !== 'all') qs.set('subjectId', subjectFilter);
      if (typeFilter !== 'all') qs.set('questionType', typeFilter);
      if (diffFilter !== 'all') qs.set('difficulty', diffFilter);
      if (search.trim()) qs.set('search', search.trim());
      const rows = await apiFetch<QuestionItem[]>(`/api/questions/items?${qs.toString()}`);
      setItems(rows);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat butir soal.', 'error');
    }
  }, [selectedBankId, subjectFilter, typeFilter, diffFilter, search, toast]);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (subTab === 'questions') loadQuestions();
  }, [subTab, loadQuestions]);

  const handleImportQuestions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !importBankId) return;
    try {
      const fileBase64 = await fileToBase64(file);
      const res = await apiFetch<{ imported: number; totalRows: number; errors: string[] }>(
        `/api/questions/banks/${importBankId}/import`,
        { method: 'POST', body: JSON.stringify({ fileBase64 }) }
      );
      toast(
        `Berhasil mengimpor ${res.imported} dari ${res.totalRows} soal.${
          res.errors.length ? ` (${res.errors.length} dilewati)` : ''
        }`,
        'success'
      );
      await loadBase();
      if (subTab === 'questions') await loadQuestions();
    } catch (err: unknown) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <input
        ref={importRef}
        type="file"
        accept=".xlsx"
        onChange={handleImportQuestions}
        className="hidden"
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A] tracking-tight">Bank Soal Terpadu</h2>
          <p className="text-xs text-slate-500 mt-1">
            Kelola bank soal pribadi maupun bersama sekolah, tujuan pembelajaran, dan 6 bentuk soal
            dengan dukungan gambar, audio, tabel, serta rumus matematika.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              apiDownloadFile('/api/questions/excel/template', 'template_bank_soal_sipena.xlsx').catch(
                (e) => toast(e.message, 'error')
              )
            }
            className="btn-secondary"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Template Soal Excel</span>
          </button>
          {subTab === 'banks' && (
            <button
              type="button"
              onClick={() =>
                setBankModal({
                  name: '',
                  subjectId: subjects[0]?.id,
                  gradeLevel: 'VII',
                  semesterName: 'Ganjil',
                  visibility: 'private',
                  description: '',
                })
              }
              disabled={subjects.length === 0}
              className="btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Bank Soal</span>
            </button>
          )}
          {subTab === 'questions' && (
            <button
              type="button"
              onClick={() => {
                setEditingQ(null);
                setEditorOpen(true);
              }}
              disabled={banks.filter((b) => b.canEdit).length === 0}
              className="btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Butir Soal</span>
            </button>
          )}
          {subTab === 'tp' && (
            <button
              type="button"
              onClick={() =>
                setLoModal({
                  subjectId: subjects[0]?.id,
                  gradeLevel: 'VII',
                  semesterName: 'Ganjil',
                  code: '',
                  chapter: '',
                  description: '',
                })
              }
              disabled={subjects.length === 0}
              className="btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Tujuan Pembelajaran</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {[
          { key: 'banks', label: 'Daftar Bank Soal', count: banks.length },
          {
            key: 'questions',
            label: selectedBankId
              ? `Butir Soal (${banks.find((b) => b.id === selectedBankId)?.name || ''})`
              : 'Semua Butir Soal',
            count: subTab === 'questions' ? items.length : undefined,
          },
          { key: 'tp', label: 'Tujuan Pembelajaran (TP)', count: los.length },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key as typeof subTab)}
            className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
              subTab === t.key
                ? 'border-[#1D4ED8] text-[#0B1F3A] font-semibold'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="ml-1.5 text-[11px] font-mono tabular-nums text-slate-400">
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: QUESTION BANKS */}
      {subTab === 'banks' && (
        <>
          {subjects.length === 0 ? (
            <EmptyState
              title="Mata pelajaran belum tersedia"
              description="Tambahkan mata pelajaran terlebih dahulu melalui menu Master Data sebelum membuat bank soal."
            />
          ) : banks.length === 0 ? (
            <EmptyState
              title="Belum ada bank soal"
              description="Buat bank soal pribadi atau bank soal bersama sekolah untuk mulai menyusun dan mengimpor butir soal."
              action={
                <button
                  type="button"
                  onClick={() =>
                    setBankModal({
                      name: '',
                      subjectId: subjects[0]?.id,
                      gradeLevel: 'VII',
                      semesterName: 'Ganjil',
                      visibility: 'private',
                    })
                  }
                  className="btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Buat Bank Soal Pertama</span>
                </button>
              }
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">Nama Bank Soal</th>
                    <th className="text-left font-semibold px-4 py-3">Mapel &amp; Tingkat</th>
                    <th className="text-left font-semibold px-4 py-3">Visibilitas</th>
                    <th className="text-left font-semibold px-4 py-3">Pemilik</th>
                    <th className="text-right font-semibold px-4 py-3">Jumlah Soal</th>
                    <th className="text-right font-semibold px-5 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {banks.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBankId(b.id);
                            setSubTab('questions');
                          }}
                          className="font-semibold text-[#0B1F3A] hover:text-[#1D4ED8] text-left"
                        >
                          {b.name}
                        </button>
                        {b.description && (
                          <div className="text-xs text-slate-500 truncate max-w-sm mt-0.5">
                            {b.description}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div className="font-medium">{b.subjectName}</div>
                        <div className="text-slate-500">
                          Kelas {b.gradeLevel} · Semester {b.semesterName}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-700">
                          {b.visibility === 'shared' ? (
                            <>
                              <Globe className="w-3.5 h-3.5 text-[#1D4ED8]" />
                              <span>Bersama Sekolah</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5 text-slate-400" />
                              <span>Pribadi</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{b.ownerName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B1F3A]">
                        {b.questionCount}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBankId(b.id);
                              setSubTab('questions');
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded"
                          >
                            Buka Soal
                          </button>
                          {b.canEdit && (
                            <button
                              type="button"
                              title="Impor Excel ke bank ini"
                              onClick={() => {
                                setImportBankId(b.id);
                                if (importRef.current) {
                                  importRef.current.value = '';
                                  importRef.current.click();
                                }
                              }}
                              className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                            >
                              <Upload className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Unduh Bank Soal Excel"
                            onClick={() =>
                              apiDownloadFile(
                                `/api/questions/banks/${b.id}/export`,
                                `bank_soal_${b.id}.xlsx`
                              ).catch((e) => toast(e.message, 'error'))
                            }
                            className="p-1.5 text-slate-500 hover:text-emerald-700"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {b.canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => setBankModal(b)}
                                className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDel({
                                    title: 'Hapus Bank Soal',
                                    message: `Hapus bank soal "${b.name}" beserta seluruh ${b.questionCount} butir soal di dalamnya?`,
                                    action: async () => {
                                      await apiFetch(`/api/questions/banks/${b.id}`, {
                                        method: 'DELETE',
                                      });
                                      toast('Bank soal dihapus.', 'success');
                                      if (selectedBankId === b.id) setSelectedBankId(null);
                                      await loadBase();
                                    },
                                  })
                                }
                                className="p-1.5 text-slate-500 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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
          )}
        </>
      )}

      {/* TAB 2: QUESTIONS LIST */}
      {subTab === 'questions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari teks soal, materi, atau indikator..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={selectedBankId ?? 'all'}
              onChange={(e) =>
                setSelectedBankId(e.target.value === 'all' ? null : Number(e.target.value))
              }
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Semua Bank Soal</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.questionCount})
                </option>
              ))}
            </select>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Semua Mapel</option>
              {subjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Semua Bentuk Soal</option>
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((k) => (
                <option key={k} value={k}>
                  {QUESTION_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
            <select
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Semua Kesulitan</option>
              <option value="mudah">Mudah</option>
              <option value="sedang">Sedang</option>
              <option value="sulit">Sulit</option>
            </select>
          </div>

          {items.length === 0 ? (
            <EmptyState
              title="Belum ada butir soal"
              description="Tambahkan soal satu per satu menggunakan editor soal 6 bentuk atau impor dari file Excel."
              action={
                banks.filter((b) => b.canEdit).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQ(null);
                      setEditorOpen(true);
                    }}
                    className="btn-primary"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Buat Soal Baru</span>
                  </button>
                )
              }
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {items.map((q, idx) => (
                <div key={q.id} className="p-4 sm:p-5 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mb-1.5">
                        <span className="font-mono font-semibold text-[#0B1F3A]">#{idx + 1}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#1D4ED8]">
                          {QUESTION_TYPE_LABELS[q.questionType]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{DIFFICULTY_LABELS[q.difficulty]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Bobot {q.weight}</span>
                        {q.cognitiveLevel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{q.cognitiveLevel}</span>
                          </>
                        )}
                        {q.chapter && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{q.chapter}</span>
                          </>
                        )}
                        {q.loCode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-700">TP {q.loCode}</span>
                          </>
                        )}
                      </div>
                      <div className="text-sm text-slate-900 leading-relaxed line-clamp-3">
                        <MathText text={q.prompt} />
                      </div>
                      {q.media.length > 0 && (
                        <div className="text-[11px] text-slate-400 mt-1.5">
                          Lampiran media: {q.media.map((m) => m.fileName).join(', ')}
                        </div>
                      )}
                      {q.tableData && (
                        <div className="text-[11px] text-slate-400 mt-1">
                          Memuat tabel data ({q.tableData.rows.length} baris)
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewQ(q)}
                        title="Pratinjau Soal"
                        className="p-1.5 text-slate-500 hover:text-[#0B1F3A] rounded"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const ownBank = q.canEdit
                              ? q.bankId
                              : banks.find((b) => b.canEdit)?.id;
                            if (!ownBank) {
                              toast('Buat bank soal pribadi terlebih dahulu untuk menyalin.', 'info');
                              return;
                            }
                            await apiFetch(`/api/questions/items/${q.id}/duplicate`, {
                              method: 'POST',
                              body: JSON.stringify({ targetBankId: ownBank }),
                            });
                            toast('Soal berhasil digandakan.', 'success');
                            await loadQuestions();
                            await loadBase();
                          } catch (err: unknown) {
                            toast((err as Error).message, 'error');
                          }
                        }}
                        title="Gandakan Soal"
                        className="p-1.5 text-slate-500 hover:text-[#1D4ED8] rounded"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      {q.canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingQ(q);
                              setEditorOpen(true);
                            }}
                            title="Edit Soal"
                            className="p-1.5 text-slate-500 hover:text-[#1D4ED8] rounded"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDel({
                                title: 'Hapus Butir Soal',
                                message: 'Yakin menghapus butir soal ini secara permanen?',
                                action: async () => {
                                  await apiFetch(`/api/questions/items/${q.id}`, {
                                    method: 'DELETE',
                                  });
                                  toast('Soal dihapus.', 'success');
                                  await loadQuestions();
                                  await loadBase();
                                },
                              })
                            }
                            title="Hapus Soal"
                            className="p-1.5 text-slate-500 hover:text-red-600 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TUJUAN PEMBELAJARAN */}
      {subTab === 'tp' && (
        <>
          {los.length === 0 ? (
            <EmptyState
              title="Belum ada Tujuan Pembelajaran (TP)"
              description="Hubungkan butir soal dengan Tujuan Pembelajaran agar sistem dapat menghasilkan analisis ketercapaian TP secara otomatis."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">Kode TP</th>
                    <th className="text-left font-semibold px-4 py-3">Mapel &amp; Kelas</th>
                    <th className="text-left font-semibold px-4 py-3">Materi / Bab</th>
                    <th className="text-left font-semibold px-4 py-3">Deskripsi Tujuan Pembelajaran</th>
                    <th className="text-right font-semibold px-5 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {los.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-[#0B1F3A]">
                        {l.code}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div>{l.subjectName}</div>
                        <div className="text-slate-400">
                          Kelas {l.gradeLevel} · {l.semesterName}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{l.chapter || '-'}</td>
                      <td className="px-4 py-3 text-xs text-slate-800 max-w-md leading-relaxed">
                        {l.description}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setLoModal(l)}
                            className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDel({
                                title: 'Hapus Tujuan Pembelajaran',
                                message: `Hapus TP ${l.code}?`,
                                action: async () => {
                                  await apiFetch(`/api/questions/learning-objectives/${l.id}`, {
                                    method: 'DELETE',
                                  });
                                  toast('TP dihapus.', 'success');
                                  await loadBase();
                                },
                              })
                            }
                            className="p-1.5 text-slate-500 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* BANK MODAL */}
      <Modal
        open={Boolean(bankModal)}
        onClose={() => setBankModal(null)}
        title={bankModal?.id ? 'Edit Bank Soal' : 'Buat Bank Soal Baru'}
        maxWidth="max-w-md"
      >
        {bankModal && (
          <form
            className="space-y-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const payload = {
                  name: bankModal.name,
                  subjectId: Number(bankModal.subjectId),
                  gradeLevel: bankModal.gradeLevel || 'VII',
                  semesterName: bankModal.semesterName || 'Ganjil',
                  visibility: bankModal.visibility || 'private',
                  description: bankModal.description || '',
                };
                if (bankModal.id) {
                  await apiFetch(`/api/questions/banks/${bankModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                } else {
                  await apiFetch('/api/questions/banks', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                }
                toast('Bank soal disimpan.', 'success');
                setBankModal(null);
                await loadBase();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Bank Soal *
              </label>
              <input
                type="text"
                required
                placeholder="Contoh: Bank Soal Matematika Kelas VII"
                value={bankModal.name || ''}
                onChange={(e) => setBankModal({ ...bankModal, name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mata Pelajaran *
              </label>
              <select
                required
                value={bankModal.subjectId ?? ''}
                onChange={(e) => setBankModal({ ...bankModal, subjectId: Number(e.target.value) })}
                className="input-field"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelas *</label>
                <select
                  value={bankModal.gradeLevel || 'VII'}
                  onChange={(e) =>
                    setBankModal({
                      ...bankModal,
                      gradeLevel: e.target.value as 'VII' | 'VIII' | 'IX',
                    })
                  }
                  className="input-field"
                >
                  <option value="VII">VII</option>
                  <option value="VIII">VIII</option>
                  <option value="IX">IX</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Semester *</label>
                <select
                  value={bankModal.semesterName || 'Ganjil'}
                  onChange={(e) =>
                    setBankModal({
                      ...bankModal,
                      semesterName: e.target.value as 'Ganjil' | 'Genap',
                    })
                  }
                  className="input-field"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Visibilitas</label>
              <select
                value={bankModal.visibility || 'private'}
                onChange={(e) =>
                  setBankModal({
                    ...bankModal,
                    visibility: e.target.value as 'private' | 'shared',
                  })
                }
                className="input-field"
              >
                <option value="private">Bank Soal Pribadi (hanya Anda &amp; Admin)</option>
                <option value="shared">Bank Soal Bersama Sekolah</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Deskripsi</label>
              <textarea
                rows={2}
                value={bankModal.description || ''}
                onChange={(e) => setBankModal({ ...bankModal, description: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBankModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* LEARNING OBJECTIVE MODAL */}
      <Modal
        open={Boolean(loModal)}
        onClose={() => setLoModal(null)}
        title={loModal?.id ? 'Edit Tujuan Pembelajaran' : 'Tambah Tujuan Pembelajaran'}
        maxWidth="max-w-md"
      >
        {loModal && (
          <form
            className="space-y-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const payload = {
                  subjectId: Number(loModal.subjectId),
                  gradeLevel: loModal.gradeLevel || 'VII',
                  semesterName: loModal.semesterName || 'Ganjil',
                  code: loModal.code || '',
                  chapter: loModal.chapter || '',
                  description: loModal.description || '',
                };
                if (loModal.id) {
                  await apiFetch(`/api/questions/learning-objectives/${loModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                } else {
                  await apiFetch('/api/questions/learning-objectives', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                }
                toast('Tujuan pembelajaran disimpan.', 'success');
                setLoModal(null);
                await loadBase();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mata Pelajaran *</label>
              <select
                required
                value={loModal.subjectId ?? ''}
                onChange={(e) => setLoModal({ ...loModal, subjectId: Number(e.target.value) })}
                className="input-field"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kode TP *</label>
                <input
                  type="text"
                  required
                  placeholder="TP.7.1"
                  value={loModal.code || ''}
                  onChange={(e) => setLoModal({ ...loModal, code: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                <select
                  value={loModal.gradeLevel || 'VII'}
                  onChange={(e) =>
                    setLoModal({
                      ...loModal,
                      gradeLevel: e.target.value as 'VII' | 'VIII' | 'IX',
                    })
                  }
                  className="input-field"
                >
                  <option value="VII">VII</option>
                  <option value="VIII">VIII</option>
                  <option value="IX">IX</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
                <select
                  value={loModal.semesterName || 'Ganjil'}
                  onChange={(e) =>
                    setLoModal({
                      ...loModal,
                      semesterName: e.target.value as 'Ganjil' | 'Genap',
                    })
                  }
                  className="input-field"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Materi / Bab</label>
              <input
                type="text"
                value={loModal.chapter || ''}
                onChange={(e) => setLoModal({ ...loModal, chapter: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Deskripsi Tujuan Pembelajaran *
              </label>
              <textarea
                rows={3}
                required
                value={loModal.description || ''}
                onChange={(e) => setLoModal({ ...loModal, description: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setLoModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* RICH 6-TYPE QUESTION EDITOR MODAL */}
      {editorOpen && (
        <QuestionEditorModal
          open={editorOpen}
          initial={editingQ}
          defaultBankId={selectedBankId || banks.find((b) => b.canEdit)?.id || 0}
          editableBanks={banks.filter((b) => b.canEdit)}
          learningObjectives={los}
          onClose={() => setEditorOpen(false)}
          onSaved={async () => {
            setEditorOpen(false);
            await loadBase();
            await loadQuestions();
          }}
        />
      )}

      {/* PREVIEW MODAL */}
      <Modal
        open={Boolean(previewQ)}
        onClose={() => setPreviewQ(null)}
        title={previewQ ? `Pratinjau · ${QUESTION_TYPE_LABELS[previewQ.questionType]}` : ''}
        subtitle={
          previewQ
            ? `${previewQ.subjectName} · Kelas ${previewQ.gradeLevel} · ${DIFFICULTY_LABELS[previewQ.difficulty]} · Bobot ${previewQ.weight}`
            : ''
        }
        maxWidth="max-w-2xl"
      >
        {previewQ && (
          <div className="space-y-4 text-sm">
            {previewQ.media.map((m) => (
              <AuthMedia
                key={m.id}
                mediaId={m.id}
                mediaType={m.mediaType}
                fileName={m.fileName}
                caption={m.caption}
              />
            ))}
            <div className="text-slate-900 leading-relaxed">
              <MathText text={previewQ.prompt} />
            </div>
            {previewQ.tableData && previewQ.tableData.headers.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-300">
                  <thead className="bg-slate-100">
                    <tr>
                      {previewQ.tableData.headers.map((h, i) => (
                        <th key={i} className="border border-slate-300 px-3 py-1.5 text-left font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewQ.tableData.rows.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci} className="border border-slate-300 px-3 py-1.5">
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {previewQ.options.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {previewQ.options.map((o, i) => (
                  <div
                    key={i}
                    className={`px-3 py-2 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                      o.isCorrect && previewQ.questionType !== 'menjodohkan'
                        ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950 font-medium'
                        : 'border-slate-200 bg-slate-50/40 text-slate-700'
                    }`}
                  >
                    <div>
                      <span className="font-mono font-semibold mr-2">{o.label}.</span>
                      <MathText text={o.content} />
                    </div>
                    {previewQ.questionType === 'menjodohkan' && (
                      <span className="font-medium text-[#1D4ED8] shrink-0">→ {o.matchTarget}</span>
                    )}
                    {previewQ.questionType === 'benar_salah' && (
                      <span className="font-mono shrink-0">{o.isCorrect ? 'Benar' : 'Salah'}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {previewQ.questionType === 'isian_singkat' && (
              <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 text-xs">
                <span className="font-semibold text-emerald-900">Kunci jawaban diterima: </span>
                <span className="font-mono">
                  {Array.isArray(previewQ.correctAnswer)
                    ? previewQ.correctAnswer.join(' | ')
                    : String(previewQ.correctAnswer ?? '-')}
                </span>
              </div>
            )}
            {previewQ.rubrics.length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <div className="text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Rubrik Penskoran Uraian
                </div>
                <table className="w-full text-xs border border-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="text-left px-2.5 py-1.5 border-b">Kriteria</th>
                      <th className="text-left px-2.5 py-1.5 border-b">Deskripsi</th>
                      <th className="text-right px-2.5 py-1.5 border-b">Skor Maks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewQ.rubrics.map((r, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        <td className="px-2.5 py-1.5 font-medium">{r.criteria}</td>
                        <td className="px-2.5 py-1.5 text-slate-600">{r.description}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{r.maxScore}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {previewQ.explanation && (
              <div className="border-t border-slate-200 pt-3 text-xs text-slate-600">
                <div className="font-semibold text-[#0B1F3A] mb-1">Pembahasan</div>
                <MathText text={previewQ.explanation} />
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDel)}
        onClose={() => setConfirmDel(null)}
        title={confirmDel?.title || ''}
        message={confirmDel?.message || ''}
        confirmLabel="Hapus"
        danger
        onConfirm={async () => {
          if (!confirmDel) return;
          try {
            await confirmDel.action();
          } catch (err: unknown) {
            toast((err as Error).message, 'error');
          } finally {
            setConfirmDel(null);
          }
        }}
      />
    </div>
  );
};

// --- RICH 6-TYPE QUESTION EDITOR MODAL ---
const QuestionEditorModal: React.FC<{
  open: boolean;
  initial: QuestionItem | null;
  defaultBankId: number;
  editableBanks: BankRow[];
  learningObjectives: LearningObjectiveRow[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}> = ({ open, initial, defaultBankId, editableBanks, learningObjectives, onClose, onSaved }) => {
  const { toast } = useToast();
  const [bankId, setBankId] = useState(initial?.bankId || defaultBankId);
  const [qType, setQType] = useState<QuestionType>(initial?.questionType || 'pg');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(initial?.difficulty || 'sedang');
  const [cognitiveLevel, setCognitiveLevel] = useState(initial?.cognitiveLevel || '');
  const [chapter, setChapter] = useState(initial?.chapter || '');
  const [indicator, setIndicator] = useState(initial?.indicator || '');
  const [loId, setLoId] = useState<number | null>(initial?.learningObjectiveId ?? null);
  const [weight, setWeight] = useState(initial?.weight ?? 1);
  const [scoringMethod, setScoringMethod] = useState<'exact' | 'partial' | 'proportional'>(
    initial?.scoringMethod || 'exact'
  );
  const [caseSensitive, setCaseSensitive] = useState(initial?.caseSensitive || false);
  const [prompt, setPrompt] = useState(initial?.prompt || '');
  const [explanation, setExplanation] = useState(initial?.explanation || '');
  const [showMathPreview, setShowMathPreview] = useState(false);

  // Table stimulus inside question
  const [tableData, setTableData] = useState<{ headers: string[]; rows: string[][] } | null>(
    initial?.tableData || null
  );

  // Options for PG, PG Kompleks, Benar-Salah (multi), Menjodohkan
  const [bsMode, setBsMode] = useState<'single' | 'multi'>(() => {
    if (
      initial?.questionType === 'benar_salah' &&
      initial.options.length >= 2 &&
      initial.options.some((o) => o.label !== 'B' && o.label !== 'S')
    ) {
      return 'multi';
    }
    return 'single';
  });
  const [singleBsAnswer, setSingleBsAnswer] = useState<boolean>(() => {
    if (typeof initial?.correctAnswer === 'boolean') return initial.correctAnswer;
    return true;
  });
  const [shortAnswers, setShortAnswers] = useState<string>(() => {
    if (Array.isArray(initial?.correctAnswer)) return initial.correctAnswer.join(' | ');
    if (typeof initial?.correctAnswer === 'string') return initial.correctAnswer;
    return '';
  });

  const [options, setOptions] = useState<
    Array<{ label: string; content: string; matchTarget: string; isCorrect: boolean }>
  >(() => {
    if (initial?.options && initial.options.length > 0) {
      return initial.options.map((o) => ({
        label: o.label,
        content: o.content,
        matchTarget: o.matchTarget || '',
        isCorrect: o.isCorrect,
      }));
    }
    return [
      { label: 'A', content: '', matchTarget: '', isCorrect: true },
      { label: 'B', content: '', matchTarget: '', isCorrect: false },
      { label: 'C', content: '', matchTarget: '', isCorrect: false },
      { label: 'D', content: '', matchTarget: '', isCorrect: false },
    ];
  });

  const [rubrics, setRubrics] = useState<
    Array<{ criteria: string; description: string; maxScore: number }>
  >(() => initial?.rubrics?.map((r) => ({ ...r })) || []);

  // Media attachments (uploaded right after saving if new, or immediately if editing)
  const [existingMedia, setExistingMedia] = useState(initial?.media || []);
  const [queuedMedia, setQueuedMedia] = useState<
    Array<{ mediaType: 'image' | 'audio'; fileName: string; mimeType: string; dataBase64: string; caption: string }>
  >([]);
  const [saving, setSaving] = useState(false);

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const currentBank = editableBanks.find((b) => b.id === bankId);
  const filteredLos = learningObjectives.filter(
    (l) => !currentBank || l.subjectId === currentBank.subjectId
  );

  const insertAtPrompt = (snippet: string) => {
    const el = promptRef.current;
    if (!el) {
      setPrompt((p) => p + snippet);
      return;
    }
    const start = el.selectionStart ?? prompt.length;
    const end = el.selectionEnd ?? prompt.length;
    const next = prompt.slice(0, start) + snippet + prompt.slice(end);
    setPrompt(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + snippet.length, start + snippet.length);
    }, 0);
  };

  const handleTypeChange = (nextType: QuestionType) => {
    setQType(nextType);
    if (nextType === 'pg' || nextType === 'pg_kompleks') {
      if (options.length < 2) {
        setOptions([
          { label: 'A', content: '', matchTarget: '', isCorrect: true },
          { label: 'B', content: '', matchTarget: '', isCorrect: false },
          { label: 'C', content: '', matchTarget: '', isCorrect: false },
          { label: 'D', content: '', matchTarget: '', isCorrect: false },
        ]);
      } else {
        setOptions(
          options.map((o, i) => ({
            ...o,
            label: String.fromCharCode(65 + i),
          }))
        );
      }
      if (nextType === 'pg_kompleks') setScoringMethod('partial');
    } else if (nextType === 'menjodohkan') {
      setOptions([
        { label: '1', content: '', matchTarget: '', isCorrect: true },
        { label: '2', content: '', matchTarget: '', isCorrect: true },
        { label: '3', content: '', matchTarget: '', isCorrect: true },
      ]);
      setScoringMethod('proportional');
    } else if (nextType === 'benar_salah' && bsMode === 'multi') {
      setOptions([
        { label: '1', content: '', matchTarget: '', isCorrect: true },
        { label: '2', content: '', matchTarget: '', isCorrect: false },
      ]);
    } else if (nextType === 'uraian' && rubrics.length === 0) {
      setRubrics([
        { criteria: 'Ketepatan konsep', description: 'Menjawab sesuai konsep utama', maxScore: weight },
      ]);
    }
  };

  const handleMediaPick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mediaType: 'image' | 'audio'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast('Ukuran media maksimal 5 MB.', 'error');
      return;
    }
    const base64 = await fileToBase64(file);
    if (initial?.id) {
      try {
        const saved = await apiFetch<QuestionItem['media'][number]>(
          `/api/questions/items/${initial.id}/media`,
          {
            method: 'POST',
            body: JSON.stringify({
              mediaType,
              fileName: file.name,
              mimeType: file.type,
              dataBase64: base64,
              caption: '',
            }),
          }
        );
        setExistingMedia((prev) => [...prev, saved]);
        toast('Media berhasil diunggah.', 'success');
      } catch (err: unknown) {
        toast((err as Error).message, 'error');
      }
    } else {
      setQueuedMedia((prev) => [
        ...prev,
        { mediaType, fileName: file.name, mimeType: file.type, dataBase64: base64, caption: '' },
      ]);
    }
    e.target.value = '';
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      toast('Teks pertanyaan wajib diisi.', 'error');
      return;
    }

    let finalOptions = options;
    let finalCorrect: unknown = null;

    if (qType === 'pg') {
      finalOptions = options.filter((o) => o.content.trim().length > 0).map((o, i) => ({
        ...o,
        label: String.fromCharCode(65 + i),
      }));
      if (finalOptions.length < 2) {
        toast('Pilihan ganda minimal memiliki 2 opsi jawaban.', 'error');
        return;
      }
      if (!finalOptions.some((o) => o.isCorrect)) {
        toast('Pilih 1 kunci jawaban benar untuk soal Pilihan Ganda.', 'error');
        return;
      }
      finalCorrect = finalOptions.find((o) => o.isCorrect)?.label || 'A';
    } else if (qType === 'pg_kompleks') {
      finalOptions = options.filter((o) => o.content.trim().length > 0).map((o, i) => ({
        ...o,
        label: String.fromCharCode(65 + i),
      }));
      if (finalOptions.length < 2 || !finalOptions.some((o) => o.isCorrect)) {
        toast('Tentukan minimal 1 jawaban benar pada Pilihan Ganda Kompleks.', 'error');
        return;
      }
      finalCorrect = finalOptions.filter((o) => o.isCorrect).map((o) => o.label);
    } else if (qType === 'benar_salah') {
      if (bsMode === 'single') {
        finalOptions = [
          { label: 'B', content: 'Benar', matchTarget: '', isCorrect: singleBsAnswer },
          { label: 'S', content: 'Salah', matchTarget: '', isCorrect: !singleBsAnswer },
        ];
        finalCorrect = singleBsAnswer;
      } else {
        finalOptions = options
          .filter((o) => o.content.trim().length > 0)
          .map((o, i) => ({ ...o, label: String(i + 1) }));
        if (finalOptions.length < 2) {
          toast('Isi minimal 2 pernyataan untuk Benar-Salah majemuk.', 'error');
          return;
        }
        finalCorrect = finalOptions.map((o) => ({ label: o.label, isCorrect: o.isCorrect }));
      }
    } else if (qType === 'menjodohkan') {
      finalOptions = options
        .filter((o) => o.content.trim().length > 0 && o.matchTarget.trim().length > 0)
        .map((o, i) => ({ ...o, label: String(i + 1), isCorrect: true }));
      if (finalOptions.length < 2) {
        toast('Soal menjodohkan minimal memiliki 2 pasangan lengkap.', 'error');
        return;
      }
      finalCorrect = finalOptions.map((o) => ({ left: o.content, right: o.matchTarget }));
    } else if (qType === 'isian_singkat') {
      finalOptions = [];
      const arr = shortAnswers
        .split(/[|;]/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (arr.length === 0) {
        toast('Masukkan minimal satu kunci jawaban isian singkat.', 'error');
        return;
      }
      finalCorrect = arr;
    } else if (qType === 'uraian') {
      finalOptions = [];
      finalCorrect = explanation || '';
    }

    setSaving(true);
    try {
      const payload = {
        bankId,
        learningObjectiveId: loId,
        chapter,
        indicator,
        cognitiveLevel,
        questionType: qType,
        difficulty,
        prompt,
        tableData,
        correctAnswer: finalCorrect,
        scoringMethod,
        explanation,
        weight: Number(weight) || 1,
        caseSensitive,
        options: finalOptions,
        rubrics: qType === 'uraian' ? rubrics.filter((r) => r.criteria.trim()) : [],
      };

      let savedId = initial?.id;
      if (initial?.id) {
        await apiFetch(`/api/questions/items/${initial.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const created = await apiFetch<{ id: number }>('/api/questions/items', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        savedId = created.id;
        for (const qm of queuedMedia) {
          await apiFetch(`/api/questions/items/${savedId}/media`, {
            method: 'POST',
            body: JSON.stringify(qm),
          });
        }
      }

      toast('Butir soal berhasil disimpan.', 'success');
      await onSaved();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan soal.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? 'Edit Butir Soal' : 'Editor Butir Soal Baru'}
      subtitle="Mendukung 6 bentuk soal, gambar, audio, tabel, dan persamaan matematika LaTeX ($...$)"
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSave} className="space-y-5">
        {/* Metadata Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Bank Soal *</label>
            <select
              disabled={Boolean(initial)}
              value={bankId}
              onChange={(e) => setBankId(Number(e.target.value))}
              className="input-field"
            >
              {editableBanks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} — Kelas {b.gradeLevel} ({b.semesterName})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bentuk Soal *</label>
            <select
              value={qType}
              onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
              className="input-field"
            >
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((k) => (
                <option key={k} value={k}>
                  {QUESTION_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kesulitan</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className="input-field"
              >
                <option value="mudah">Mudah</option>
                <option value="sedang">Sedang</option>
                <option value="sulit">Sulit</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bobot</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="100"
                value={weight}
                onChange={(e) => setWeight(Number(e.target.value))}
                className="input-field font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Materi / Bab</label>
            <input
              type="text"
              placeholder="Contoh: Aljabar Linear"
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Level Kognitif (opsional)
            </label>
            <select
              value={cognitiveLevel}
              onChange={(e) => setCognitiveLevel(e.target.value)}
              className="input-field"
            >
              <option value="">-- Opsional --</option>
              <option value="L1">L1 (Pemahaman)</option>
              <option value="L2">L2 (Penerapan)</option>
              <option value="L3">L3 (Penalaran / HOTS)</option>
              <option value="C1">C1 (Mengingat)</option>
              <option value="C2">C2 (Memahami)</option>
              <option value="C3">C3 (Menerapkan)</option>
              <option value="C4">C4 (Menganalisis)</option>
              <option value="C5">C5 (Mengevaluasi)</option>
              <option value="C6">C6 (Mencipta)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tujuan Pembelajaran (TP)
            </label>
            <select
              value={loId ?? ''}
              onChange={(e) => setLoId(e.target.value ? Number(e.target.value) : null)}
              className="input-field"
            >
              <option value="">-- Tidak dihubungkan --</option>
              {filteredLos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.description.slice(0, 75)}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Indikator Soal</label>
            <input
              type="text"
              placeholder="Disajikan stimulus ..., peserta didik dapat ..."
              value={indicator}
              onChange={(e) => setIndicator(e.target.value)}
              className="input-field"
            />
          </div>
        </div>

        {/* Prompt + Math Symbol Toolbar */}
        <div className="border-t border-slate-200 pt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#0B1F3A]">Pertanyaan / Stimulus *</label>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="btn-secondary py-1 px-2.5 text-[11px] cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Tambah Gambar</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleMediaPick(e, 'image')}
                  className="hidden"
                />
              </label>
              <label className="btn-secondary py-1 px-2.5 text-[11px] cursor-pointer">
                <Volume2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Tambah Audio</span>
                <input
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/ogg"
                  onChange={(e) => handleMediaPick(e, 'audio')}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  setTableData(
                    tableData
                      ? null
                      : {
                          headers: ['Kolom 1', 'Kolom 2', 'Kolom 3'],
                          rows: [
                            ['', '', ''],
                            ['', '', ''],
                          ],
                        }
                  )
                }
                className="btn-secondary py-1 px-2.5 text-[11px]"
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>{tableData ? 'Hapus Tabel' : 'Sisipkan Tabel'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowMathPreview((v) => !v)}
                className="btn-secondary py-1 px-2.5 text-[11px]"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showMathPreview ? 'Tutup Pratinjau' : 'Pratinjau Rumus'}</span>
              </button>
            </div>
          </div>

          {/* Compact Math Palette */}
          <div className="flex flex-wrap items-center gap-1 p-2 bg-slate-50 border border-slate-200 rounded-lg">
            {MATH_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => insertAtPrompt(sym)}
                className="w-6 h-6 text-xs font-mono bg-white border border-slate-200 rounded hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                {sym}
              </button>
            ))}
            <span className="mx-1 text-slate-300">|</span>
            {LATEX_SNIPPETS.map((sn) => (
              <button
                key={sn.label}
                type="button"
                onClick={() => insertAtPrompt(sn.code)}
                className="px-2 h-6 text-[11px] bg-white border border-slate-200 rounded hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                {sn.label}
              </button>
            ))}
          </div>

          <textarea
            ref={promptRef}
            rows={4}
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Tulis pertanyaan di sini. Gunakan $...$ untuk rumus matematika inline (contoh: $\\frac{1}{2} + \\sqrt{9}$)."
            className="input-field leading-relaxed"
          />

          {showMathPreview && (
            <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/40 text-sm">
              <div className="text-[11px] font-medium text-[#1D4ED8] mb-1">Pratinjau Tampilan:</div>
              <MathText text={prompt} />
            </div>
          )}

          {/* Media List */}
          {(existingMedia.length > 0 || queuedMedia.length > 0) && (
            <div className="flex flex-wrap gap-3 pt-1">
              {existingMedia.map((m) => (
                <div key={m.id} className="relative border border-slate-200 rounded-lg p-2 bg-slate-50">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/questions/media/${m.id}`, { method: 'DELETE' });
                      setExistingMedia((prev) => prev.filter((x) => x.id !== m.id));
                    }}
                    className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center"
                    aria-label="Hapus media"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <AuthMedia
                    mediaId={m.id}
                    mediaType={m.mediaType}
                    fileName={m.fileName}
                    className="my-0 max-w-[200px]"
                  />
                </div>
              ))}
              {queuedMedia.map((qm, idx) => (
                <div
                  key={idx}
                  className="px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-xs flex items-center gap-2"
                >
                  <span>{qm.fileName} (akan diunggah saat simpan)</span>
                  <button
                    type="button"
                    onClick={() => setQueuedMedia((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Optional Data Table Builder */}
          {tableData && (
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0B1F3A]">Tabel Data Stimulus</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setTableData({
                        headers: [...tableData.headers, `Kolom ${tableData.headers.length + 1}`],
                        rows: tableData.rows.map((r) => [...r, '']),
                      })
                    }
                    className="text-[#1D4ED8] hover:underline"
                  >
                    + Kolom
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTableData({
                        ...tableData,
                        rows: [...tableData.rows, tableData.headers.map(() => '')],
                      })
                    }
                    className="text-[#1D4ED8] hover:underline"
                  >
                    + Baris
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      {tableData.headers.map((h, ci) => (
                        <th key={ci} className="p-1">
                          <input
                            type="text"
                            value={h}
                            onChange={(e) => {
                              const next = [...tableData.headers];
                              next[ci] = e.target.value;
                              setTableData({ ...tableData, headers: next });
                            }}
                            className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-semibold"
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tableData.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="p-1">
                            <input
                              type="text"
                              value={cell}
                              onChange={(e) => {
                                const nextRows = tableData.rows.map((r) => [...r]);
                                nextRows[ri][ci] = e.target.value;
                                setTableData({ ...tableData, rows: nextRows });
                              }}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Answer / Options Section by Question Type */}
        <div className="border-t border-slate-200 pt-4 space-y-3">
          {(qType === 'pg' || qType === 'pg_kompleks') && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0B1F3A]">
                  {qType === 'pg'
                    ? 'Pilihan Jawaban (pilih 1 jawaban benar)'
                    : 'Pilihan Jawaban Kompleks (centang semua jawaban benar)'}
                </span>
                <div className="flex items-center gap-2">
                  {qType === 'pg_kompleks' && (
                    <select
                      value={scoringMethod}
                      onChange={(e) =>
                        setScoringMethod(e.target.value as 'exact' | 'partial' | 'proportional')
                      }
                      className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                    >
                      <option value="exact">Semua benar baru nilai penuh</option>
                      <option value="partial">Parsial (benar - salah)</option>
                      <option value="proportional">Proporsional (penalti 0.5 salah)</option>
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setOptions([
                        ...options,
                        {
                          label: String.fromCharCode(65 + options.length),
                          content: '',
                          matchTarget: '',
                          isCorrect: false,
                        },
                      ])
                    }
                    className="text-xs font-medium text-[#1D4ED8] hover:underline"
                  >
                    + Tambah Opsi
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2.5">
                    <input
                      type={qType === 'pg' ? 'radio' : 'checkbox'}
                      name="correct_option"
                      checked={opt.isCorrect}
                      onChange={(e) => {
                        if (qType === 'pg') {
                          setOptions(options.map((o, i) => ({ ...o, isCorrect: i === idx })));
                        } else {
                          setOptions(
                            options.map((o, i) =>
                              i === idx ? { ...o, isCorrect: e.target.checked } : o
                            )
                          );
                        }
                      }}
                      className="w-4 h-4 accent-[#1D4ED8] shrink-0"
                    />
                    <span className="w-6 text-xs font-mono font-bold text-[#0B1F3A] shrink-0">
                      {String.fromCharCode(65 + idx)}.
                    </span>
                    <input
                      type="text"
                      value={opt.content}
                      onChange={(e) =>
                        setOptions(
                          options.map((o, i) => (i === idx ? { ...o, content: e.target.value } : o))
                        )
                      }
                      placeholder={`Isi pilihan ${String.fromCharCode(65 + idx)} (mendukung $rumus$)`}
                      className="input-field py-1.5 text-xs"
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {qType === 'benar_salah' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0B1F3A]">Mode Benar - Salah</span>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setBsMode('single')}
                    className={`px-2.5 py-1 rounded ${
                      bsMode === 'single' ? 'bg-white font-semibold shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Tunggal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBsMode('multi');
                      if (options.every((o) => o.label === 'B' || o.label === 'S') || options.length < 2) {
                        setOptions([
                          { label: '1', content: '', matchTarget: '', isCorrect: true },
                          { label: '2', content: '', matchTarget: '', isCorrect: false },
                        ]);
                      }
                    }}
                    className={`px-2.5 py-1 rounded ${
                      bsMode === 'multi' ? 'bg-white font-semibold shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Multi-Pernyataan
                  </button>
                </div>
              </div>
              {bsMode === 'single' ? (
                <div className="flex items-center gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={singleBsAnswer === true}
                      onChange={() => setSingleBsAnswer(true)}
                    />
                    <span>Kunci: Benar</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={singleBsAnswer === false}
                      onChange={() => setSingleBsAnswer(false)}
                    />
                    <span>Kunci: Salah</span>
                  </label>
                </div>
              ) : (
                <div className="space-y-2">
                  {options.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="w-6 text-xs font-mono">{idx + 1}.</span>
                      <input
                        type="text"
                        value={opt.content}
                        onChange={(e) =>
                          setOptions(
                            options.map((o, i) =>
                              i === idx ? { ...o, content: e.target.value } : o
                            )
                          )
                        }
                        placeholder="Tulis pernyataan..."
                        className="input-field py-1.5 text-xs flex-1"
                      />
                      <select
                        value={opt.isCorrect ? 'B' : 'S'}
                        onChange={(e) =>
                          setOptions(
                            options.map((o, i) =>
                              i === idx ? { ...o, isCorrect: e.target.value === 'B' } : o
                            )
                          )
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="B">Benar</option>
                        <option value="S">Salah</option>
                      </select>
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setOptions([
                        ...options,
                        {
                          label: String(options.length + 1),
                          content: '',
                          matchTarget: '',
                          isCorrect: true,
                        },
                      ])
                    }
                    className="text-xs font-medium text-[#1D4ED8] hover:underline"
                  >
                    + Tambah Pernyataan
                  </button>
                </div>
              )}
            </div>
          )}

          {qType === 'menjodohkan' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0B1F3A]">
                  Pasangan Premis (Kiri) &amp; Jawaban Pasangan (Kanan)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOptions([
                      ...options,
                      {
                        label: String(options.length + 1),
                        content: '',
                        matchTarget: '',
                        isCorrect: true,
                      },
                    ])
                  }
                  className="text-xs font-medium text-[#1D4ED8] hover:underline"
                >
                  + Tambah Pasangan
                </button>
              </div>
              {options.map((opt, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <span className="col-span-1 text-xs font-mono text-center">{idx + 1}.</span>
                  <input
                    type="text"
                    value={opt.content}
                    onChange={(e) =>
                      setOptions(
                        options.map((o, i) => (i === idx ? { ...o, content: e.target.value } : o))
                      )
                    }
                    placeholder="Premis / pernyataan kiri"
                    className="col-span-5 input-field py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={opt.matchTarget}
                    onChange={(e) =>
                      setOptions(
                        options.map((o, i) =>
                          i === idx ? { ...o, matchTarget: e.target.value } : o
                        )
                      )
                    }
                    placeholder="Pasangan benar (diacak saat ujian)"
                    className="col-span-5 input-field py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      options.length > 2 && setOptions(options.filter((_, i) => i !== idx))
                    }
                    className="col-span-1 text-slate-400 hover:text-red-600 flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {qType === 'isian_singkat' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#0B1F3A]">
                Kunci Jawaban Diterima * (pisahkan alternatif jawaban dengan tanda | )
              </label>
              <input
                type="text"
                value={shortAnswers}
                onChange={(e) => setShortAnswers(e.target.value)}
                placeholder="Contoh: fotosintesis | proses fotosintesis"
                className="input-field font-mono text-xs"
              />
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                />
                <span>Peka huruf besar/kecil (case-sensitive)</span>
              </label>
            </div>
          )}

          {qType === 'uraian' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0B1F3A]">
                  Rubrik Penskoran Uraian (tampil saat guru mengoreksi)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRubrics([...rubrics, { criteria: '', description: '', maxScore: 1 }])
                  }
                  className="text-xs font-medium text-[#1D4ED8] hover:underline"
                >
                  + Tambah Kriteria Rubrik
                </button>
              </div>
              {rubrics.map((r, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={r.criteria}
                    onChange={(e) =>
                      setRubrics(
                        rubrics.map((x, i) => (i === idx ? { ...x, criteria: e.target.value } : x))
                      )
                    }
                    placeholder="Kriteria (mis. Langkah penyelesaian)"
                    className="col-span-4 input-field py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={r.description}
                    onChange={(e) =>
                      setRubrics(
                        rubrics.map((x, i) =>
                          i === idx ? { ...x, description: e.target.value } : x
                        )
                      )
                    }
                    placeholder="Deskriptor pencapaian"
                    className="col-span-5 input-field py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={r.maxScore}
                    onChange={(e) =>
                      setRubrics(
                        rubrics.map((x, i) =>
                          i === idx ? { ...x, maxScore: Number(e.target.value) } : x
                        )
                      )
                    }
                    className="col-span-2 input-field py-1.5 text-xs font-mono text-right"
                  />
                  <button
                    type="button"
                    onClick={() => setRubrics(rubrics.filter((_, i) => i !== idx))}
                    className="col-span-1 text-slate-400 hover:text-red-600 flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Explanation */}
        <div className="border-t border-slate-200 pt-4">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {qType === 'uraian' ? 'Pedoman Jawaban / Pembahasan' : 'Pembahasan (opsional)'}
          </label>
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            className="input-field text-xs"
          />
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
          <button type="button" onClick={onClose} className="btn-secondary">
            Batal
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Menyimpan...' : 'Simpan Butir Soal'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
