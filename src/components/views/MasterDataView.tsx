import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Upload,
  Download,
  FileSpreadsheet,
  Search,
  Check,
  ImagePlus,
} from 'lucide-react';
import { apiDownloadFile, apiFetch, fileToBase64 } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { ROLE_LABELS, type RoleCode, type SchoolProfile } from '../../types/sipena.ts';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  SchoolCrest,
  StatusText,
  useToast,
} from '../ui/Common.tsx';

type MasterTab =
  | 'school'
  | 'years'
  | 'classes'
  | 'subjects'
  | 'teachers'
  | 'students'
  | 'users';

interface YearRow {
  id: number;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  semesters: Array<{ id: number; name: string; isActive: boolean }>;
}

interface ClassRow {
  id: number;
  academicYearId: number | null;
  academicYearName: string | null;
  name: string;
  gradeLevel: 'VII' | 'VIII' | 'IX';
  homeroomTeacherName: string;
  capacity: number;
  studentCount: number;
}

interface SubjectRow {
  id: number;
  code: string;
  name: string;
  gradeLevels: string[];
  kkm: number;
  description: string;
}

interface TeacherRow {
  id: number;
  userId: number;
  nip: string;
  fullName: string;
  gender: string;
  phone: string;
  subjectIds: number[];
  subjectNames: string[];
  username: string;
  email: string | null;
  isActive: boolean;
  canUseSharedBank: boolean;
  roleCode: 'guru' | 'wakasek';
  status: string;
}

interface StudentRow {
  id: number;
  userId: number;
  nis: string;
  nisn: string;
  fullName: string;
  gender: 'L' | 'P';
  classId: number | null;
  className: string | null;
  gradeLevel: string | null;
  username: string;
  isActive: boolean;
  status: string;
}

interface UserRow {
  id: number;
  username: string;
  email: string | null;
  fullName: string;
  roleCode: RoleCode;
  roleName: string;
  isActive: boolean;
  canUseSharedBank: boolean;
  extraPermissions: string[];
  lastLoginAt: string | null;
}

