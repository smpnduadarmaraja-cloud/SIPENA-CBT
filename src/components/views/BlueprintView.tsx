import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Printer, FileDown, FileText } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { exportOfficialPdf, exportOfficialWord } from '../../lib/exportDocs.ts';
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../types/sipena.ts';
import { ConfirmDialog, EmptyState, Modal, useToast } from '../ui/Common.tsx';

interface BlueprintItem {
  id: string;
  questionNumber: string;
  learningObjectiveId?: number | null;
  learningObjectiveText: string;
  chapter: string;
  indicator: string;
  cognitiveLevel: string;
  questionType: string;
  difficulty: string;
  weight: number;
}

interface BlueprintRow {
  id: number;
  title: string;
  subjectId: number;
  subjectName: string;
  academicYearId: number | null;
  academicYearName: string | null;
  semesterId: number | null;
  semesterName: string | null;
  gradeLevel: 'VII' | 'VIII' | 'IX';
  assessmentCategory: 'formatif' | 'sumatif';
  notes: string;
  items: BlueprintItem[];
  creatorName: string;
}

interface SubjectOpt {
  id: number;
  name: string;
}
interface YearOpt {
  id: number;
  name: string;
  isActive: boolean;
  semesters: Array<{ id: number; name: string; isActive: boolean }>;
}
interface LoOpt {
  id: number;
  subjectId: number;
  code: string;
  chapter: string;
  description: string;
}

