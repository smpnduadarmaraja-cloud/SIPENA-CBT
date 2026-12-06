import React, { useCallback, useEffect, useState } from 'react';
import { Printer, FileDown, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { apiDownloadFile, apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { exportOfficialPdf, exportOfficialWord } from '../../lib/exportDocs.ts';
import { SchoolCrest, useToast } from '../ui/Common.tsx';
import type { SchoolProfile } from '../../types/sipena.ts';

interface ReportDefinition {
  key: string;
  label: string;
  description: string;
}

const REPORT_LIST: ReportDefinition[] = [
  {
    key: 'daftar_asesmen_guru',
    label: '1. Daftar Asesmen Guru',
    description: 'Ringkasan seluruh asesmen beserta guru pembuat, jumlah soal, peserta, dan rata-rata.',
  },
  {
    key: 'daftar_peserta',
    label: '2. Daftar Peserta Asesmen',
    description: 'Daftar peserta terdaftar lengkap dengan NIS, NISN, kelas, username, ruang, dan sesi.',
  },
  {
    key: 'daftar_hadir',
    label: '3. Daftar Hadir Peserta Asesmen',
    description: 'Lembar presensi resmi siap cetak dengan kolom tanda tangan peserta.',
  },
  {
    key: 'rekap_nilai_kelas',
    label: '4. Rekapitulasi Nilai per Kelas',
    description: 'Daftar nilai akhir, capaian persen, KKM, dan status ketuntasan per rombongan belajar.',
  },
  {
    key: 'rekap_nilai_mapel',
    label: '5. Rekapitulasi Nilai per Mata Pelajaran',
    description: 'Daftar perolehan nilai peserta didik dikelompokkan menurut mata pelajaran.',
  },
  {
    key: 'hasil_individu',
    label: '6. Laporan Hasil Asesmen Individu',
    description: 'Rincian capaian asesmen per peserta didik siap arsip dan cetak.',
  },
  {
    key: 'analisis_butir_soal',
    label: '7. Analisis Butir Soal',
    description: 'Indeks kesulitan (P), daya pembeda (D), persentase benar, dan rekomendasi evaluasi soal.',
  },
  {
    key: 'analisis_tp',
    label: '8. Analisis Ketercapaian TP',
    description: 'Persentase ketercapaian Tujuan Pembelajaran lintas butir soal asesmen.',
  },
  {
    key: 'rekap_formatif',
    label: '9. Rekapitulasi Asesmen Formatif',
    description: 'Khusus rangkuman pelaksanaan asesmen formatif (kuis, latihan, tes harian, diagnostik).',
  },
  {
    key: 'rekap_sumatif',
    label: '10. Rekapitulasi Asesmen Sumatif',
    description: 'Khusus rangkuman pelaksanaan asesmen sumatif (SLM, ATS, AAS, AAT, Ujian Sekolah).',
  },
  {
    key: 'laporan_pelaksanaan_sekolah',
    label: '11. Laporan Pelaksanaan Asesmen Sekolah',
    description: 'Laporan menyeluruh tingkat sekolah untuk Wakasek Kurikulum dan Kepala Sekolah.',
  },
];

interface ReportPayload {
  school: SchoolProfile | null;
  title: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

export const ReportsView: React.FC = () => {
  const { user, school: authSchool } = useAuth();
  const { toast } = useToast();
  const isAdminOrWakasek = user?.role === 'super_admin' || user?.role === 'wakasek';

  const [reportType, setReportType] = useState<string>('daftar_asesmen_guru');
  const [assessmentId, setAssessmentId] = useState('');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [yearId, setYearId] = useState('');
  const [semesterId, setSemesterId] = useState('');
  const [category, setCategory] = useState('all');

  const [assessments, setAssessments] = useState<Array<{ id: number; title: string }>>([]);
  const [classes, setClasses] = useState<Array<{ id: number; name: string }>>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [teachers, setTeachers] = useState<Array<{ userId: number; fullName: string }>>([]);
  const [years, setYears] = useState<
    Array<{ id: number; name: string; semesters?: Array<{ id: number; name: string }> }>
  >([]);

  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloadingExcel, setDownloadingExcel] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<Array<{ id: number; title: string }>>('/api/assessments'),
      apiFetch<Array<{ id: number; name: string }>>('/api/master/classes'),
      apiFetch<Array<{ id: number; name: string }>>('/api/master/subjects'),
      apiFetch<
        Array<{ id: number; name: string; semesters?: Array<{ id: number; name: string }> }>
      >('/api/master/academic-years'),
      isAdminOrWakasek
        ? apiFetch<Array<{ userId: number; fullName: string }>>('/api/master/teachers')
        : Promise.resolve([]),
    ])
      .then(([aRes, cRes, sRes, yRes, tRes]) => {
        setAssessments(aRes);
        setClasses(cRes);
        setSubjects(sRes);
        setYears(yRes);
        setTeachers(tRes);
      })
      .catch(() => {});
  }, [isAdminOrWakasek]);

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    if (assessmentId) qs.set('assessmentId', assessmentId);
    if (classId) qs.set('classId', classId);
    if (subjectId) qs.set('subjectId', subjectId);
    if (teacherId) qs.set('teacherId', teacherId);
    if (yearId) qs.set('academicYearId', yearId);
    if (semesterId) qs.set('semesterId', semesterId);
    if (category !== 'all') qs.set('category', category);
    return qs.toString();
  }, [assessmentId, classId, subjectId, teacherId, yearId, semesterId, category]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString();
      const data = await apiFetch<ReportPayload>(
        `/api/reports/${reportType}${qs ? `?${qs}` : ''}`
      );
      setReport(data);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyusun pratinjau laporan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [reportType, buildQueryString, toast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const school = report?.school || authSchool;
  const currentDef = REPORT_LIST.find((r) => r.key === reportType) || REPORT_LIST[0];
  const selectedYear = years.find((y) => String(y.id) === yearId);

  const metaLines = [
    selectedYear
      ? `Tahun Pelajaran: ${selectedYear.name}${
          semesterId
            ? ` · Semester ${selectedYear.semesters?.find((s) => String(s.id) === semesterId)?.name || ''}`
            : ''
        }`
      : '',
    `Dicetak pada: ${new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })}`,
  ].filter(Boolean);

  const handleExcel = async () => {
    setDownloadingExcel(true);
    try {
      const qs = buildQueryString();
      await apiDownloadFile(
        `/api/reports/${reportType}/excel${qs ? `?${qs}` : ''}`,
        `laporan_${reportType}_sipena.xlsx`
      );
      toast('Laporan Excel berhasil diunduh.', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengunduh Excel.', 'error');
    } finally {
      setDownloadingExcel(false);
    }
  };

  const handlePdf = () => {
    if (!report) return;
    exportOfficialPdf({
      school,
      title: report.title,
      metaLines,
      headers: report.headers,
      rows: report.rows,
      filename: `laporan_${reportType}_sipena.pdf`,
    });
  };

  const handleWord = () => {
    if (!report) return;
    exportOfficialWord({
      school,
      title: report.title,
      metaLines,
      headers: report.headers,
      rows: report.rows,
      filename: `laporan_${reportType}_sipena.doc`,
    });
  };

  const todayId = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      {/* Header & Export Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Pusat Laporan Resmi</h2>
          <p className="text-xs text-slate-500 mt-1">
            {currentDef.description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={loadReport} className="btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!report}
            className="btn-secondary text-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak</span>
          </button>
          <button
            type="button"
            onClick={handlePdf}
            disabled={!report}
            className="btn-navy text-xs"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Unduh PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExcel}
            disabled={!report || downloadingExcel}
            className="btn-primary text-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{downloadingExcel ? 'Menyiapkan...' : 'Unduh Excel'}</span>
          </button>
          <button
            type="button"
            onClick={handleWord}
            disabled={!report}
            className="btn-secondary text-xs"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Unduh Word</span>
          </button>
        </div>
      </div>

      {/* Selector & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs no-print">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="lg:col-span-2">
            <label className="block text-slate-500 mb-1 font-medium">Jenis Laporan (11 Format Resmi)</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="input-field font-medium text-[#0B1F3A]"
            >
              {REPORT_LIST.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Asesmen</label>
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
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Kelas / Rombel</label>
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
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Mata Pelajaran</label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="input-field"
            >
              <option value="">Semua Mapel</option>
              {subjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          {isAdminOrWakasek && (
            <div>
              <label className="block text-slate-500 mb-1">Guru Pembuat</label>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="input-field"
              >
                <option value="">Semua Guru</option>
                {teachers.map((t) => (
                  <option key={t.userId} value={String(t.userId)}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-slate-500 mb-1">Tahun Pelajaran</label>
            <select
              value={yearId}
              onChange={(e) => {
                setYearId(e.target.value);
                setSemesterId('');
              }}
              className="input-field"
            >
              <option value="">Semua Tahun</option>
              {years.map((y) => (
                <option key={y.id} value={String(y.id)}>
                  {y.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Semester</label>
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
          {!['rekap_formatif', 'rekap_sumatif'].includes(reportType) && (
            <div>
              <label className="block text-slate-500 mb-1">Kategori</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="input-field"
              >
                <option value="all">Formatif &amp; Sumatif</option>
                <option value="formatif">Formatif Saja</option>
                <option value="sumatif">Sumatif Saja</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Official Printable Document Preview */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10 print:border-none print:p-0 print:rounded-none">
        {/* KOP SURAT RESMI */}
        <div className="flex items-center gap-4 pb-4 border-b-2 border-[#0B1F3A] relative">
          <SchoolCrest school={school} sizeClass="w-16 h-16" />
          <div className="flex-1 text-center">
            <div className="text-xs font-bold tracking-wide text-[#0B1F3A] uppercase">
              {school?.kopLine1 || 'PEMERINTAH KABUPATEN SUMEDANG'}
            </div>
            <div className="text-xs font-bold tracking-wide text-[#0B1F3A] uppercase">
              {school?.kopLine2 || 'DINAS PENDIDIKAN'}
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-[#0B1F3A] tracking-tight uppercase mt-0.5">
              {school?.name || 'SMP NEGERI 2 DARMARAJA'}
            </div>
            <div className="text-[11px] text-slate-600 mt-0.5">
              {school?.address ||
                'Jalan Pataruman, Desa Neglasari, Kecamatan Darmaraja, Kabupaten Sumedang, Provinsi Jawa Barat'}
            </div>
            {(school?.npsn || school?.phone || school?.email) && (
              <div className="text-[10px] text-slate-500 mt-0.5">
                {[school.npsn ? `NPSN: ${school.npsn}` : '', school.phone, school.email]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
          <div className="w-16 hidden sm:block" aria-hidden="true" />
        </div>
        <div className="h-[2px] bg-[#C9971A] mt-0.5 mb-6" />

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500">Menyusun dokumen laporan...</div>
        ) : report ? (
          <>
            <div className="text-center mb-5">
              <h3 className="text-sm sm:text-base font-bold text-[#0B1F3A] uppercase">
                {report.title}
              </h3>
              {metaLines.map((line, i) => (
                <div key={i} className="text-xs text-slate-500 mt-0.5">
                  {line}
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-300 text-[11px]">
                <thead>
                  <tr className="bg-[#0B1F3A] text-white">
                    {report.headers.map((h, i) => (
                      <th
                        key={i}
                        className="border border-slate-400 px-2.5 py-2 text-center font-semibold"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={Math.max(1, report.headers.length)}
                        className="border border-slate-300 py-10 text-center text-slate-500"
                      >
                        Belum ada data yang sesuai dengan filter laporan yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    report.rows.map((row, ri) => (
                      <tr key={ri} className={ri % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className={`border border-slate-300 px-2.5 py-1.5 text-slate-800 ${
                              ci === 0 ? 'text-center font-mono' : ''
                            }`}
                          >
                            {cell === null || cell === undefined || cell === ''
                              ? '-'
                              : String(cell)}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Official Signature Block */}
            <div className="mt-10 flex justify-end">
              <div className="w-64 text-xs text-slate-800">
                <div>Darmaraja, {todayId}</div>
                <div>Mengetahui,</div>
                <div>Kepala Sekolah</div>
                <div className="h-16" />
                <div className="font-bold underline">
                  {school?.principalName || '(........................................)'}
                </div>
                {school?.principalNip && (
                  <div className="font-mono text-[11px] text-slate-600 mt-0.5">
                    NIP. {school.principalNip}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};