export const MasterDataView: React.FC<{ onPeriodChanged?: () => void }> = ({
  onPeriodChanged,
}) => {
  const { user, school, refreshSchool } = useAuth();
  const { toast } = useToast();
  const isAdmin = user?.role === 'super_admin';

  const [tab, setTab] = useState<MasterTab>('school');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');

  const [schoolForm, setSchoolForm] = useState<Partial<SchoolProfile>>({});
  const [years, setYears] = useState<YearRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [userRows, setUserRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(false);

  // Import report modal
  const [importResult, setImportResult] = useState<{
    entity: string;
    imported: number;
    totalRows: number;
    errors: string[];
  } | null>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [importTargetEntity, setImportTargetEntity] = useState<string>('');

  // Confirm delete
  const [confirmDel, setConfirmDel] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);

  // CRUD modals
  const [yearModal, setYearModal] = useState<Partial<YearRow> | null>(null);
  const [classModal, setClassModal] = useState<Partial<ClassRow> | null>(null);
  const [subjectModal, setSubjectModal] = useState<Partial<SubjectRow> | null>(null);
  const [teacherModal, setTeacherModal] = useState<
    (Partial<TeacherRow> & { password?: string }) | null
  >(null);
  const [studentModal, setStudentModal] = useState<
    (Partial<StudentRow> & { password?: string }) | null
  >(null);
  const [userModal, setUserModal] = useState<(Partial<UserRow> & { password?: string }) | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (school) setSchoolForm(school);
  }, [school]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [y, c, s, t, st] = await Promise.all([
        apiFetch<YearRow[]>('/api/master/academic-years'),
        apiFetch<ClassRow[]>('/api/master/classes'),
        apiFetch<SubjectRow[]>('/api/master/subjects'),
        apiFetch<TeacherRow[]>('/api/master/teachers'),
        apiFetch<StudentRow[]>('/api/master/students'),
      ]);
      setYears(y);
      setClasses(c);
      setSubjects(s);
      setTeachers(t);
      setStudents(st);
      if (isAdmin) {
        const u = await apiFetch<UserRow[]>('/api/master/users');
        setUserRows(u);
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat master data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const triggerExcelImport = (entity: string) => {
    setImportTargetEntity(entity);
    if (excelInputRef.current) {
      excelInputRef.current.value = '';
      excelInputRef.current.click();
    }
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !importTargetEntity) return;
    try {
      const base64 = await fileToBase64(file);
      const res = await apiFetch<{ imported: number; totalRows: number; errors: string[] }>(
        `/api/master/excel/${importTargetEntity}/import`,
        {
          method: 'POST',
          body: JSON.stringify({ fileBase64: base64 }),
        }
      );
      setImportResult({ entity: importTargetEntity, ...res });
      toast(`Berhasil mengimpor ${res.imported} data.`, 'success');
      await loadAll();
      onPeriodChanged?.();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengimpor file Excel.', 'error');
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const base64 = await fileToBase64(file);
      await apiFetch('/api/master/school/logo', {
        method: 'POST',
        body: JSON.stringify({ dataBase64: base64, mimeType: file.type }),
      });
      await refreshSchool();
      toast('Logo sekolah berhasil diperbarui.', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengunggah logo.', 'error');
    }
  };

  const saveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/master/school', {
        method: 'PUT',
        body: JSON.stringify({
          name: schoolForm.name || 'SMP NEGERI 2 DARMARAJA',
          npsn: schoolForm.npsn || '',
          address: schoolForm.address || '',
          village: schoolForm.village || '',
          district: schoolForm.district || '',
          regency: schoolForm.regency || '',
          province: schoolForm.province || '',
          postalCode: schoolForm.postalCode || '',
          phone: schoolForm.phone || '',
          email: schoolForm.email || '',
          website: schoolForm.website || '',
          principalName: schoolForm.principalName || '',
          principalNip: schoolForm.principalNip || '',
          educationLevel: schoolForm.educationLevel || 'SMP',
          kopLine1: schoolForm.kopLine1 || 'PEMERINTAH KABUPATEN SUMEDANG',
          kopLine2: schoolForm.kopLine2 || 'DINAS PENDIDIKAN',
        }),
      });
      await refreshSchool();
      toast('Identitas sekolah berhasil disimpan.', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan data sekolah.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ key: MasterTab; label: string; count?: number; adminOnly?: boolean }> = [
    { key: 'school', label: 'Data Sekolah' },
    { key: 'years', label: 'Tahun Pelajaran', count: years.length },
    { key: 'classes', label: 'Rombongan Belajar', count: classes.length },
    { key: 'subjects', label: 'Mata Pelajaran', count: subjects.length },
    { key: 'teachers', label: 'Data Guru', count: teachers.length },
    { key: 'students', label: 'Peserta Didik', count: students.length },
    { key: 'users', label: 'Akun Pengguna', count: userRows.length, adminOnly: true },
  ];

  const renderExcelToolbar = (entity: string, onAdd: () => void, addLabel: string) => (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      {isAdmin && (
        <>
          <button
            type="button"
            onClick={() =>
              apiDownloadFile(
                `/api/master/excel/${entity}/template`,
                `template_${entity}_sipena.xlsx`
              ).catch((e) => toast(e.message, 'error'))
            }
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Template Excel</span>
          </button>
          <button
            type="button"
            onClick={() => triggerExcelImport(entity)}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Impor Excel</span>
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() =>
          apiDownloadFile(
            `/api/master/excel/${entity}/export`,
            `ekspor_${entity}_sipena.xlsx`
          ).catch((e) => toast(e.message, 'error'))
        }
        className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Ekspor Excel</span>
      </button>
      {isAdmin && (
        <button
          type="button"
          onClick={onAdd}
          className="px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{addLabel}</span>
        </button>
      )}
    </div>
  );

  const qLower = search.toLowerCase().trim();
  const filteredTeachers = teachers.filter(
    (t) =>
      !qLower ||
      t.fullName.toLowerCase().includes(qLower) ||
      (t.nip || '').toLowerCase().includes(qLower) ||
      t.username.toLowerCase().includes(qLower)
  );
  const filteredStudents = students.filter((s) => {
    if (classFilter !== 'all' && String(s.classId || '') !== classFilter) return false;
    if (
      qLower &&
      !s.fullName.toLowerCase().includes(qLower) &&
      !(s.nis || '').toLowerCase().includes(qLower) &&
      !(s.nisn || '').toLowerCase().includes(qLower) &&
      !s.username.toLowerCase().includes(qLower)
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx"
        onChange={handleExcelFileChange}
        className="hidden"
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A] tracking-tight">Master Data Sekolah</h2>
          <p className="text-xs text-slate-500 mt-1">
            Kelola identitas sekolah, tahun pelajaran, rombongan belajar, mata pelajaran, guru,
            peserta didik, dan akun pengguna.
          </p>
        </div>
        {!isAdmin && (
          <span className="text-xs text-slate-500">
            Mode lihat (edit khusus Super Administrator)
          </span>
        )}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 pb-px">
        {tabs
          .filter((t) => !t.adminOnly || isAdmin)
          .map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setSearch('');
              }}
              className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                tab === t.key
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

      {/* TAB 1: DATA SEKOLAH */}
      {tab === 'school' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-6 mb-6 border-b border-slate-200">
            <SchoolCrest school={school} sizeClass="w-20 h-20" />
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">Logo Resmi Sekolah</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Digunakan pada sidebar, halaman login, KOP laporan cetak, PDF, dan Word. Format PNG,
                JPG, atau WEBP maksimal 2 MB.
              </p>
              {isAdmin && (
                <div className="mt-3 flex items-center gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#0B1F3A] hover:bg-[#112D52] rounded-lg flex items-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#FDE047]" />
                    <span>Unggah Logo Sekolah</span>
                  </button>
                  {school?.logoData && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch('/api/master/school/logo', { method: 'DELETE' });
                        await refreshSchool();
                        toast('Logo dikembalikan ke lambang bawaan.', 'info');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                    >
                      Hapus Logo
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <form onSubmit={saveSchool} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Baris KOP 1 (Pemerintah Daerah)">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.kopLine1 || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, kopLine1: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Baris KOP 2 (Dinas)">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.kopLine2 || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, kopLine2: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Nama Sekolah *">
              <input
                type="text"
                disabled={!isAdmin}
                required
                value={schoolForm.name || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, name: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="NPSN">
              <input
                type="text"
                disabled={!isAdmin}
                placeholder="Masukkan NPSN resmi sekolah"
                value={schoolForm.npsn || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, npsn: e.target.value })}
                className="input-field font-mono"
              />
            </Field>
            <div className="md:col-span-2">
              <Field label="Alamat Lengkap Sekolah *">
                <input
                  type="text"
                  disabled={!isAdmin}
                  required
                  value={schoolForm.address || ''}
                  onChange={(e) => setSchoolForm({ ...schoolForm, address: e.target.value })}
                  className="input-field"
                />
              </Field>
            </div>
            <Field label="Desa / Kelurahan">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.village || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, village: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Kecamatan">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.district || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, district: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Kabupaten / Kota">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.regency || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, regency: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Provinsi">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.province || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, province: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Nama Kepala Sekolah">
              <input
                type="text"
                disabled={!isAdmin}
                placeholder="Beserta gelar (untuk tanda tangan laporan)"
                value={schoolForm.principalName || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, principalName: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="NIP Kepala Sekolah">
              <input
                type="text"
                disabled={!isAdmin}
                placeholder="Opsional"
                value={schoolForm.principalNip || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, principalNip: e.target.value })}
                className="input-field font-mono"
              />
            </Field>
            <Field label="Nomor Telepon">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.phone || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, phone: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Email Resmi Sekolah">
              <input
                type="email"
                disabled={!isAdmin}
                value={schoolForm.email || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, email: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Website Sekolah">
              <input
                type="url"
                disabled={!isAdmin}
                placeholder="https://..."
                value={schoolForm.website || ''}
                onChange={(e) => setSchoolForm({ ...schoolForm, website: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Jenjang">
              <input
                type="text"
                disabled={!isAdmin}
                value={schoolForm.educationLevel || 'SMP'}
                onChange={(e) => setSchoolForm({ ...schoolForm, educationLevel: e.target.value })}
                className="input-field"
              />
            </Field>

            {isAdmin && (
              <div className="md:col-span-2 flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Identitas Sekolah'}
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {/* TAB 2: TAHUN PELAJARAN & SEMESTER */}
      {tab === 'years' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Setiap tahun pelajaran otomatis memiliki Semester Ganjil dan Semester Genap.
            </p>
            {renderExcelToolbar(
              'academic_years',
              () => setYearModal({ name: '', startDate: '', endDate: '', isActive: years.length === 0 }),
              'Tambah Tahun Pelajaran'
            )}
          </div>
          {years.length === 0 ? (
            <EmptyState
              title="Belum ada tahun pelajaran"
              description="Tambahkan tahun pelajaran aktif (misalnya 2026/2027) untuk mengorganisasi asesmen dan laporan."
              action={
                isAdmin && (
                  <button
                    type="button"
                    onClick={() => setYearModal({ name: '', isActive: true })}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] rounded-lg"
                  >
                    Tambah Tahun Pelajaran
                  </button>
                )
              }
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">Tahun Pelajaran</th>
                    <th className="text-left font-semibold px-4 py-3">Rentang Tanggal</th>
                    <th className="text-left font-semibold px-4 py-3">Semester Aktif</th>
                    <th className="text-left font-semibold px-4 py-3">Status</th>
                    {isAdmin && <th className="text-right font-semibold px-5 py-3">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {years.map((y) => (
                    <tr key={y.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-[#0B1F3A]">{y.name}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 font-mono tabular-nums">
                        {y.startDate || '-'} s.d. {y.endDate || '-'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {y.semesters.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              disabled={!isAdmin}
                              onClick={async () => {
                                await apiFetch(`/api/master/semesters/${s.id}/activate`, {
                                  method: 'POST',
                                });
                                toast(`Semester ${s.name} (${y.name}) diaktifkan.`, 'success');
                                await loadAll();
                                onPeriodChanged?.();
                              }}
                              className={`px-2.5 py-1 text-xs rounded-md border transition-colors flex items-center gap-1 whitespace-nowrap ${
                                s.isActive
                                  ? 'bg-[#0B1F3A] text-white border-[#0B1F3A] font-semibold'
                                  : 'bg-white text-slate-600 border-slate-300 hover:border-[#1D4ED8]'
                              }`}
                            >
                              {s.isActive && <Check className="w-3 h-3 text-[#FDE047]" />}
                              <span>{s.name}</span>
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText
                          status={y.isActive ? 'aktif' : 'nonaktif'}
                          label={y.isActive ? 'Aktif' : 'Tidak Aktif'}
                        />
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setYearModal(y)}
                              className="p-1.5 text-slate-500 hover:text-[#1D4ED8] rounded"
                              aria-label="Edit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDel({
                                  title: 'Hapus Tahun Pelajaran',
                                  message: `Yakin menghapus tahun pelajaran ${y.name}?`,
                                  action: async () => {
                                    await apiFetch(`/api/master/academic-years/${y.id}`, {
                                      method: 'DELETE',
                                    });
                                    toast('Tahun pelajaran dihapus.', 'success');
                                    await loadAll();
                                    onPeriodChanged?.();
                                  },
                                })
                              }
                              className="p-1.5 text-slate-500 hover:text-red-600 rounded"
                              aria-label="Hapus"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ROMBONGAN BELAJAR */}
      {tab === 'classes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Cari nama kelas..." />
            {renderExcelToolbar(
              'classes',
              () =>
                setClassModal({
                  name: '',
                  gradeLevel: 'VII',
                  capacity: 32,
                  academicYearId: years.find((y) => y.isActive)?.id ?? null,
                }),
              'Tambah Rombel'
            )}
          </div>
          {classes.length === 0 ? (
            <EmptyState
              title="Belum ada rombongan belajar"
              description="Tambahkan kelas VII, VIII, dan IX sesuai struktur rombongan belajar SMP Negeri 2 Darmaraja atau impor dari Excel."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">Nama Kelas</th>
                    <th className="text-left font-semibold px-4 py-3">Tingkat</th>
                    <th className="text-left font-semibold px-4 py-3">Wali Kelas</th>
                    <th className="text-left font-semibold px-4 py-3">Tahun Pelajaran</th>
                    <th className="text-right font-semibold px-4 py-3">Jumlah Siswa</th>
                    <th className="text-right font-semibold px-4 py-3">Kapasitas</th>
                    {isAdmin && <th className="text-right font-semibold px-5 py-3">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classes
                    .filter((c) => !qLower || c.name.toLowerCase().includes(qLower))
                    .map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-semibold text-[#0B1F3A]">{c.name}</td>
                        <td className="px-4 py-3 text-slate-600">Kelas {c.gradeLevel}</td>
                        <td className="px-4 py-3 text-slate-700">{c.homeroomTeacherName || '-'}</td>
                        <td className="px-4 py-3 text-slate-600 text-xs">
                          {c.academicYearName || '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                          {c.studentCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                          {c.capacity}
                        </td>
                        {isAdmin && (
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setClassModal(c)}
                                className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDel({
                                    title: 'Hapus Rombongan Belajar',
                                    message: `Hapus kelas ${c.name}? Akun siswa di dalamnya tetap ada namun belum memiliki kelas.`,
                                    action: async () => {
                                      await apiFetch(`/api/master/classes/${c.id}`, {
                                        method: 'DELETE',
                                      });
                                      toast('Rombel dihapus.', 'success');
                                      await loadAll();
                                    },
                                  })
                                }
                                className="p-1.5 text-slate-500 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: MATA PELAJARAN */}
      {tab === 'subjects' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Cari kode atau nama mapel..." />
            {renderExcelToolbar(
              'subjects',
              () =>
                setSubjectModal({
                  code: '',
                  name: '',
                  gradeLevels: ['VII', 'VIII', 'IX'],
                  kkm: 75,
                  description: '',
                }),
              'Tambah Mapel'
            )}
          </div>
          {subjects.length === 0 ? (
            <EmptyState
              title="Belum ada mata pelajaran"
              description="Tambahkan mata pelajaran sesuai kurikulum SMP Negeri 2 Darmaraja atau impor langsung dari file Excel."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">Kode</th>
                    <th className="text-left font-semibold px-4 py-3">Nama Mata Pelajaran</th>
                    <th className="text-left font-semibold px-4 py-3">Tingkat</th>
                    <th className="text-right font-semibold px-4 py-3">KKM / KKTP</th>
                    <th className="text-left font-semibold px-4 py-3">Keterangan</th>
                    {isAdmin && <th className="text-right font-semibold px-5 py-3">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {subjects
                    .filter(
                      (s) =>
                        !qLower ||
                        s.name.toLowerCase().includes(qLower) ||
                        s.code.toLowerCase().includes(qLower)
                    )
                    .map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-[#0B1F3A]">
                          {s.code}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {(s.gradeLevels || []).join(', ')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{s.kkm}</td>
                        <td className="px-4 py-3 text-xs text-slate-500 max-w-xs truncate">
                          {s.description || '-'}
                        </td>
                        {isAdmin && (
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSubjectModal(s)}
                                className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDel({
                                    title: 'Hapus Mata Pelajaran',
                                    message: `Hapus mata pelajaran ${s.name}? Bank soal dan asesmen terkait mapel ini juga akan terhapus.`,
                                    action: async () => {
                                      await apiFetch(`/api/master/subjects/${s.id}`, {
                                        method: 'DELETE',
                                      });
                                      toast('Mata pelajaran dihapus.', 'success');
                                      await loadAll();
                                    },
                                  })
                                }
                                className="p-1.5 text-slate-500 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: DATA GURU */}
      {tab === 'teachers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Cari nama, NIP, username guru..." />
            {renderExcelToolbar(
              'teachers',
              () =>
                setTeacherModal({
                  nip: '',
                  fullName: '',
                  gender: 'L',
                  username: '',
                  email: '',
                  password: '',
                  subjectIds: [],
                  roleCode: 'guru',
                  isActive: true,
                  canUseSharedBank: true,
                }),
              'Tambah Guru'
            )}
          </div>
          {filteredTeachers.length === 0 ? (
            <EmptyState
              title="Belum ada data guru"
              description="Tambahkan akun guru satu per satu atau impor daftar guru sekaligus menggunakan template Excel."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">NIP</th>
                    <th className="text-left font-semibold px-4 py-3">Nama Guru</th>
                    <th className="text-left font-semibold px-4 py-3">Username</th>
                    <th className="text-left font-semibold px-4 py-3">Mata Pelajaran Diampu</th>
                    <th className="text-left font-semibold px-4 py-3">Peran</th>
                    <th className="text-left font-semibold px-4 py-3">Status</th>
                    {isAdmin && <th className="text-right font-semibold px-5 py-3">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTeachers.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs text-slate-600">{t.nip || '-'}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{t.fullName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {t.username}
                        {t.email && <div className="text-[11px] text-slate-400 font-sans">{t.email}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                        {t.subjectNames.length > 0 ? t.subjectNames.join(', ') : 'Belum diatur'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {ROLE_LABELS[t.roleCode]}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={t.isActive ? 'aktif' : 'nonaktif'} />
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setTeacherModal({ ...t, password: '' })}
                              className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDel({
                                  title: 'Hapus Data Guru',
                                  message: `Yakin menghapus akun guru ${t.fullName}?`,
                                  action: async () => {
                                    await apiFetch(`/api/master/teachers/${t.id}`, {
                                      method: 'DELETE',
                                    });
                                    toast('Data guru dihapus.', 'success');
                                    await loadAll();
                                  },
                                })
                              }
                              className="p-1.5 text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: DATA PESERTA DIDIK */}
      {tab === 'students' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Cari nama, NIS, NISN, username..." />
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
              >
                <option value="all">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {renderExcelToolbar(
              'students',
              () =>
                setStudentModal({
                  nis: '',
                  nisn: '',
                  fullName: '',
                  gender: 'L',
                  classId: classes[0]?.id ?? null,
                  username: '',
                  password: '',
                  status: 'aktif',
                  isActive: true,
                }),
              'Tambah Siswa'
            )}
          </div>
          {filteredStudents.length === 0 ? (
            <EmptyState
              title="Belum ada data peserta didik"
              description="Tambahkan peserta didik atau impor data siswa per kelas menggunakan template Excel."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left font-semibold px-5 py-3">NIS / NISN</th>
                    <th className="text-left font-semibold px-4 py-3">Nama Lengkap</th>
                    <th className="text-left font-semibold px-4 py-3">L/P</th>
                    <th className="text-left font-semibold px-4 py-3">Kelas</th>
                    <th className="text-left font-semibold px-4 py-3">Username</th>
                    <th className="text-left font-semibold px-4 py-3">Status</th>
                    {isAdmin && <th className="text-right font-semibold px-5 py-3">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {s.nis || '-'}
                        <div className="text-[11px] text-slate-400">{s.nisn || '-'}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{s.fullName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{s.gender}</td>
                      <td className="px-4 py-3 text-xs font-medium text-[#0B1F3A]">
                        {s.className || 'Belum diatur'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{s.username}</td>
                      <td className="px-4 py-3">
                        <StatusText status={s.isActive ? s.status : 'nonaktif'} />
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setStudentModal({ ...s, password: '' })}
                              className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDel({
                                  title: 'Hapus Peserta Didik',
                                  message: `Yakin menghapus akun peserta didik ${s.fullName}?`,
                                  action: async () => {
                                    await apiFetch(`/api/master/students/${s.id}`, {
                                      method: 'DELETE',
                                    });
                                    toast('Peserta didik dihapus.', 'success');
                                    await loadAll();
                                  },
                                })
                              }
                              className="p-1.5 text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 7: AKUN PENGGUNA (SUPER ADMIN ONLY) */}
      {tab === 'users' && isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchInput value={search} onChange={setSearch} placeholder="Cari nama, username, email..." />
            <button
              type="button"
              onClick={() =>
                setUserModal({
                  username: '',
                  email: '',
                  password: '',
                  fullName: '',
                  roleCode: 'wakasek',
                  isActive: true,
                  canUseSharedBank: true,
                })
              }
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Akun</span>
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">Nama Lengkap</th>
                  <th className="text-left font-semibold px-4 py-3">Username / Email</th>
                  <th className="text-left font-semibold px-4 py-3">Hak Akses</th>
                  <th className="text-left font-semibold px-4 py-3">Bank Bersama</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-right font-semibold px-5 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {userRows
                  .filter(
                    (u) =>
                      !qLower ||
                      u.fullName.toLowerCase().includes(qLower) ||
                      u.username.toLowerCase().includes(qLower) ||
                      (u.email || '').toLowerCase().includes(qLower)
                  )
                  .map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{u.fullName}</td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-mono text-slate-800">{u.username}</span>
                        {u.email && <div className="text-slate-400">{u.email}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {ROLE_LABELS[u.roleCode]}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {u.canUseSharedBank ? 'Diizinkan' : 'Tidak'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={u.isActive ? 'aktif' : 'nonaktif'} />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setUserModal({ ...u, password: '' })}
                            className="p-1.5 text-slate-500 hover:text-[#1D4ED8]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {u.id !== user?.id && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDel({
                                  title: 'Hapus Akun Pengguna',
                                  message: `Yakin menghapus akun ${u.fullName} (${u.username})?`,
                                  action: async () => {
                                    await apiFetch(`/api/master/users/${u.id}`, {
                                      method: 'DELETE',
                                    });
                                    toast('Akun dihapus.', 'success');
                                    await loadAll();
                                  },
                                })
                              }
                              className="p-1.5 text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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

      {loading && <div className="text-xs text-slate-400">Memuat data...</div>}

      {/* MODALS */}
      {/* Academic Year Modal */}
      <Modal
        open={Boolean(yearModal)}
        onClose={() => setYearModal(null)}
        title={yearModal?.id ? 'Edit Tahun Pelajaran' : 'Tambah Tahun Pelajaran'}
        maxWidth="max-w-md"
      >
        {yearModal && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                if (yearModal.id) {
                  await apiFetch(`/api/master/academic-years/${yearModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(yearModal),
                  });
                } else {
                  await apiFetch('/api/master/academic-years', {
                    method: 'POST',
                    body: JSON.stringify(yearModal),
                  });
                }
                toast('Tahun pelajaran berhasil disimpan.', 'success');
                setYearModal(null);
                await loadAll();
                onPeriodChanged?.();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <Field label="Nama Tahun Pelajaran *">
              <input
                type="text"
                required
                placeholder="Contoh: 2026/2027"
                value={yearModal.name || ''}
                onChange={(e) => setYearModal({ ...yearModal, name: e.target.value })}
                className="input-field"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tanggal Mulai">
                <input
                  type="date"
                  value={yearModal.startDate || ''}
                  onChange={(e) => setYearModal({ ...yearModal, startDate: e.target.value })}
                  className="input-field"
                />
              </Field>
              <Field label="Tanggal Selesai">
                <input
                  type="date"
                  value={yearModal.endDate || ''}
                  onChange={(e) => setYearModal({ ...yearModal, endDate: e.target.value })}
                  className="input-field"
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={Boolean(yearModal.isActive)}
                onChange={(e) => setYearModal({ ...yearModal, isActive: e.target.checked })}
              />
              <span>Jadikan tahun pelajaran aktif</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setYearModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Class Modal */}
      <Modal
        open={Boolean(classModal)}
        onClose={() => setClassModal(null)}
        title={classModal?.id ? 'Edit Rombongan Belajar' : 'Tambah Rombongan Belajar'}
        maxWidth="max-w-md"
      >
        {classModal && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const body = {
                  name: classModal.name,
                  gradeLevel: classModal.gradeLevel || 'VII',
                  homeroomTeacherName: classModal.homeroomTeacherName || '',
                  capacity: Number(classModal.capacity) || 32,
                  academicYearId: classModal.academicYearId ?? null,
                };
                if (classModal.id) {
                  await apiFetch(`/api/master/classes/${classModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(body),
                  });
                } else {
                  await apiFetch('/api/master/classes', {
                    method: 'POST',
                    body: JSON.stringify(body),
                  });
                }
                toast('Rombongan belajar disimpan.', 'success');
                setClassModal(null);
                await loadAll();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tingkat *">
                <select
                  value={classModal.gradeLevel || 'VII'}
                  onChange={(e) =>
                    setClassModal({
                      ...classModal,
                      gradeLevel: e.target.value as 'VII' | 'VIII' | 'IX',
                    })
                  }
                  className="input-field"
                >
                  <option value="VII">Kelas VII</option>
                  <option value="VIII">Kelas VIII</option>
                  <option value="IX">Kelas IX</option>
                </select>
              </Field>
              <Field label="Nama Rombel *">
                <input
                  type="text"
                  required
                  placeholder="Contoh: VII A"
                  value={classModal.name || ''}
                  onChange={(e) => setClassModal({ ...classModal, name: e.target.value })}
                  className="input-field"
                />
              </Field>
            </div>
            <Field label="Nama Wali Kelas">
              <input
                type="text"
                value={classModal.homeroomTeacherName || ''}
                onChange={(e) =>
                  setClassModal({ ...classModal, homeroomTeacherName: e.target.value })
                }
                className="input-field"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tahun Pelajaran">
                <select
                  value={classModal.academicYearId ?? ''}
                  onChange={(e) =>
                    setClassModal({
                      ...classModal,
                      academicYearId: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="input-field"
                >
                  <option value="">-- Pilih --</option>
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kapasitas Siswa">
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={classModal.capacity ?? 32}
                  onChange={(e) =>
                    setClassModal({ ...classModal, capacity: Number(e.target.value) })
                  }
                  className="input-field font-mono"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setClassModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Subject Modal */}
      <Modal
        open={Boolean(subjectModal)}
        onClose={() => setSubjectModal(null)}
        title={subjectModal?.id ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
        maxWidth="max-w-md"
      >
        {subjectModal && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const body = {
                  code: subjectModal.code,
                  name: subjectModal.name,
                  gradeLevels: subjectModal.gradeLevels?.length
                    ? subjectModal.gradeLevels
                    : ['VII', 'VIII', 'IX'],
                  kkm: Number(subjectModal.kkm) || 75,
                  description: subjectModal.description || '',
                };
                if (subjectModal.id) {
                  await apiFetch(`/api/master/subjects/${subjectModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(body),
                  });
                } else {
                  await apiFetch('/api/master/subjects', {
                    method: 'POST',
                    body: JSON.stringify(body),
                  });
                }
                toast('Mata pelajaran disimpan.', 'success');
                setSubjectModal(null);
                await loadAll();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-3 gap-3">
              <Field label="Kode *">
                <input
                  type="text"
                  required
                  placeholder="MTK"
                  value={subjectModal.code || ''}
                  onChange={(e) =>
                    setSubjectModal({ ...subjectModal, code: e.target.value.toUpperCase() })
                  }
                  className="input-field font-mono"
                />
              </Field>
              <div className="col-span-2">
                <Field label="Nama Mata Pelajaran *">
                  <input
                    type="text"
                    required
                    value={subjectModal.name || ''}
                    onChange={(e) => setSubjectModal({ ...subjectModal, name: e.target.value })}
                    className="input-field"
                  />
                </Field>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tingkat Kelas">
                <div className="flex items-center gap-3 pt-1.5">
                  {(['VII', 'VIII', 'IX'] as const).map((g) => {
                    const checked = (subjectModal.gradeLevels || []).includes(g);
                    return (
                      <label key={g} className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...(subjectModal.gradeLevels || []), g]
                              : (subjectModal.gradeLevels || []).filter((x) => x !== g);
                            setSubjectModal({ ...subjectModal, gradeLevels: next });
                          }}
                        />
                        <span>{g}</span>
                      </label>
                    );
                  })}
                </div>
              </Field>
              <Field label="KKM / KKTP">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={subjectModal.kkm ?? 75}
                  onChange={(e) =>
                    setSubjectModal({ ...subjectModal, kkm: Number(e.target.value) })
                  }
                  className="input-field font-mono"
                />
              </Field>
            </div>
            <Field label="Deskripsi">
              <textarea
                rows={2}
                value={subjectModal.description || ''}
                onChange={(e) => setSubjectModal({ ...subjectModal, description: e.target.value })}
                className="input-field"
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSubjectModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Teacher Modal */}
      <Modal
        open={Boolean(teacherModal)}
        onClose={() => setTeacherModal(null)}
        title={teacherModal?.id ? 'Edit Data Guru' : 'Tambah Data Guru'}
        maxWidth="max-w-lg"
      >
        {teacherModal && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const payload = {
                  nip: teacherModal.nip || '',
                  fullName: teacherModal.fullName || '',
                  gender: (teacherModal.gender as 'L' | 'P') || 'L',
                  phone: teacherModal.phone || '',
                  username: teacherModal.username || '',
                  email: teacherModal.email || '',
                  password: teacherModal.password || '',
                  subjectIds: teacherModal.subjectIds || [],
                  roleCode: teacherModal.roleCode || 'guru',
                  isActive: teacherModal.isActive ?? true,
                  canUseSharedBank: teacherModal.canUseSharedBank ?? true,
                };
                if (teacherModal.id) {
                  await apiFetch(`/api/master/teachers/${teacherModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                } else {
                  await apiFetch('/api/master/teachers', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                }
                toast('Data guru berhasil disimpan.', 'success');
                setTeacherModal(null);
                await loadAll();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Nama Guru *">
                <input
                  type="text"
                  required
                  value={teacherModal.fullName || ''}
                  onChange={(e) => setTeacherModal({ ...teacherModal, fullName: e.target.value })}
                  className="input-field"
                />
              </Field>
              <Field label="NIP (jika ada)">
                <input
                  type="text"
                  value={teacherModal.nip || ''}
                  onChange={(e) => setTeacherModal({ ...teacherModal, nip: e.target.value })}
                  className="input-field font-mono"
                />
              </Field>
              <Field label="Username Login *">
                <input
                  type="text"
                  required
                  value={teacherModal.username || ''}
                  onChange={(e) => setTeacherModal({ ...teacherModal, username: e.target.value })}
                  className="input-field font-mono"
                />
              </Field>
              <Field
                label={
                  teacherModal.id
                    ? 'Password Baru (kosongkan jika tetap)'
                    : 'Password Login (min 6) *'
                }
              >
                <input
                  type="password"
                  required={!teacherModal.id}
                  minLength={teacherModal.id ? 0 : 6}
                  value={teacherModal.password || ''}
                  onChange={(e) => setTeacherModal({ ...teacherModal, password: e.target.value })}
                  className="input-field"
                />
              </Field>
              <Field label="Email (opsional, untuk Google Sign-In)">
                <input
                  type="email"
                  value={teacherModal.email || ''}
                  onChange={(e) => setTeacherModal({ ...teacherModal, email: e.target.value })}
                  className="input-field"
                />
              </Field>
              <Field label="Peran">
                <select
                  value={teacherModal.roleCode || 'guru'}
                  onChange={(e) =>
                    setTeacherModal({
                      ...teacherModal,
                      roleCode: e.target.value as 'guru' | 'wakasek',
                    })
                  }
                  className="input-field"
                >
                  <option value="guru">Guru</option>
                  <option value="wakasek">Wakasek Kurikulum</option>
                </select>
              </Field>
            </div>
            <Field label="Mata Pelajaran yang Diampu">
              {subjects.length === 0 ? (
                <p className="text-xs text-slate-400">Tambahkan mata pelajaran terlebih dahulu.</p>
              ) : (
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {subjects.map((s) => {
                    const checked = (teacherModal.subjectIds || []).includes(s.id);
                    return (
                      <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...(teacherModal.subjectIds || []), s.id]
                              : (teacherModal.subjectIds || []).filter((id) => id !== s.id);
                            setTeacherModal({ ...teacherModal, subjectIds: next });
                          }}
                        />
                        <span className="truncate">{s.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </Field>
            <div className="flex flex-wrap gap-4 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={teacherModal.isActive ?? true}
                  onChange={(e) => setTeacherModal({ ...teacherModal, isActive: e.target.checked })}
                />
                <span>Akun Aktif</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={teacherModal.canUseSharedBank ?? true}
                  onChange={(e) =>
                    setTeacherModal({ ...teacherModal, canUseSharedBank: e.target.checked })
                  }
                />
                <span>Izinkan akses bank soal bersama</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTeacherModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Student Modal */}
      <Modal
        open={Boolean(studentModal)}
        onClose={() => setStudentModal(null)}
        title={studentModal?.id ? 'Edit Peserta Didik' : 'Tambah Peserta Didik'}
        maxWidth="max-w-lg"
      >
        {studentModal && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const payload = {
                  nis: studentModal.nis || '',
                  nisn: studentModal.nisn || '',
                  fullName: studentModal.fullName || '',
                  gender: studentModal.gender || 'L',
                  classId: studentModal.classId ?? null,
                  username: studentModal.username || '',
                  password: studentModal.password || '',
                  status: studentModal.status || 'aktif',
                  isActive: studentModal.isActive ?? true,
                };
                if (studentModal.id) {
                  await apiFetch(`/api/master/students/${studentModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                } else {
                  await apiFetch('/api/master/students', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                }
                toast('Data peserta didik disimpan.', 'success');
                setStudentModal(null);
                await loadAll();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Field label="Nama Lengkap *">
                  <input
                    type="text"
                    required
                    value={studentModal.fullName || ''}
                    onChange={(e) => setStudentModal({ ...studentModal, fullName: e.target.value })}
                    className="input-field"
                  />
                </Field>
              </div>
              <Field label="NIS">
                <input
                  type="text"
                  value={studentModal.nis || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, nis: e.target.value })}
                  className="input-field font-mono"
                />
              </Field>
              <Field label="NISN">
                <input
                  type="text"
                  value={studentModal.nisn || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, nisn: e.target.value })}
                  className="input-field font-mono"
                />
              </Field>
              <Field label="Jenis Kelamin">
                <select
                  value={studentModal.gender || 'L'}
                  onChange={(e) =>
                    setStudentModal({ ...studentModal, gender: e.target.value as 'L' | 'P' })
                  }
                  className="input-field"
                >
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </Field>
              <Field label="Kelas / Rombel">
                <select
                  value={studentModal.classId ?? ''}
                  onChange={(e) =>
                    setStudentModal({
                      ...studentModal,
                      classId: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="input-field"
                >
                  <option value="">-- Belum diatur --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Kelas {c.gradeLevel})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Username Login *">
                <input
                  type="text"
                  required
                  value={studentModal.username || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, username: e.target.value })}
                  className="input-field font-mono"
                />
              </Field>
              <Field
                label={
                  studentModal.id
                    ? 'Password Baru (kosongkan jika tetap)'
                    : 'Password Login (min 4) *'
                }
              >
                <input
                  type="password"
                  required={!studentModal.id}
                  minLength={studentModal.id ? 0 : 4}
                  value={studentModal.password || ''}
                  onChange={(e) => setStudentModal({ ...studentModal, password: e.target.value })}
                  className="input-field"
                />
              </Field>
              <Field label="Status Siswa">
                <select
                  value={studentModal.status || 'aktif'}
                  onChange={(e) =>
                    setStudentModal({
                      ...studentModal,
                      status: e.target.value,
                      isActive: e.target.value === 'aktif',
                    })
                  }
                  className="input-field"
                >
                  <option value="aktif">Aktif</option>
                  <option value="nonaktif">Nonaktif</option>
                  <option value="lulus">Lulus</option>
                  <option value="pindah">Pindah</option>
                </select>
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setStudentModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Account User Modal */}
      <Modal
        open={Boolean(userModal)}
        onClose={() => setUserModal(null)}
        title={userModal?.id ? 'Edit Akun Pengguna' : 'Tambah Akun Pengguna'}
        maxWidth="max-w-md"
      >
        {userModal && (
          <form
            className="space-y-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                if (userModal.id) {
                  await apiFetch(`/api/master/users/${userModal.id}`, {
                    method: 'PUT',
                    body: JSON.stringify(userModal),
                  });
                } else {
                  await apiFetch('/api/master/users', {
                    method: 'POST',
                    body: JSON.stringify(userModal),
                  });
                }
                toast('Akun pengguna disimpan.', 'success');
                setUserModal(null);
                await loadAll();
              } catch (err: unknown) {
                toast((err as Error).message, 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <Field label="Nama Lengkap *">
              <input
                type="text"
                required
                value={userModal.fullName || ''}
                onChange={(e) => setUserModal({ ...userModal, fullName: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Username *">
              <input
                type="text"
                required
                value={userModal.username || ''}
                onChange={(e) => setUserModal({ ...userModal, username: e.target.value })}
                className="input-field font-mono"
              />
            </Field>
            <Field label="Email (opsional, untuk Google Sign-In)">
              <input
                type="email"
                value={userModal.email || ''}
                onChange={(e) => setUserModal({ ...userModal, email: e.target.value })}
                className="input-field"
              />
            </Field>
            <Field label="Hak Akses *">
              <select
                value={userModal.roleCode || 'guru'}
                onChange={(e) =>
                  setUserModal({ ...userModal, roleCode: e.target.value as RoleCode })
                }
                className="input-field"
              >
                <option value="super_admin">Super Administrator</option>
                <option value="wakasek">Wakasek Kurikulum</option>
                <option value="guru">Guru</option>
                <option value="peserta_didik">Peserta Didik</option>
              </select>
            </Field>
            <Field
              label={
                userModal.id
                  ? 'Password Baru (kosongkan jika tidak diubah)'
                  : 'Password (min 6 karakter)'
              }
            >
              <input
                type="password"
                value={userModal.password || ''}
                onChange={(e) => setUserModal({ ...userModal, password: e.target.value })}
                className="input-field"
              />
            </Field>
            <div className="flex flex-col gap-2 text-xs text-slate-700 pt-1">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={userModal.isActive ?? true}
                  onChange={(e) => setUserModal({ ...userModal, isActive: e.target.checked })}
                />
                <span>Status Akun Aktif</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={userModal.canUseSharedBank ?? true}
                  onChange={(e) =>
                    setUserModal({ ...userModal, canUseSharedBank: e.target.checked })
                  }
                />
                <span>Izinkan akses bank soal bersama</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setUserModal(null)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                Simpan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Import Result Summary Modal */}
      <Modal
        open={Boolean(importResult)}
        onClose={() => setImportResult(null)}
        title="Ringkasan Impor Excel"
        maxWidth="max-w-lg"
      >
        {importResult && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-700">
              Berhasil mengimpor <strong className="text-emerald-700">{importResult.imported}</strong>{' '}
              dari <strong>{importResult.totalRows}</strong> baris data.
            </p>
            {importResult.errors.length > 0 && (
              <div className="border border-amber-200 bg-amber-50/70 rounded-lg p-3 max-h-56 overflow-y-auto">
                <div className="text-xs font-semibold text-amber-900 mb-1.5">
                  Baris yang dilewati ({importResult.errors.length}):
                </div>
                <ul className="text-xs text-amber-800 space-y-1 list-disc list-inside">
                  {importResult.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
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

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="space-y-1">
    <label className="block text-xs font-medium text-slate-700">{label}</label>
    {children}
  </div>
);

const SearchInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}> = ({ value, onChange, placeholder }) => (
  <div className="relative w-full sm:w-64">
    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
    />
  </div>
);
