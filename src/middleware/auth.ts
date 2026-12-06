import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  classes,
  roles,
  students,
  teachers,
  userSessions,
  users,
} from '../db/schema.ts';
import { and, eq, gt } from 'drizzle-orm';
import {
  ensureReferenceData,
  hashToken,
  OWNER_ADMIN_EMAIL,
} from '../server/security.ts';
import type { AuthUser, RoleCode } from '../types/sipena.ts';

export interface AuthRequest extends Request {
  authUser?: AuthUser;
  authMode?: 'firebase' | 'session';
  rawToken?: string;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '';
}

export async function buildAuthUser(userId: number): Promise<AuthUser | null> {
  try {
    const [row] = await db
      .select({
        id: users.id,
        uid: users.uid,
        username: users.username,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        canUseSharedBank: users.canUseSharedBank,
        extraPermissions: users.extraPermissions,
        roleCode: roles.code,
        roleName: roles.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, userId))
      .limit(1);

    if (!row) return null;

    let teacherProfile: AuthUser['teacherProfile'] = null;
    let studentProfile: AuthUser['studentProfile'] = null;

    if (row.roleCode === 'guru' || row.roleCode === 'wakasek') {
      const [t] = await db
        .select()
        .from(teachers)
        .where(eq(teachers.userId, row.id))
        .limit(1);
      if (t) {
        teacherProfile = {
          id: t.id,
          nip: t.nip || '',
          subjectIds: t.subjectIds || [],
        };
      }
    }

    if (row.roleCode === 'peserta_didik') {
      const [s] = await db
        .select({
          id: students.id,
          nis: students.nis,
          nisn: students.nisn,
          gender: students.gender,
          classId: students.classId,
          className: classes.name,
          gradeLevel: classes.gradeLevel,
        })
        .from(students)
        .leftJoin(classes, eq(students.classId, classes.id))
        .where(eq(students.userId, row.id))
        .limit(1);
      if (s) {
        studentProfile = {
          id: s.id,
          nis: s.nis || '',
          nisn: s.nisn || '',
          gender: s.gender,
          classId: s.classId,
          className: s.className || undefined,
          gradeLevel: s.gradeLevel || undefined,
        };
      }
    }

    return {
      id: row.id,
      uid: row.uid,
      username: row.username,
      email: row.email,
      fullName: row.fullName,
      role: row.roleCode as RoleCode,
      roleName: row.roleName,
      isActive: row.isActive,
      canUseSharedBank: row.canUseSharedBank,
      extraPermissions: row.extraPermissions || [],
      teacherProfile,
      studentProfile,
    };
  } catch (err) {
    console.error('Failed to load auth user:', err);
    throw new Error('Gagal memuat profil pengguna.', { cause: err });
  }
}

export async function resolveOrLinkFirebaseUser(decoded: {
  uid: string;
  email?: string;
  name?: string;
}): Promise<{ user: AuthUser | null; reason?: string }> {
  await ensureReferenceData();

  const normalizedEmail = decoded.email?.toLowerCase().trim() || null;

  // 1. Check by Firebase UID first
  const [byUid] = await db
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(eq(users.uid, decoded.uid))
    .limit(1);

  if (byUid) {
    if (!byUid.isActive) {
      return { user: null, reason: 'Akun Anda dinonaktifkan oleh administrator.' };
    }
    const authUser = await buildAuthUser(byUid.id);
    return { user: authUser };
  }

  // 2. Check by matching email (e.g., admin pre-created teacher/wakasek account with email)
  if (normalizedEmail) {
    const [byEmail] = await db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);
    if (byEmail) {
      if (!byEmail.isActive) {
        return { user: null, reason: 'Akun Anda dinonaktifkan oleh administrator.' };
      }
      await db
        .update(users)
        .set({ uid: decoded.uid, lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(users.id, byEmail.id));
      const authUser = await buildAuthUser(byEmail.id);
      return { user: authUser };
    }
  }

  // 3. Auto-provision as Super Admin ONLY if email is the verified school owner email
  // OR if zero super_admin accounts exist yet (first-run bootstrap via Google Sign-In)
  const [superRole] = await db
    .select()
    .from(roles)
    .where(eq(roles.code, 'super_admin'))
    .limit(1);
  if (!superRole) {
    return { user: null, reason: 'Konfigurasi peran sistem tidak ditemukan.' };
  }

  const existingSuperAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.roleId, superRole.id))
    .limit(1);

  const isOwnerEmail =
    normalizedEmail !== null && normalizedEmail === OWNER_ADMIN_EMAIL.toLowerCase();

  if (isOwnerEmail || existingSuperAdmins.length === 0) {
    const baseUsername = (normalizedEmail?.split('@')[0] || 'admin')
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .slice(0, 24) || 'admin';
    const [conflict] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, baseUsername))
      .limit(1);
    const finalUsername = conflict
      ? `${baseUsername}_${decoded.uid.slice(0, 6)}`
      : baseUsername;

    const [inserted] = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        roleId: superRole.id,
        username: finalUsername,
        email: normalizedEmail,
        fullName: decoded.name || 'Super Administrator',
        isActive: true,
        canUseSharedBank: true,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning({ id: users.id });

    const authUser = await buildAuthUser(inserted.id);
    return { user: authUser };
  }

  return {
    user: null,
    reason:
      'Akun Google ini belum terdaftar di SIPENA CBT. Hubungi Super Administrator sekolah untuk mendaftarkan email atau gunakan username & password yang diberikan sekolah.',
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    await ensureReferenceData();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk terlebih dahulu.' });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Token autentikasi kosong.' });
      return;
    }

    req.rawToken = token;

    // Path A: Server-issued opaque session token (username/password login)
    if (token.startsWith('spn_')) {
      const tokenHash = hashToken(token);
      const [session] = await db
        .select({
          userId: userSessions.userId,
          expiresAt: userSessions.expiresAt,
        })
        .from(userSessions)
        .where(
          and(
            eq(userSessions.tokenHash, tokenHash),
            gt(userSessions.expiresAt, new Date())
          )
        )
        .limit(1);

      if (!session) {
        res.status(401).json({ error: 'Sesi login telah berakhir. Silakan masuk kembali.' });
        return;
      }

      const authUser = await buildAuthUser(session.userId);
      if (!authUser || !authUser.isActive) {
        res.status(403).json({ error: 'Akun Anda tidak aktif. Hubungi administrator.' });
        return;
      }

      req.authUser = authUser;
      req.authMode = 'session';
      next();
      return;
    }

    // Path B: Firebase ID token (Google Sign-In)
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const result = await resolveOrLinkFirebaseUser({
        uid: decoded.uid,
        email: decoded.email,
        name: decoded.name,
      });
      if (!result.user) {
        res.status(403).json({ error: result.reason || 'Akses ditolak.' });
        return;
      }
      req.authUser = result.user;
      req.authMode = 'firebase';
      next();
    } catch {
      res.status(401).json({ error: 'Token autentikasi tidak valid atau telah kedaluwarsa.' });
    }
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Terjadi kesalahan verifikasi sesi.' });
  }
};

export function requireRole(...allowedRoles: RoleCode[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'Anda tidak memiliki hak akses untuk fitur atau tindakan ini.',
      });
      return;
    }
    next();
  };
}

export function canAccessAllAssessments(user: AuthUser): boolean {
  return (
    user.role === 'super_admin' ||
    user.role === 'wakasek' ||
    user.extraPermissions.includes('view_all_assessments')
  );
}
