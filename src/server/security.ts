import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { db } from '../db/index.ts';
import {
  activityLogs,
  applicationSettings,
  roles,
  schools,
  users,
} from '../db/schema.ts';
import { eq } from 'drizzle-orm';

const scryptAsync = promisify(crypto.scrypt);

export const OWNER_ADMIN_EMAIL = 'smpnduadarmaraja@gmail.com';

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derivedKey.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash || !password) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derivedKey.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derivedKey, keyBuf);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return `spn_${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateExamToken(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
]);

export function validateBase64Media(
  dataBase64: string,
  mimeType: string,
  kind: 'image' | 'audio',
  maxBytes = 5 * 1024 * 1024
): { cleanBase64: string; normalizedMime: string; size: number } {
  const normalizedMime = mimeType.toLowerCase().trim();
  const allowed = kind === 'image' ? ALLOWED_IMAGE_MIMES : ALLOWED_AUDIO_MIMES;
  if (!allowed.has(normalizedMime)) {
    throw new Error(
      kind === 'image'
        ? 'Format gambar tidak didukung. Gunakan PNG, JPG, atau WEBP.'
        : 'Format audio tidak didukung. Gunakan MP3, WAV, atau OGG.'
    );
  }
  const cleanBase64 = dataBase64.includes(',')
    ? dataBase64.split(',')[1]
    : dataBase64;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
    throw new Error('Data berkas base64 tidak valid.');
  }
  const buf = Buffer.from(cleanBase64, 'base64');
  if (buf.length === 0) {
    throw new Error('Berkas kosong.');
  }
  if (buf.length > maxBytes) {
    throw new Error(
      `Ukuran berkas melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`
    );
  }
  return {
    cleanBase64: buf.toString('base64'),
    normalizedMime: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
    size: buf.length,
  };
}

export async function logActivity(params: {
  userId?: number | null;
  userName?: string;
  userRole?: string;
  action: string;
  module: string;
  entityType?: string;
  entityId?: string | number;
  details?: Record<string, unknown>;
  ipAddress?: string;
}) {
  try {
    await db.insert(activityLogs).values({
      userId: params.userId ?? null,
      userName: params.userName || 'Sistem',
      userRole: params.userRole || 'system',
      action: params.action,
      module: params.module,
      entityType: params.entityType || '',
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      details: params.details || {},
      ipAddress: params.ipAddress || '',
    });
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}

let referenceSeedPromise: Promise<void> | null = null;

/**
 * Lazy, idempotent initialization of strictly required system reference records:
 * - 4 role definitions
 * - Official school record (name & address explicitly provided by user, blank editable fields)
 * - Default application settings
 * NEVER seeds fictitious teachers, students, classes, subjects, questions, or assessments.
 */
export async function ensureReferenceData(): Promise<void> {
  if (referenceSeedPromise) {
    return referenceSeedPromise;
  }
  referenceSeedPromise = (async () => {
    try {
      const roleSeeds = [
        {
          code: 'super_admin',
          name: 'Super Administrator',
          description: 'Akses penuh seluruh sistem, master data, pengguna, pengaturan, dan backup.',
        },
        {
          code: 'wakasek',
          name: 'Administrator Sekolah / Wakasek Kurikulum',
          description: 'Monitoring seluruh asesmen, persetujuan, kalender bersama, dan laporan sekolah.',
        },
        {
          code: 'guru',
          name: 'Guru',
          description: 'Mengelola bank soal, kisi-kisi, asesmen, koreksi uraian, nilai, dan analisis.',
        },
        {
          code: 'peserta_didik',
          name: 'Peserta Didik',
          description: 'Mengikuti asesmen CBT dan melihat hasil yang telah dipublikasikan guru.',
        },
      ];

      for (const r of roleSeeds) {
        await db.insert(roles).values(r).onConflictDoNothing({ target: roles.code });
      }

      const existingSchools = await db.select({ id: schools.id }).from(schools).limit(1);
      if (existingSchools.length === 0) {
        await db.insert(schools).values({
          name: 'SMP NEGERI 2 DARMARAJA',
          npsn: '',
          address:
            'Jalan Pataruman, Desa Neglasari, Kecamatan Darmaraja, Kabupaten Sumedang, Provinsi Jawa Barat',
          village: 'Desa Neglasari',
          district: 'Kecamatan Darmaraja',
          regency: 'Kabupaten Sumedang',
          province: 'Provinsi Jawa Barat',
          postalCode: '',
          phone: '',
          email: '',
          website: '',
          principalName: '',
          principalNip: '',
          educationLevel: 'SMP',
          kopLine1: 'PEMERINTAH KABUPATEN SUMEDANG',
          kopLine2: 'DINAS PENDIDIKAN',
        });
      }

      const settingSeeds = [
        {
          settingKey: 'require_assessment_approval',
          settingValue: false,
          description: 'Wajibkan persetujuan Wakasek Kurikulum sebelum asesmen guru dipublikasikan.',
        },
        {
          settingKey: 'default_kkm',
          settingValue: 75,
          description: 'Kriteria Ketuntasan Minimal (KKTP/KKM) bawaan untuk asesmen baru.',
        },
        {
          settingKey: 'autosave_interval_seconds',
          settingValue: 15,
          description: 'Interval penyimpanan jawaban otomatis peserta didik saat ujian (detik).',
        },
        {
          settingKey: 'allow_shared_question_bank',
          settingValue: true,
          description: 'Izinkan guru menggunakan bank soal bersama sekolah secara bawaan.',
        },
        {
          settingKey: 'custom_assessment_subtypes',
          settingValue: {
            formatif: [
              'Kuis',
              'Latihan',
              'Tes Harian',
              'Asesmen per Materi',
              'Asesmen Diagnostik',
            ],
            sumatif: [
              'Sumatif Lingkup Materi',
              'Asesmen Tengah Semester (ATS)',
              'Asesmen Akhir Semester (AAS)',
              'Asesmen Akhir Tahun (AAT)',
              'Ujian Sekolah',
            ],
          },
          description: 'Daftar jenis asesmen spesifik yang tersedia untuk guru.',
        },
        {
          settingKey: 'warning_time_minutes',
          settingValue: 5,
          description: 'Peringatan sisa waktu pengerjaan CBT kepada peserta (menit).',
        },
        {
          settingKey: 'exam_tab_warning',
          settingValue: true,
          description: 'Catat aktivitas perpindahan tab/jendela saat peserta mengerjakan CBT.',
        },
      ];

      for (const s of settingSeeds) {
        await db
          .insert(applicationSettings)
          .values(s)
          .onConflictDoNothing({ target: applicationSettings.settingKey });
      }

      // If ADMIN_INIT_PASSWORD is explicitly configured in server env, ensure 'admin' super_admin uses it
      const envAdminPass = process.env.ADMIN_INIT_PASSWORD?.trim();
      if (envAdminPass && envAdminPass.length >= 6) {
        const [superRole] = await db
          .select()
          .from(roles)
          .where(eq(roles.code, 'super_admin'))
          .limit(1);
        if (superRole) {
          const [existingAdmin] = await db
            .select()
            .from(users)
            .where(eq(users.username, 'admin'))
            .limit(1);
          if (!existingAdmin) {
            const hash = await hashPassword(envAdminPass);
            await db
              .insert(users)
              .values({
                roleId: superRole.id,
                username: 'admin',
                email: null,
                passwordHash: hash,
                fullName: 'Super Administrator',
                isActive: true,
                canUseSharedBank: true,
              })
              .onConflictDoNothing();
          }
        }
      }
    } catch (err) {
      referenceSeedPromise = null;
      console.error('Error initializing reference data:', err);
      throw new Error('Gagal menginisialisasi data referensi sistem.', { cause: err });
    }
  })();

  return referenceSeedPromise;
}

export async function getSettingValue<T>(key: string, fallback: T): Promise<T> {
  try {
    const [row] = await db
      .select()
      .from(applicationSettings)
      .where(eq(applicationSettings.settingKey, key))
      .limit(1);
    return row ? (row.settingValue as T) : fallback;
  } catch {
    return fallback;
  }
}

export function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function isValidHttpUrl(url: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
