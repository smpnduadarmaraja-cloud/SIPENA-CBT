import React, { useState } from 'react';
import {
  LayoutDashboard,
  Database,
  BookOpenCheck,
  TableProperties,
  FilePlus2,
  CalendarClock,
  MonitorPlay,
  ClipboardCheck,
  Award,
  BarChart3,
  FileSpreadsheet,
  Settings,
  LogOut,
  Menu,
  X,
  KeyRound,
  UserCircle2,
} from 'lucide-react';
import { useAuth } from '../lib/authContext.tsx';
import { ROLE_LABELS, type RoleCode } from '../types/sipena.ts';
import { Modal, SchoolCrest, useToast } from './ui/Common.tsx';
import { apiFetch } from '../lib/api.ts';

export type NavKey =
  | 'dashboard'
  | 'master'
  | 'bank_soal'
  | 'kisi_kisi'
  | 'buat_asesmen'
  | 'jadwal'
  | 'pelaksanaan'
  | 'pemeriksaan'
  | 'hasil'
  | 'analisis'
  | 'laporan'
  | 'pengaturan';

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: RoleCode[];
  group: 'utama' | 'asesmen' | 'evaluasi' | 'sistem';
}

export const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['super_admin', 'wakasek', 'guru', 'peserta_didik'],
    group: 'utama',
  },
  {
    key: 'master',
    label: 'Master Data',
    icon: Database,
    roles: ['super_admin', 'wakasek'],
    group: 'utama',
  },
  {
    key: 'bank_soal',
    label: 'Bank Soal',
    icon: BookOpenCheck,
    roles: ['super_admin', 'wakasek', 'guru'],
    group: 'asesmen',
  },
  {
    key: 'kisi_kisi',
    label: 'Kisi-Kisi Asesmen',
    icon: TableProperties,
    roles: ['super_admin', 'wakasek', 'guru'],
    group: 'asesmen',
  },
  {
    key: 'buat_asesmen',
    label: 'Buat Asesmen',
    icon: FilePlus2,
    roles: ['super_admin', 'wakasek', 'guru'],
    group: 'asesmen',
  },
  {
    key: 'jadwal',
    label: 'Jadwal Asesmen',
    icon: CalendarClock,
    roles: ['super_admin', 'wakasek', 'guru', 'peserta_didik'],
    group: 'asesmen',
  },
  {
    key: 'pelaksanaan',
    label: 'Pelaksanaan Asesmen',
    icon: MonitorPlay,
    roles: ['super_admin', 'wakasek', 'guru', 'peserta_didik'],
    group: 'asesmen',
  },
  {
    key: 'pemeriksaan',
    label: 'Pemeriksaan Jawaban',
    icon: ClipboardCheck,
    roles: ['super_admin', 'wakasek', 'guru'],
    group: 'evaluasi',
  },
  {
    key: 'hasil',
    label: 'Hasil Asesmen',
    icon: Award,
    roles: ['super_admin', 'wakasek', 'guru', 'peserta_didik'],
    group: 'evaluasi',
  },
  {
    key: 'analisis',
    label: 'Analisis Asesmen',
    icon: BarChart3,
    roles: ['super_admin', 'wakasek', 'guru'],
    group: 'evaluasi',
  },
  {
    key: 'laporan',
    label: 'Laporan',
    icon: FileSpreadsheet,
    roles: ['super_admin', 'wakasek', 'guru'],
    group: 'evaluasi',
  },
  {
    key: 'pengaturan',
    label: 'Pengaturan',
    icon: Settings,
    roles: ['super_admin', 'wakasek'],
    group: 'sistem',
  },
];

const GROUP_LABELS: Record<NavItem['group'], string> = {
  utama: 'Utama',
  asesmen: 'Asesmen & CBT',
  evaluasi: 'Evaluasi & Laporan',
  sistem: 'Sistem',
};

