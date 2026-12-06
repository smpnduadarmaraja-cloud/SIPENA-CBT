export type RoleCode = 'super_admin' | 'wakasek' | 'guru' | 'peserta_didik';

export type QuestionType =
  | 'pg'
  | 'pg_kompleks'
  | 'benar_salah'
  | 'menjodohkan'
  | 'isian_singkat'
  | 'uraian';

export type DifficultyLevel = 'mudah' | 'sedang' | 'sulit';

export type AssessmentCategory = 'formatif' | 'sumatif';

export type AssessmentStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'returned'
  | 'published'
  | 'ongoing'
  | 'completed'
  | 'archived';

export interface SchoolProfile {
  id: number;
  name: string;
  npsn: string;
  address: string;
  village: string;
  district: string;
  regency: string;
  province: string;
  postalCode: string;
  phone: string;
  email: string;
  website: string;
  principalName: string;
  principalNip: string;
  educationLevel: string;
  logoData: string | null;
  logoMime: string | null;
  kopLine1: string;
  kopLine2: string;
}

export interface AuthUser {
  id: number;
  uid: string | null;
  username: string;
  email: string | null;
  fullName: string;
  role: RoleCode;
  roleName: string;
  isActive: boolean;
  canUseSharedBank: boolean;
  extraPermissions: string[];
  teacherProfile?: {
    id: number;
    nip: string;
    subjectIds: number[];
    subjectNames?: string[];
  } | null;
  studentProfile?: {
    id: number;
    nis: string;
    nisn: string;
    gender: string;
    classId: number | null;
    className?: string;
    gradeLevel?: string;
  } | null;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  pg: 'Pilihan Ganda',
  pg_kompleks: 'Pilihan Ganda Kompleks',
  benar_salah: 'Benar - Salah',
  menjodohkan: 'Menjodohkan',
  isian_singkat: 'Isian Singkat',
  uraian: 'Uraian / Essay',
};

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  mudah: 'Mudah',
  sedang: 'Sedang',
  sulit: 'Sulit',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draf',
  pending_approval: 'Menunggu Persetujuan',
  approved: 'Disetujui',
  returned: 'Dikembalikan',
  published: 'Dipublikasikan',
  ongoing: 'Berlangsung',
  completed: 'Selesai',
  archived: 'Diarsipkan',
  not_started: 'Belum Mulai',
  in_progress: 'Sedang Mengerjakan',
  submitted: 'Sudah Mengumpulkan',
  auto_submitted: 'Terkumpul Otomatis',
  reset: 'Direset (Akses Ulang)',
  pending_grading: 'Menunggu Koreksi Uraian',
  graded: 'Sudah Dikoreksi',
};

export const ROLE_LABELS: Record<RoleCode, string> = {
  super_admin: 'Super Administrator',
  wakasek: 'Wakasek Kurikulum',
  guru: 'Guru',
  peserta_didik: 'Peserta Didik',
};

export const DEFAULT_FORMATIF_SUBTYPES = [
  'Kuis',
  'Latihan',
  'Tes Harian',
  'Asesmen per Materi',
  'Asesmen Diagnostik',
  'Refleksi Pembelajaran',
];

export const DEFAULT_SUMATIF_SUBTYPES = [
  'Sumatif Lingkup Materi',
  'Asesmen Tengah Semester (ATS)',
  'Asesmen Akhir Semester (AAS)',
  'Asesmen Akhir Tahun (AAT)',
  'Ujian Sekolah',
  'Asesmen Remedial',
];