export const BlueprintView: React.FC = () => {
  const { school } = useAuth();
  const { toast } = useToast();
  const [list, setList] = useState<BlueprintRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectOpt[]>([]);
  const [years, setYears] = useState<YearOpt[]>([]);
  const [los, setLos] = useState<LoOpt[]>([]);
  const [editor, setEditor] = useState<Partial<BlueprintRow> | null>(null);
  const [viewing, setViewing] = useState<BlueprintRow | null>(null);
  const [delTarget, setDelTarget] = useState<BlueprintRow | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [bp, s, y, l] = await Promise.all([
        apiFetch<BlueprintRow[]>('/api/questions/blueprints'),
        apiFetch<SubjectOpt[]>('/api/master/subjects'),
        apiFetch<YearOpt[]>('/api/master/academic-years'),
        apiFetch<LoOpt[]>('/api/questions/learning-objectives'),
      ]);
      setList(bp);
      setSubjects(s);
      setYears(y);
      setLos(l);
    } catch (err: unknown) {
      toast((err as Error).message, 'error');
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const activeYear = years.find((y) => y.isActive) || years[0];
  const activeSem = activeYear?.semesters.find((s) => s.isActive) || activeYear?.semesters[0];

  const handleExportPdf = (bp: BlueprintRow) => {
    exportOfficialPdf({
      school,
      title: `KISI-KISI ${bp.title}`,
      metaLines: [
        `Mata Pelajaran: ${bp.subjectName} · Kelas ${bp.gradeLevel} · Kategori: ${
          bp.assessmentCategory === 'formatif' ? 'Formatif' : 'Sumatif'
        }`,
        `Tahun Pelajaran: ${bp.academicYearName || '-'} · Semester: ${bp.semesterName || '-'} · Penyusun: ${bp.creatorName}`,
      ],
      headers: [
        'No',
        'No Soal',
        'Tujuan Pembelajaran',
        'Materi / Bab',
        'Indikator Soal',
        'Level',
        'Bentuk Soal',
        'Kesulitan',
        'Bobot',
      ],
      rows: bp.items.map((it, i) => [
        i + 1,
        it.questionNumber,
        it.learningObjectiveText,
        it.chapter,
        it.indicator,
        it.cognitiveLevel || '-',
        QUESTION_TYPE_LABELS[it.questionType as QuestionType] || it.questionType,
        it.difficulty,
        it.weight,
      ]),
      filename: `kisi_kisi_${bp.id}.pdf`,
      landscape: true,
    });
  };

  const handleExportWord = (bp: BlueprintRow) => {
    exportOfficialWord({
      school,
      title: `KISI-KISI ${bp.title}`,
      metaLines: [
        `Mata Pelajaran: ${bp.subjectName} · Kelas ${bp.gradeLevel} · Kategori: ${
          bp.assessmentCategory === 'formatif' ? 'Formatif' : 'Sumatif'
        }`,
        `Tahun Pelajaran: ${bp.academicYearName || '-'} · Semester: ${bp.semesterName || '-'} · Penyusun: ${bp.creatorName}`,
      ],
      headers: [
        'No',
        'No Soal',
        'Tujuan Pembelajaran',
        'Materi / Bab',
        'Indikator Soal',
        'Level',
        'Bentuk Soal',
        'Kesulitan',
        'Bobot',
      ],
      rows: bp.items.map((it, i) => [
        i + 1,
        it.questionNumber,
        it.learningObjectiveText,
        it.chapter,
        it.indicator,
        it.cognitiveLevel || '-',
        QUESTION_TYPE_LABELS[it.questionType as QuestionType] || it.questionType,
        it.difficulty,
        it.weight,
      ]),
      filename: `kisi_kisi_${bp.id}.doc`,
    });
  };

  const openNew = () => {
    setEditor({
      title: '',
      subjectId: subjects[0]?.id,
      academicYearId: activeYear?.id ?? null,
      semesterId: activeSem?.id ?? null,
      gradeLevel: 'VII',
      assessmentCategory: 'formatif',
      notes: '',
      items: [
        {
          id: `r_${Date.now()}`,
          questionNumber: '1',
          learningObjectiveText: '',
          chapter: '',
          indicator: '',
          cognitiveLevel: 'L1',
          questionType: 'pg',
          difficulty: 'sedang',
          weight: 1,
        },
      ],
    });
  };

  const saveBlueprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    setSaving(true);
    try {
      const payload = {
        title: editor.title,
        subjectId: Number(editor.subjectId),
        academicYearId: editor.academicYearId ?? null,
        semesterId: editor.semesterId ?? null,
        gradeLevel: editor.gradeLevel || 'VII',
        assessmentCategory: editor.assessmentCategory || 'formatif',
        notes: editor.notes || '',
        items: editor.items || [],
      };
      if (editor.id) {
        await apiFetch(`/api/questions/blueprints/${editor.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/questions/blueprints', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      toast('Kisi-kisi asesmen berhasil disimpan.', 'success');
      setEditor(null);
      await load();
    } catch (err: unknown) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 no-print">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A] tracking-tight">Kisi-Kisi Asesmen</h2>
          <p className="text-xs text-slate-500 mt-1">
            Susun kisi-kisi penulisan soal terhubung dengan tujuan pembelajaran, indikator, level
            kognitif, dan cetak langsung ber-KOP SMP Negeri 2 Darmaraja.
          </p>
        </div>
        <button
          type="button"
          disabled={subjects.length === 0}
          onClick={openNew}
          className="btn-primary"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Buat Kisi-Kisi</span>
        </button>
      </div>

      {viewing ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 print-page space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 no-print">
            <button type="button" onClick={() => setViewing(null)} className="btn-secondary">
              ← Kembali ke Daftar
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => window.print()} className="btn-secondary">
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
              <button type="button" onClick={() => handleExportPdf(viewing)} className="btn-secondary">
                <FileDown className="w-3.5 h-3.5 text-red-600" />
                <span>PDF</span>
              </button>
              <button type="button" onClick={() => handleExportWord(viewing)} className="btn-secondary">
                <FileText className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Word</span>
              </button>
            </div>
          </div>

          <div className="text-center border-b-2 border-[#0B1F3A] pb-3">
            <div className="text-xs font-bold">{school?.kopLine1 || 'PEMERINTAH KABUPATEN SUMEDANG'}</div>
            <div className="text-xs font-bold">{school?.kopLine2 || 'DINAS PENDIDIKAN'}</div>
            <div className="text-lg font-bold text-[#0B1F3A]">
              {school?.name || 'SMP NEGERI 2 DARMARAJA'}
            </div>
            <div className="text-[11px] text-slate-600">{school?.address}</div>
          </div>

          <div className="text-center">
            <h3 className="text-sm font-bold text-[#0B1F3A] uppercase">
              KISI-KISI {viewing.title}
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              {viewing.subjectName} · Kelas {viewing.gradeLevel} ·{' '}
              {viewing.assessmentCategory === 'formatif' ? 'Formatif' : 'Sumatif'} · TP{' '}
              {viewing.academicYearName || '-'} ({viewing.semesterName || '-'}) · Penyusun:{' '}
              {viewing.creatorName}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border border-slate-300">
              <thead className="bg-[#0B1F3A] text-white">
                <tr>
                  <th className="px-2.5 py-2 border border-slate-700 text-center">No</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-center">No Soal</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-left">Tujuan Pembelajaran</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-left">Materi</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-left">Indikator Soal</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-center">Level</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-left">Bentuk</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-center">Kesulitan</th>
                  <th className="px-2.5 py-2 border border-slate-700 text-right">Bobot</th>
                </tr>
              </thead>
              <tbody>
                {viewing.items.map((it, idx) => (
                  <tr key={it.id} className="border-b border-slate-200">
                    <td className="px-2.5 py-2 text-center font-mono">{idx + 1}</td>
                    <td className="px-2.5 py-2 text-center font-mono font-semibold">
                      {it.questionNumber}
                    </td>
                    <td className="px-2.5 py-2">{it.learningObjectiveText || '-'}</td>
                    <td className="px-2.5 py-2">{it.chapter || '-'}</td>
                    <td className="px-2.5 py-2">{it.indicator || '-'}</td>
                    <td className="px-2.5 py-2 text-center font-mono">{it.cognitiveLevel || '-'}</td>
                    <td className="px-2.5 py-2">
                      {QUESTION_TYPE_LABELS[it.questionType as QuestionType] || it.questionType}
                    </td>
                    <td className="px-2.5 py-2 text-center capitalize">{it.difficulty}</td>
                    <td className="px-2.5 py-2 text-right font-mono">{it.weight}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          title="Belum ada kisi-kisi asesmen"
          description="Buat dokumen kisi-kisi asesmen untuk memetakan materi, tujuan pembelajaran, level kognitif, dan sebaran nomor soal."
          action={
            subjects.length > 0 && (
              <button type="button" onClick={openNew} className="btn-primary">
                <Plus className="w-3.5 h-3.5" />
                <span>Buat Kisi-Kisi Pertama</span>
              </button>
            )
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="text-left font-semibold px-5 py-3">Judul Kisi-Kisi</th>
                <th className="text-left font-semibold px-4 py-3">Mata Pelajaran</th>
                <th className="text-left font-semibold px-4 py-3">Kelas &amp; Kategori</th>
                <th className="text-left font-semibold px-4 py-3">Penyusun</th>
                <th className="text-right font-semibold px-4 py-3">Baris</th>
                <th className="text-right font-semibold px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((bp) => (
                <tr key={bp.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3">
                    <button
                      type="button"
                      onClick={() => setViewing(bp)}
                      className="font-semibold text-[#0B1F3A] hover:text-[#1D4ED8] text-left"
                    >
                      {bp.title}
                    </button>
                    <div className="text-[11px] text-slate-400">
                      TP {bp.academicYearName || '-'} · {bp.semesterName || '-'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{bp.subjectName}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    Kelas {bp.gradeLevel} ·{' '}
                    {bp.assessmentCategory === 'formatif' ? 'Formatif' : 'Sumatif'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{bp.creatorName}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {bp.items?.length || 0}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewing(bp)}
                        className="px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded"
                      >
                        Lihat / Cetak
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditor(bp)}
                        className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDelTarget(bp)}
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

      {/* Editor Modal */}
      <Modal
        open={Boolean(editor)}
        onClose={() => setEditor(null)}
        title={editor?.id ? 'Edit Kisi-Kisi Asesmen' : 'Buat Kisi-Kisi Asesmen'}
        maxWidth="max-w-5xl"
      >
        {editor && (
          <form onSubmit={saveBlueprint} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Judul Kisi-Kisi *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Asesmen Tengah Semester Ganjil"
                  value={editor.title || ''}
                  onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mapel *</label>
                <select
                  value={editor.subjectId ?? ''}
                  onChange={(e) => setEditor({ ...editor, subjectId: Number(e.target.value) })}
                  className="input-field"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                  <select
                    value={editor.gradeLevel || 'VII'}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                  <select
                    value={editor.assessmentCategory || 'formatif'}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        assessmentCategory: e.target.value as 'formatif' | 'sumatif',
                      })
                    }
                    className="input-field"
                  >
                    <option value="formatif">Formatif</option>
                    <option value="sumatif">Sumatif</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0B1F3A]">Daftar Indikator Soal</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditor({
                      ...editor,
                      items: [
                        ...(editor.items || []),
                        {
                          id: `r_${Date.now()}_${Math.random()}`,
                          questionNumber: String((editor.items?.length || 0) + 1),
                          learningObjectiveText: '',
                          chapter: '',
                          indicator: '',
                          cognitiveLevel: 'L2',
                          questionType: 'pg',
                          difficulty: 'sedang',
                          weight: 1,
                        },
                      ],
                    })
                  }
                  className="text-xs font-medium text-[#1D4ED8] hover:underline"
                >
                  + Tambah Baris Kisi-Kisi
                </button>
              </div>

              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {(editor.items || []).map((row, idx) => {
                  const subjLos = los.filter((l) => l.subjectId === Number(editor.subjectId));
                  const updateRow = (patch: Partial<BlueprintItem>) => {
                    setEditor({
                      ...editor,
                      items: (editor.items || []).map((x, i) =>
                        i === idx ? { ...x, ...patch } : x
                      ),
                    });
                  };
                  return (
                    <div
                      key={row.id}
                      className="p-3 border border-slate-200 rounded-lg bg-slate-50/50 space-y-2"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                        <input
                          type="text"
                          value={row.questionNumber}
                          onChange={(e) => updateRow({ questionNumber: e.target.value })}
                          placeholder="No Soal"
                          className="input-field py-1.5 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={row.chapter}
                          onChange={(e) => updateRow({ chapter: e.target.value })}
                          placeholder="Materi / Bab"
                          className="input-field py-1.5 text-xs sm:col-span-2"
                        />
                        <select
                          value={row.questionType}
                          onChange={(e) => updateRow({ questionType: e.target.value })}
                          className="input-field py-1.5 text-xs"
                        >
                          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((k) => (
                            <option key={k} value={k}>
                              {QUESTION_TYPE_LABELS[k]}
                            </option>
                          ))}
                        </select>
                        <div className="flex gap-1">
                          <select
                            value={row.cognitiveLevel}
                            onChange={(e) => updateRow({ cognitiveLevel: e.target.value })}
                            className="input-field py-1.5 text-xs px-1.5"
                          >
                            {['L1', 'L2', 'L3', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((lv) => (
                              <option key={lv} value={lv}>
                                {lv}
                              </option>
                            ))}
                          </select>
                          <select
                            value={row.difficulty}
                            onChange={(e) => updateRow({ difficulty: e.target.value })}
                            className="input-field py-1.5 text-xs px-1.5"
                          >
                            <option value="mudah">Mudah</option>
                            <option value="sedang">Sedang</option>
                            <option value="sulit">Sulit</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            value={row.weight}
                            onChange={(e) => updateRow({ weight: Number(e.target.value) })}
                            className="input-field py-1.5 text-xs font-mono text-right"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditor({
                                ...editor,
                                items: (editor.items || []).filter((_, i) => i !== idx),
                              })
                            }
                            className="p-1.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="space-y-1">
                          {subjLos.length > 0 && (
                            <select
                              value={row.learningObjectiveId ?? ''}
                              onChange={(e) => {
                                const found = subjLos.find((l) => l.id === Number(e.target.value));
                                if (found) {
                                  updateRow({
                                    learningObjectiveId: found.id,
                                    learningObjectiveText: `${found.code}: ${found.description}`,
                                    chapter: row.chapter || found.chapter,
                                  });
                                } else {
                                  updateRow({ learningObjectiveId: null });
                                }
                              }}
                              className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded bg-white text-slate-600"
                            >
                              <option value="">Ambil dari daftar TP (opsional)...</option>
                              {subjLos.map((l) => (
                                <option key={l.id} value={l.id}>
                                  {l.code} — {l.description.slice(0, 60)}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            value={row.learningObjectiveText}
                            onChange={(e) => updateRow({ learningObjectiveText: e.target.value })}
                            placeholder="Tujuan pembelajaran..."
                            className="input-field py-1.5 text-xs"
                          />
                        </div>
                        <input
                          type="text"
                          value={row.indicator}
                          onChange={(e) => updateRow({ indicator: e.target.value })}
                          placeholder="Indikator soal..."
                          className="input-field py-1.5 text-xs self-end"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => setEditor(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Menyimpan...' : 'Simpan Kisi-Kisi'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(delTarget)}
        onClose={() => setDelTarget(null)}
        title="Hapus Kisi-Kisi"
        message={`Hapus kisi-kisi "${delTarget?.title}"?`}
        confirmLabel="Hapus"
        danger
        onConfirm={async () => {
          if (!delTarget) return;
          await apiFetch(`/api/questions/blueprints/${delTarget.id}`, { method: 'DELETE' });
          toast('Kisi-kisi dihapus.', 'success');
          setDelTarget(null);
          await load();
        }}
      />
    </div>
  );
};