export const Layout: React.FC<{
  activeNav: NavKey;
  onSelectNav: (key: NavKey) => void;
  activePeriodLabel?: string;
  children: React.ReactNode;
}> = ({ activeNav, onSelectNav, activePeriodLabel, children }) => {
  const { user, school, logout } = useAuth();
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  if (!user) return null;

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentNav = allowedItems.find((i) => i.key === activeNav) || allowedItems[0];
  const groups: NavItem['group'][] = ['utama', 'asesmen', 'evaluasi', 'sistem'];

  const handleChangePass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass.length < 6) {
      toast('Password baru minimal 6 karakter.', 'error');
      return;
    }
    setSavingPass(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPass || undefined, newPassword: newPass }),
      });
      toast('Password berhasil diperbarui.', 'success');
      setCurPass('');
      setNewPass('');
      setProfileOpen(false);
    } catch (err: unknown) {
      toast((err as Error).message || 'Gagal mengubah password.', 'error');
    } finally {
      setSavingPass(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B1F3A] text-white select-none">
      {/* Brand Header */}
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <SchoolCrest school={school} sizeClass="w-9 h-9" />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-white truncate">
              SIPENA CBT
            </div>
            <div className="text-[11px] text-slate-300 truncate">
              {school?.name || 'SMPN 2 Darmaraja'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden text-slate-300 hover:text-white p-1"
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation List */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Menu utama">
        {groups.map((grp) => {
          const items = allowedItems.filter((i) => i.group === grp);
          if (items.length === 0) return null;
          return (
            <div key={grp}>
              <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                {GROUP_LABELS[grp]}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        onSelectNav(item.key);
                        setDrawerOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors text-left whitespace-nowrap ${
                        active
                          ? 'bg-[#1D4ED8] text-white'
                          : 'text-slate-200/90 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#FDE047]' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom User Card */}
      <div className="p-3 border-t border-white/10 shrink-0">
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-white/8 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-full bg-[#183E70] border border-[#C9971A]/50 flex items-center justify-center text-xs font-bold text-[#FDE047] shrink-0">
            {user.fullName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-400 truncate">
              {ROLE_LABELS[user.role]}
              {user.studentProfile?.className ? ` · ${user.studentProfile.className}` : ''}
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={logout}
          className="mt-1.5 w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F9FC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-950/50 backdrop-blur-[1px] no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside className="w-68 max-w-[85vw] h-full shadow-2xl">{renderSidebarContent()}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Single-Row Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 font-medium whitespace-nowrap">
                SIPENA CBT
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-[#0B1F3A] truncate">
                {currentNav?.label || 'Dashboard'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {activePeriodLabel && (
              <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
                {activePeriodLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="flex items-center gap-2 text-xs font-medium text-slate-700 hover:text-[#0B1F3A] whitespace-nowrap shrink-0"
            >
              <UserCircle2 className="w-4 h-4 text-slate-400" />
              <span className="hidden sm:inline max-w-[160px] truncate">{user.fullName}</span>
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Profile & Change Password Modal */}
      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title="Profil Akun Pengguna"
        subtitle={ROLE_LABELS[user.role]}
        maxWidth="max-w-md"
      >
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 text-xs border-b border-slate-200 pb-4">
            <div>
              <div className="text-slate-500">Nama Lengkap</div>
              <div className="font-semibold text-slate-900 mt-0.5">{user.fullName}</div>
            </div>
            <div>
              <div className="text-slate-500">Username</div>
              <div className="font-mono text-slate-900 mt-0.5">{user.username}</div>
            </div>
            {user.email && (
              <div className="col-span-2">
                <div className="text-slate-500">Email</div>
                <div className="text-slate-900 mt-0.5">{user.email}</div>
              </div>
            )}
            {user.teacherProfile?.nip && (
              <div>
                <div className="text-slate-500">NIP</div>
                <div className="font-mono text-slate-900 mt-0.5">{user.teacherProfile.nip}</div>
              </div>
            )}
            {user.studentProfile && (
              <>
                <div>
                  <div className="text-slate-500">NIS / NISN</div>
                  <div className="font-mono text-slate-900 mt-0.5">
                    {user.studentProfile.nis || '-'} / {user.studentProfile.nisn || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Kelas</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {user.studentProfile.className || 'Belum diatur'}
                  </div>
                </div>
              </>
            )}
          </div>

          <form onSubmit={handleChangePass} className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A]">
              <KeyRound className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Ubah / Atur Password Login</span>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">
                Password Saat Ini (kosongkan jika login Google tanpa password)
              </label>
              <input
                type="password"
                value={curPass}
                onChange={(e) => setCurPass(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">
                Password Baru (minimal 6 karakter)
              </label>
              <input
                type="password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                required
              />
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingPass}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors disabled:opacity-50"
              >
                {savingPass ? 'Menyimpan...' : 'Simpan Password'}
              </button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
};
