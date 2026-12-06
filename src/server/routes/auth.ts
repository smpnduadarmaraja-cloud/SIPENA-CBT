import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { roles, schools, userSessions, users } from '../../db/schema.ts';
import { eq, sql } from 'drizzle-orm';
import {
  ensureReferenceData,
  generateSessionToken,
  hashPassword,
  hashToken,
  logActivity,
  verifyPassword,
} from '../security.ts';
import {
  buildAuthUser,
  getClientIp,
  requireAuth,
  type AuthRequest,
} from '../../middleware/auth.ts';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi').max(100),
  password: z.string().min(1, 'Password wajib diisi').max(200),
});

const bootstrapAdminSchema = z.object({
  fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(120),
  username: z
    .string()
    .trim()
    .min(3, 'Username minimal 3 karakter')
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username hanya boleh huruf, angka, titik, garis bawah, atau strip'),
  email: z.string().trim().email('Format email tidak valid').optional().or(z.literal('')),
  password: z.string().min(8, 'Password minimal 8 karakter').max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(6, 'Password baru minimal 6 karakter').max(200),
});

// Public endpoint: school branding + whether first-run username/password admin setup is available
router.get('/public-info', async (_req, res) => {
  try {
    await ensureReferenceData();
    const [school] = await db.select().from(schools).limit(1);
    const [superRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.code, 'super_admin'))
      .limit(1);

    let hasPasswordAdmin = false;
    let hasAnySuperAdmin = false;
    if (superRole) {
      const admins = await db
        .select({ id: users.id, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.roleId, superRole.id));
      hasAnySuperAdmin = admins.length > 0;
      hasPasswordAdmin = admins.some((a) => Boolean(a.passwordHash));
    }

    const envLocked = Boolean(process.env.ADMIN_INIT_PASSWORD?.trim());

    res.json({
      school: school || null,
      needsFirstRunSetup: !envLocked && !hasAnySuperAdmin,
      canClaimPasswordAdmin: !envLocked && !hasPasswordAdmin && !hasAnySuperAdmin,
    });
  } catch (err) {
    console.error('Public info error:', err);
    res.status(500).json({ error: 'Gagal memuat informasi sekolah.' });
  }
});

