import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Save,
  Plus,
  X,
  Download,
  Upload,
  RefreshCw,
  Search,
  Settings,
  History,
  HardDrive,
} from 'lucide-react';
import { apiDownloadFile, apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import {
  ConfirmDialog,
  EmptyState,
  formatDateTimeId,
  useToast,
} from '../ui/Common.tsx';
import {
  DEFAULT_FORMATIF_SUBTYPES,
  DEFAULT_SUMATIF_SUBTYPES,
  ROLE_LABELS,
  type RoleCode,
} from '../../types/sipena.ts';

interface ActivityLogRow {
  id: number;
  userName: string;
  userRole: string;
  action: string;
  module: string;
  ipAddress: string | null;
  createdAt: string;
}

type SettingsTab = 'config' | 'logs' | 'backup';

export const SettingsView: React.FC = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const isSuperAdmin = user?.role === 'super_admin';

  const [tab, setTab] = useState<SettingsTab>('config');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // App config values
  const [requireApproval, setRequireApproval] = useState(false);
  const [defaultKkm, setDefaultKkm] = useState(75);
  const [autosaveSec, setAutosaveSec] = useState(15);
  const [warningMin, setWarningMin] = useState(5);
  const [allowSharedBank, setAllowSharedBank] = useState(true);
  const [tabWarning, setTabWarning] = useState(true);
  const [formatifSubtypes, setFormatifSubtypes] = useState<string[]>(DEFAULT_FORMATIF_SUBTYPES);
  const [sumatifSubtypes, setSumatifSubtypes] = useState<string[]>(DEFAULT_SUMATIF_SUBTYPES);
  const [newFormatif, setNewFormatif] = useState('');
  const [newSumatif, setNewSumatif] = useState('');

  // Logs
  const [logs, setLogs] = useState<ActivityLogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState('');

  // Backup/Restore
  const fileRef = useRef<HTMLInputElement>(null);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    payload: unknown;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ map: Record<string, unknown> }>('/api/settings');
      const m = res.map || {};
      setRequireApproval(Boolean(m.require_assessment_approval));
      setDefaultKkm(Number(m.default_kkm) || 75);
      setAutosaveSec(Number(m.autosave_interval_seconds) || 15);
      setWarningMin(Number(m.warning_time_minutes) || 5);
      setAllowSharedBank(
        m.allow_shared_question_bank === undefined ? true : Boolean(m.allow_shared_question_bank)
      );
      setTabWarning(m.exam_tab_warning === undefined ? true : Boolean(m.exam_tab_warning));
      const subObj = m.custom_assessment_subtypes as
        | { formatif?: string[]; sumatif?: string[] }
        | undefined;
      if (subObj) {
        if (Array.isArray(subObj.formatif) && subObj.formatif.length > 0) {
          setFormatifSubtypes(subObj.formatif);
        }
        if (Array.isArray(subObj.sumatif) && subObj.sumatif.length > 0) {
          setSumatifSubtypes(subObj.sumatif);
        }
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat pengaturan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const rows = await apiFetch<ActivityLogRow[]>('/api/activity-logs?limit=150');
      setLogs(rows);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memuat riwayat aktivitas.', 'error');
    } finally {
      setLoadingLogs(false);
    }
  }, [toast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (tab === 'logs') loadLogs();
  }, [tab, loadLogs]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setSaving(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          settings: {
            require_assessment_approval: requireApproval,
            default_kkm: Number(defaultKkm) || 75,
            autosave_interval_seconds: Math.max(5, Math.min(120, Number(autosaveSec) || 15)),
            warning_time_minutes: Math.max(1, Math.min(60, Number(warningMin) || 5)),
            allow_shared_question_bank: allowSharedBank,
            exam_tab_warning: tabWarning,
            custom_assessment_subtypes: {
              formatif: formatifSubtypes,
              sumatif: sumatifSubtypes,
            },
          },
        }),
      });
      toast('Konfigurasi aplikasi berhasil disimpan.', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      await apiDownloadFile(
        '/api/backup/export',
        `backup_sipena_${new Date().toISOString().slice(0, 10)}.json`
      );
      toast('Berkas backup JSON berhasil diunduh.', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengunduh backup.', 'error');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || parsed.app !== 'SIPENA CBT' || !parsed.data) {
        toast('Berkas bukan format backup SIPENA CBT yang valid.', 'error');
        return;
      }
      setPendingRestore({ fileName: file.name, payload: parsed });
    } catch {
      toast('Gagal membaca berkas JSON backup.', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{
        restored: { subjects: number; academicYears: number; classes: number; settings: number };
      }>('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(pendingRestore.payload),
      });
      toast(
        `Pemulihan selesai: ${res.restored.subjects} mapel, ${res.restored.academicYears} tahun pelajaran, ${res.restored.classes} kelas, ${res.restored.settings} pengaturan.`,
        'success'
      );
      setPendingRestore(null);
      loadSettings();
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal memulihkan data backup.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.userName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.module.toLowerCase().includes(q)
    );
  }, [logs, logSearch]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B1F3A]">Pengaturan Sistem</h2>
        <p className="text-xs text-slate-500 mt-1">
          Kelola kebijakan asesmen, jenis asesmen formatif/sumatif khusus, riwayat aktivitas pengguna, serta backup dan pemulihan data.
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {[
          { id: 'config' as const, label: 'Konfigurasi Aplikasi', icon: Settings },
          { id: 'logs' as const, label: 'Riwayat Aktivitas', icon: History },
          ...(isSuperAdmin
            ? [{ id: 'backup' as const, label: 'Backup & Pemulihan', icon: HardDrive }]
            : []),
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap -mb-px ${
                tab === t.id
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

      {/* TAB 1: CONFIG */}
      {tab === 'config' && (
        loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
            Memuat konfigurasi...
          </div>
        ) : (
          <form onSubmit={handleSaveSettings} className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="text-sm font-bold text-[#0B1F3A]">
                  Kebijakan Umum &amp; Pelaksanaan CBT
                </h3>
                {!isSuperAdmin && (
                  <span className="text-[11px] text-slate-500">
                    Hanya Super Administrator yang dapat mengubah konfigurasi
                  </span>
                )}
              </div>

              <div className="space-y-3 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={requireApproval}
                    onChange={(e) => setRequireApproval(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-900">
                      Wajibkan persetujuan Wakasek Kurikulum sebelum publikasi
                    </strong>
                    <span className="block text-slate-500 mt-0.5">
                      Jika aktif, asesmen yang diajukan guru akan berstatus Menunggu Persetujuan hingga disetujui Wakasek/Admin.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={allowSharedBank}
                    onChange={(e) => setAllowSharedBank(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-900">
                      Izinkan penggunaan Bank Soal Bersama secara bawaan
                    </strong>
                    <span className="block text-slate-500 mt-0.5">
                      Guru dapat memanfaatkan bank soal berstatus bersama milik sekolah (tetap dapat diatur per akun guru).
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={tabWarning}
                    onChange={(e) => setTabWarning(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-900">
                      Catat perpindahan tab/jendela saat ujian berlangsung
                    </strong>
                    <span className="block text-slate-500 mt-0.5">
                      Jumlah perpindahan tab peserta didik ditampilkan di halaman Monitoring Pelaksanaan CBT.
                    </span>
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    KKM / KKTP Bawaan
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!isSuperAdmin}
                    value={defaultKkm}
                    onChange={(e) => setDefaultKkm(Number(e.target.value) || 75)}
                    className="input-field font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Interval Autosave CBT (detik)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    disabled={!isSuperAdmin}
                    value={autosaveSec}
                    onChange={(e) => setAutosaveSec(Number(e.target.value) || 15)}
                    className="input-field font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Peringatan Sisa Waktu (menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    disabled={!isSuperAdmin}
                    value={warningMin}
                    onChange={(e) => setWarningMin(Number(e.target.value) || 5)}
                    className="input-field font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Custom Assessment Subtypes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Formatif */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                <h4 className="font-bold text-[#0B1F3A] text-sm">
                  Daftar Jenis Asesmen Formatif
                </h4>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {formatifSubtypes.map((st) => (
                    <div key={st} className="flex items-center justify-between px-3 py-2">
                      <span className="text-slate-800">{st}</span>
                      {isSuperAdmin && formatifSubtypes.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormatifSubtypes((prev) => prev.filter((x) => x !== st))
                          }
                          className="text-slate-400 hover:text-red-600 p-0.5"
                          title="Hapus jenis"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {isSuperAdmin && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newFormatif}
                      onChange={(e) => setNewFormatif(e.target.value)}
                      placeholder="Tambah jenis formatif baru..."
                      className="input-field text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = newFormatif.trim();
                        if (val && !formatifSubtypes.includes(val)) {
                          setFormatifSubtypes((prev) => [...prev, val]);
                          setNewFormatif('');
                        }
                      }}
                      className="btn-secondary text-xs shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah
                    </button>
                  </div>
                )}
              </div>

              {/* Sumatif */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
                <h4 className="font-bold text-[#0B1F3A] text-sm">
                  Daftar Jenis Asesmen Sumatif
                </h4>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {sumatifSubtypes.map((st) => (
                    <div key={st} className="flex items-center justify-between px-3 py-2">
                      <span className="text-slate-800">{st}</span>
                      {isSuperAdmin && sumatifSubtypes.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSumatifSubtypes((prev) => prev.filter((x) => x !== st))
                          }
                          className="text-slate-400 hover:text-red-600 p-0.5"
                          title="Hapus jenis"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {isSuperAdmin && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSumatif}
                      onChange={(e) => setNewSumatif(e.target.value)}
                      placeholder="Tambah jenis sumatif baru..."
                      className="input-field text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = newSumatif.trim();
                        if (val && !sumatifSubtypes.includes(val)) {
                          setSumatifSubtypes((prev) => [...prev, val]);
                          setNewSumatif('');
                        }
                      }}
                      className="btn-secondary text-xs shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah
                    </button>
                  </div>
                )}
              </div>
            </div>

            {isSuperAdmin && (
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="btn-primary text-xs px-5">
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Menyimpan...' : 'Simpan Seluruh Pengaturan'}</span>
                </button>
              </div>
            )}
          </form>
        )
      )}

      {/* TAB 2: ACTIVITY LOGS */}
      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Cari pengguna, aktivitas, atau modul..."
                className="input-field pl-9 text-xs"
              />
            </div>
            <button type="button" onClick={loadLogs} className="btn-secondary text-xs self-start">
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Segarkan</span>
            </button>
          </div>

          {loadingLogs ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
              Memuat riwayat aktivitas...
            </div>
          ) : filteredLogs.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              title="Belum ada catatan aktivitas"
              description="Setiap tindakan penting pengguna tercatat otomatis di sini untuk audit keamanan."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-3 px-4">Waktu</th>
                      <th className="py-3 px-4">Pengguna</th>
                      <th className="py-3 px-4">Modul</th>
                      <th className="py-3 px-4">Aktivitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatDateTimeId(l.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="font-semibold text-[#0B1F3A]">{l.userName}</span>
                          <span className="text-slate-400">
                            {' '}
                            · {ROLE_LABELS[l.userRole as RoleCode] || l.userRole}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 uppercase">
                          {l.module}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{l.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BACKUP & RESTORE */}
      {tab === 'backup' && isSuperAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-[#0B1F3A] text-[#FDE047] flex items-center justify-center">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0B1F3A]">Unduh Backup Database (JSON)</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Mengekspor profil sekolah, tahun pelajaran, semester, rombel, mata pelajaran, TP, bank soal, kisi-kisi, asesmen, jadwal, dan konfigurasi aplikasi secara aman tanpa menyertakan sandi/token sesi.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadBackup}
              disabled={downloadingBackup}
              className="btn-navy text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingBackup ? 'Menyiapkan Backup...' : 'Unduh Backup JSON'}</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 text-[#1D4ED8] flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0B1F3A]">Pulihkan dari Berkas Backup</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Memulihkan data mata pelajaran, tahun pelajaran, rombongan belajar, dan pengaturan aplikasi secara aditif (tidak menghapus data nilai atau akun yang sudah ada).
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              onChange={handleSelectRestoreFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="btn-secondary text-xs"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Pilih Berkas Backup (.json)</span>
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        onClose={() => setPendingRestore(null)}
        onConfirm={handleConfirmRestore}
        title="Konfirmasi Pemulihan Data"
        message={`Pulihkan data referensi dan pengaturan dari berkas "${pendingRestore?.fileName || ''}"? Data yang sudah ada dengan kode/nama sama akan tetap aman.`}
        confirmLabel="Pulihkan Sekarang"
        loading={restoring}
      />
    </div>
  );
};
