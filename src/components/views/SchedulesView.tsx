import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Calendar as CalendarIcon,
  Table2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Printer,
  FileDown,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { exportOfficialPdf } from '../../lib/exportDocs.ts';
import { ConfirmDialog, EmptyState, Modal, StatusText, useToast } from '../ui/Common.tsx';

interface ScheduleRow {
  id: number;
  assessmentId: number;
  assessmentTitle: string;
  assessmentCategory: string;
  assessmentSubType: string;
  assessmentStatus: string;
  gradeLevel: string;
  durationMinutes: number;
  teacherId: number;
  teacherName: string;
  subjectName: string;
  sessionName: string;
  roomName: string;
  proctorName: string;
  scheduleDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  classIds: number[];
  classNames: string[];
  notes: string;
  isJointExam: boolean;
}

interface AssessmentOpt {
  id: number;
  title: string;
  subjectName: string;
  gradeLevel: string;
  canEdit: boolean;
}

interface ClassRow {
  id: number;
  name: string;
  gradeLevel: string;
}

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const SchedulesView: React.FC = () => {
  const { user, school } = useAuth();
  const { toast } = useToast();
  const isStaff = user?.role !== 'peserta_didik';
  const isAdminOrWakasek = user?.role === 'super_admin' || user?.role === 'wakasek';

  const [rows, setRows] = useState<ScheduleRow[]>([]);
  const [assessments, setAssessments] = useState<AssessmentOpt[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'calendar' | 'table'>('calendar');
  const [cursorDate, setCursorDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  // Modal create
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    assessmentId: '',
    sessionName: 'Sesi 1',
    roomName: 'Ruang CBT 1',
    proctorName: '',
    scheduleDate: new Date().toISOString().slice(0, 10),
    startTime: '08:00',
    endTime: '09:30',
    classIds: [] as number[],
    notes: '',
    isJointExam: false,
  });

  const [deleteTarget, setDeleteTarget] = useState<ScheduleRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const schedRes = await apiFetch<ScheduleRow[]>('/api/assessments/schedules/all');
      setRows(schedRes);
      if (isStaff) {
        const [aRes, cRes] = await Promise.all([
          apiFetch<AssessmentOpt[]>('/api/assessments'),
          apiFetch<ClassRow[]>('/api/master/classes'),
        ]);
        setAssessments(aRes.filter((a) => a.canEdit));
        setClasses(cRes);
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat jadwal asesmen.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isStaff, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.assessmentId) {
      toast('Pilih asesmen yang akan dijadwalkan.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/assessments/schedules', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          assessmentId: Number(form.assessmentId),
        }),
      });
      toast('Jadwal asesmen berhasil ditambahkan.', 'success');
      setModalOpen(false);
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan jadwal.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/assessments/schedules/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      toast('Jadwal dihapus.', 'success');
      setDeleteTarget(null);
      loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menghapus jadwal.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdf = () => {
    exportOfficialPdf({
      school,
      title: 'JADWAL PELAKSANAAN ASESMEN CBT',
      metaLines: [
        `Dicetak: ${new Date().toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}`,
      ],
      headers: [
        'No',
        'Tanggal',
        'Jam',
        'Mata Pelajaran',
        'Nama Asesmen',
        'Kelas',
        'Ruang / Sesi',
        'Pengawas',
      ],
      rows: rows.map((r, i) => [
        i + 1,
        r.scheduleDate,
        `${r.startTime} - ${r.endTime}`,
        r.subjectName,
        r.assessmentTitle,
        r.classNames.length > 0 ? r.classNames.join(', ') : `Tingkat ${r.gradeLevel}`,
        `${r.roomName} / ${r.sessionName}`,
        r.proctorName || '-',
      ]),
      filename: 'jadwal_asesmen_sipena.pdf',
      landscape: true,
    });
  };

  // Calendar grid for cursorDate's month
  const calendarCells = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; day: number | null; items: ScheduleRow[] }> = [];

    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ dateKey: null, day: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateKey: key,
        day: d,
        items: rows.filter((r) => r.scheduleDate === key),
      });
    }
    return cells;
  }, [cursorDate, rows]);

  const monthLabel = cursorDate.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
  const todayKey = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Jadwal &amp; Kalender Asesmen</h2>
          <p className="text-xs text-slate-500 mt-1">
            {isStaff
              ? 'Atur ruang, sesi, pengawas, dan kalender asesmen bersama SMP Negeri 2 Darmaraja.'
              : 'Daftar jadwal pelaksanaan asesmen CBT yang ditujukan untuk Anda.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-slate-300 rounded-lg bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 ${
                viewMode === 'calendar' ? 'bg-[#0B1F3A] text-white' : 'text-slate-600'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>Kalender</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 ${
                viewMode === 'table' ? 'bg-[#0B1F3A] text-white' : 'text-slate-600'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Tabel</span>
            </button>
          </div>
          <button type="button" onClick={loadData} className="btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {rows.length > 0 && (
            <>
              <button type="button" onClick={() => window.print()} className="btn-secondary text-xs">
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
              <button type="button" onClick={handleExportPdf} className="btn-secondary text-xs">
                <FileDown className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </>
          )}
          {isStaff && (
            <button
              type="button"
              onClick={() => {
                setForm({
                  assessmentId: assessments[0] ? String(assessments[0].id) : '',
                  sessionName: 'Sesi 1',
                  roomName: 'Ruang CBT 1',
                  proctorName: '',
                  scheduleDate: todayKey,
                  startTime: '08:00',
                  endTime: '09:30',
                  classIds: [],
                  notes: '',
                  isJointExam: false,
                });
                setModalOpen(true);
              }}
              className="btn-primary text-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Jadwal</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat jadwal asesmen...
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0B1F3A] capitalize">{monthLabel}</h3>
            <div className="flex items-center gap-1.5 no-print">
              <button
                type="button"
                onClick={() =>
                  setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() - 1, 1))
                }
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setCursorDate(new Date(d.getFullYear(), d.getMonth(), 1));
                }}
                className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursorDate(new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 1))
                }
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/70">
            {DAY_NAMES.map((dn) => (
              <div
                key={dn}
                className="py-2 text-center text-[11px] font-semibold text-slate-600"
              >
                {dn}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {calendarCells.map((cell, idx) => {
              const isToday = cell.dateKey === todayKey;
              return (
                <div
                  key={idx}
                  className={`min-h-[108px] p-2 ${
                    cell.day === null ? 'bg-slate-50/50' : 'bg-white'
                  }`}
                >
                  {cell.day !== null && (
                    <>
                      <div
                        className={`text-xs font-mono mb-1.5 ${
                          isToday
                            ? 'inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#1D4ED8] text-white font-bold'
                            : 'text-slate-600'
                        }`}
                      >
                        {cell.day}
                      </div>
                      <div className="space-y-1">
                        {cell.items.map((it) => (
                          <div
                            key={it.id}
                            className={`px-1.5 py-1 rounded text-[10px] leading-tight border ${
                              it.isJointExam
                                ? 'bg-amber-50/70 border-amber-200 text-[#0B1F3A]'
                                : it.assessmentCategory === 'sumatif'
                                  ? 'bg-blue-50/70 border-blue-200 text-[#0B1F3A]'
                                  : 'bg-slate-50 border-slate-200 text-slate-800'
                            }`}
                          >
                            <div className="font-mono text-[10px] text-slate-500">
                              {it.startTime} · {it.roomName}
                            </div>
                            <div className="font-semibold truncate">{it.assessmentTitle}</div>
                            <div className="text-slate-500 truncate">{it.subjectName}</div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<CalendarIcon className="w-5 h-5" />}
          title="Belum ada jadwal asesmen"
          description={
            isStaff
              ? 'Tambahkan jadwal ruang dan sesi pelaksanaan agar guru, pengawas, dan peserta didik memiliki kalender yang terstruktur.'
              : 'Belum ada jadwal asesmen yang ditugaskan untuk kelas Anda saat ini.'
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Tanggal &amp; Jam</th>
                  <th className="py-3 px-4">Asesmen</th>
                  <th className="py-3 px-4">Mata Pelajaran</th>
                  <th className="py-3 px-4">Ruang &amp; Sesi</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Pengawas</th>
                  <th className="py-3 px-4">Status</th>
                  {isStaff && <th className="py-3 px-4 text-right no-print">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((r) => {
                  const canDelete =
                    isAdminOrWakasek || (user?.role === 'guru' && r.teacherId === user.id);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 whitespace-nowrap font-mono">
                        <div className="font-semibold text-[#0B1F3A]">{r.scheduleDate}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.startTime} – {r.endTime}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0B1F3A]">{r.assessmentTitle}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.assessmentCategory === 'formatif' ? 'Formatif' : 'Sumatif'} ·{' '}
                          {r.assessmentSubType}
                          {r.isJointExam ? ' · Ujian Bersama' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                        {r.subjectName}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                        {r.roomName} · {r.sessionName}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {r.classNames.length > 0
                          ? r.classNames.join(', ')
                          : `Kelas ${r.gradeLevel}`}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {r.proctorName || '-'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText status={r.assessmentStatus} />
                      </td>
                      {isStaff && (
                        <td className="py-3 px-4 text-right no-print">
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(r)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                              title="Hapus jadwal"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Schedule Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Tambah Jadwal Pelaksanaan Asesmen"
        maxWidth="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="btn-secondary text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              form="schedule-form"
              disabled={saving}
              className="btn-primary text-xs"
            >
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
            </button>
          </>
        }
      >
        <form id="schedule-form" onSubmit={handleCreate} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Pilih Asesmen <span className="text-red-600">*</span>
            </label>
            <select
              value={form.assessmentId}
              onChange={(e) => setForm({ ...form, assessmentId: e.target.value })}
              className="input-field"
              required
            >
              <option value="">-- Pilih Asesmen --</option>
              {assessments.map((a) => (
                <option key={a.id} value={String(a.id)}>
                  {a.title} ({a.subjectName} · {a.gradeLevel})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tanggal</label>
              <input
                type="date"
                value={form.scheduleDate}
                onChange={(e) => setForm({ ...form, scheduleDate: e.target.value })}
                className="input-field"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Sesi</label>
              <input
                type="text"
                value={form.sessionName}
                onChange={(e) => setForm({ ...form, sessionName: e.target.value })}
                className="input-field"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jam Mulai</label>
              <input
                type="time"
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                className="input-field"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jam Selesai</label>
              <input
                type="time"
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                className="input-field"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ruang Pelaksanaan</label>
              <input
                type="text"
                value={form.roomName}
                onChange={(e) => setForm({ ...form, roomName: e.target.value })}
                placeholder="Contoh: Lab Komputer 1"
                className="input-field"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Pengawas (Opsional)</label>
              <input
                type="text"
                value={form.proctorName}
                onChange={(e) => setForm({ ...form, proctorName: e.target.value })}
                placeholder="Nama pengawas ruang"
                className="input-field"
              />
            </div>
          </div>
          {classes.length > 0 && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Kelas pada Sesi Ini (memperbarui ruang/sesi peserta otomatis)
              </label>
              <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto p-2 border border-slate-200 rounded-lg">
                {classes.map((c) => {
                  const checked = form.classIds.includes(c.id);
                  return (
                    <label key={c.id} className="flex items-center gap-1.5 cursor-pointer py-0.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setForm((prev) => ({
                            ...prev,
                            classIds: checked
                              ? prev.classIds.filter((id) => id !== c.id)
                              : [...prev.classIds, c.id],
                          }))
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">Catatan (Opsional)</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="input-field"
            />
          </div>
          {isAdminOrWakasek && (
            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isJointExam}
                onChange={(e) => setForm({ ...form, isJointExam: e.target.checked })}
              />
              <span className="font-medium text-slate-800">
                Tandai sebagai Jadwal Asesmen Bersama Sekolah (terlihat oleh seluruh guru)
              </span>
            </label>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Hapus Jadwal"
        message={`Hapus jadwal "${deleteTarget?.assessmentTitle || ''}" tanggal ${deleteTarget?.scheduleDate || ''}?`}
        confirmLabel="Hapus"
        danger
        loading={deleting}
      />
    </div>
  );
};