// One-time atomic first-run Super Admin claim (locks immediately once claimed or env set)
router.post('/bootstrap-admin', async (req, res) => {
  try {
    await ensureReferenceData();
    if (process.env.ADMIN_INIT_PASSWORD?.trim()) {
      res.status(403).json({
        error: 'Aktivasi awal dinonaktifkan karena password admin telah dikonfigurasi di server.',
      });
      return;
    }

    const parsed = bootstrapAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }

    const [superRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.code, 'super_admin'))
      .limit(1);
    if (!superRole) {
      res.status(500).json({ error: 'Peran super_admin tidak tersedia.' });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const cleanEmail = parsed.data.email ? parsed.data.email.toLowerCase().trim() : null;
    const cleanUsername = parsed.data.username.toLowerCase().trim();

    // Atomic check inside transaction with advisory lock to avoid race conditions
    const createdUser = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(92837461)`);
      const existing = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.roleId, superRole.id))
        .limit(1);
      if (existing.length > 0) {
        return null;
      }

      const [inserted] = await tx
        .insert(users)
        .values({
          roleId: superRole.id,
          username: cleanUsername,
          email: cleanEmail,
          passwordHash,
          fullName: parsed.data.fullName,
          isActive: true,
          canUseSharedBank: true,
          lastLoginAt: new Date(),
        })
        .returning({ id: users.id });
      return inserted;
    });

    if (!createdUser) {
      res.status(409).json({
        error: 'Akun Super Administrator sudah pernah dibuat. Silakan login seperti biasa.',
      });
      return;
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.insert(userSessions).values({
      userId: createdUser.id,
      tokenHash: hashToken(token),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      ipAddress: getClientIp(req),
      expiresAt,
    });

    const authUser = await buildAuthUser(createdUser.id);
    await logActivity({
      userId: createdUser.id,
      userName: parsed.data.fullName,
      userRole: 'super_admin',
      action: 'Aktivasi akun Super Administrator pertama',
      module: 'auth',
      entityType: 'user',
      entityId: createdUser.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ token, user: authUser, expiresAt });
  } catch (err: unknown) {
    console.error('Bootstrap admin error:', err);
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email sudah digunakan.' });
      return;
    }
    res.status(500).json({ error: 'Gagal membuat akun Super Administrator.' });
  }
});

// Username & Password login (for Admin, Wakasek, Guru, Peserta Didik)
router.post('/login', async (req, res) => {
  try {
    await ensureReferenceData();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Input tidak valid.' });
      return;
    }

    const identifier = parsed.data.username.toLowerCase().trim();
    const envAdminPass = process.env.ADMIN_INIT_PASSWORD?.trim();

    const [found] = await db
      .select({
        id: users.id,
        username: users.username,
        passwordHash: users.passwordHash,
        fullName: users.fullName,
        isActive: users.isActive,
        roleCode: roles.code,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(sql`lower(${users.username}) = ${identifier} OR lower(${users.email}) = ${identifier}`)
      .limit(1);

    if (!found) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }

    if (!found.isActive) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan. Hubungi administrator.' });
      return;
    }

    // Env ADMIN_INIT_PASSWORD overrides 'admin' super_admin password if configured
    let isValid = false;
    if (
      found.roleCode === 'super_admin' &&
      found.username === 'admin' &&
      envAdminPass &&
      envAdminPass.length > 0
    ) {
      isValid = parsed.data.password === envAdminPass;
    } else {
      isValid = await verifyPassword(parsed.data.password, found.passwordHash);
    }

    if (!isValid) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000); // 12 hours
    await db.insert(userSessions).values({
      userId: found.id,
      tokenHash: hashToken(token),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      ipAddress: getClientIp(req),
      expiresAt,
    });

    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, found.id));

    const authUser = await buildAuthUser(found.id);
    await logActivity({
      userId: found.id,
      userName: found.fullName,
      userRole: found.roleCode,
      action: 'Login menggunakan username & password',
      module: 'auth',
      ipAddress: getClientIp(req),
    });

    res.json({ token, user: authUser, expiresAt });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Gagal memproses login.' });
  }
});

// Get current authenticated user (works for both Firebase Google token and session token)
router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [school] = await db.select().from(schools).limit(1);
    res.json({
      user: req.authUser,
      authMode: req.authMode,
      school: school || null,
    });
  } catch (err) {
    console.error('Auth me error:', err);
    res.status(500).json({ error: 'Gagal memuat sesi pengguna.' });
  }
});

// Logout current session
router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.authMode === 'session' && req.rawToken) {
      await db
        .delete(userSessions)
        .where(eq(userSessions.tokenHash, hashToken(req.rawToken)));
    }
    await logActivity({
      userId: req.authUser?.id,
      userName: req.authUser?.fullName,
      userRole: req.authUser?.role,
      action: 'Logout dari aplikasi',
      module: 'auth',
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Gagal keluar dari sesi.' });
  }
});

// Self change password
router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Password tidak valid.' });
      return;
    }

    const [u] = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, req.authUser!.id))
      .limit(1);

    if (!u) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    if (u.passwordHash) {
      if (!parsed.data.currentPassword) {
        res.status(400).json({ error: 'Password saat ini wajib diisi.' });
        return;
      }
      const ok = await verifyPassword(parsed.data.currentPassword, u.passwordHash);
      if (!ok) {
        res.status(400).json({ error: 'Password saat ini tidak cocok.' });
        return;
      }
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, u.id));

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: 'Mengubah password akun sendiri',
      module: 'auth',
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, message: 'Password berhasil diperbarui.' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Gagal memperbarui password.' });
  }
});

export default router;
