import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  classes,
  roles,
  schools,
  semesters,
  students,
  subjects,
  teachers,
  users,
} from '../../db/schema.ts';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  getClientIp,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  hashPassword,
  isValidHttpUrl,
  logActivity,
  validateBase64Media,
} from '../security.ts';
import { createExcelBuffer, parseExcelBase64 } from '../excel.ts';

const router = Router();
router.use(requireAuth);

// --- A. SCHOOL PROFILE ---
router.get('/school', async (_req, res) => {
  try {
    const [school] = await db.select().from(schools).limit(1);
    res.json(school || null);
  } catch (err) {
    console.error('Get school error:', err);
    res.status(500).json({ error: 'Gagal memuat data sekolah.' });
  }
});

const schoolUpdateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  npsn: z.string().trim().max(30).optional().default(''),
  address: z.string().trim().min(2).max(400),
  village: z.string().trim().max(120).optional().default(''),
  district: z.string().trim().max(120).optional().default(''),
  regency: z.string().trim().max(120).optional().default(''),
  province: z.string().trim().max(120).optional().default(''),
  postalCode: z.string().trim().max(20).optional().default(''),
  phone: z.string().trim().max(50).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  website: z.string().trim().max(200).optional().default(''),
  principalName: z.string().trim().max(150).optional().default(''),
  principalNip: z.string().trim().max(50).optional().default(''),
  educationLevel: z.string().trim().max(30).optional().default('SMP'),
  kopLine1: z.string().trim().max(150).optional().default('PEMERINTAH KABUPATEN SUMEDANG'),
  kopLine2: z.string().trim().max(150).optional().default('DINAS PENDIDIKAN'),
});

router.put('/school', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = schoolUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data sekolah tidak valid.' });
      return;
    }
    if (parsed.data.website && !isValidHttpUrl(parsed.data.website)) {
      res.status(400).json({ error: 'URL website harus diawali http:// atau https://' });
      return;
    }
    const [existing] = await db.select().from(schools).limit(1);
    let updated;
    if (existing) {
      [updated] = await db
        .update(schools)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(schools.id, existing.id))
        .returning();
    } else {
      [updated] = await db.insert(schools).values(parsed.data).returning();
    }

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: 'Memperbarui identitas sekolah',
      module: 'master_data',
      entityType: 'school',
      entityId: updated.id,
      ipAddress: getClientIp(req),
    });

    res.json(updated);
  } catch (err) {
    console.error('Update school error:', err);
    res.status(500).json({ error: 'Gagal menyimpan identitas sekolah.' });
  }
});

router.post('/school/logo', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const { dataBase64, mimeType } = req.body as { dataBase64?: string; mimeType?: string };
    if (!dataBase64 || !mimeType) {
      res.status(400).json({ error: 'Data gambar logo dan tipe MIME wajib diisi.' });
      return;
    }
    const validated = validateBase64Media(dataBase64, mimeType, 'image', 2 * 1024 * 1024);
    const [existing] = await db.select().from(schools).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Data sekolah tidak ditemukan.' });
      return;
    }
    const [updated] = await db
      .update(schools)
      .set({
        logoData: `data:${validated.normalizedMime};base64,${validated.cleanBase64}`,
        logoMime: validated.normalizedMime,
        updatedAt: new Date(),
      })
      .where(eq(schools.id, existing.id))
      .returning();

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: 'Mengunggah logo sekolah',
      module: 'master_data',
      entityType: 'school',
      entityId: updated.id,
      ipAddress: getClientIp(req),
    });

    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: (err as Error).message || 'Gagal mengunggah logo.' });
  }
});

router.delete('/school/logo', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const [existing] = await db.select().from(schools).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Data sekolah tidak ditemukan.' });
      return;
    }
    const [updated] = await db
      .update(schools)
      .set({ logoData: null, logoMime: null, updatedAt: new Date() })
      .where(eq(schools.id, existing.id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('Delete logo error:', err);
    res.status(500).json({ error: 'Gagal menghapus logo.' });
  }
});

// --- B. ACADEMIC YEARS & SEMESTERS ---
router.get('/academic-years', async (_req, res) => {
  try {
    const years = await db.select().from(academicYears).orderBy(desc(academicYears.id));
    const sems = await db.select().from(semesters).orderBy(asc(semesters.id));
    const result = years.map((y) => ({
      ...y,
      semesters: sems.filter((s) => s.academicYearId === y.id),
    }));
    res.json(result);
  } catch (err) {
    console.error('List academic years error:', err);
    res.status(500).json({ error: 'Gagal memuat tahun pelajaran.' });
  }
});

const yearSchema = z.object({
  name: z.string().trim().min(4, 'Nama tahun pelajaran wajib diisi (mis. 2026/2027)').max(40),
  startDate: z.string().trim().max(30).optional().default(''),
  endDate: z.string().trim().max(30).optional().default(''),
  isActive: z.boolean().optional().default(false),
  activeSemester: z.enum(['Ganjil', 'Genap']).optional().default('Ganjil'),
});

router.post('/academic-years', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = yearSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      if (parsed.data.isActive) {
        await tx.update(academicYears).set({ isActive: false });
        await tx.update(semesters).set({ isActive: false });
      }
      const [year] = await tx
        .insert(academicYears)
        .values({
          name: parsed.data.name,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          isActive: parsed.data.isActive,
        })
        .returning();

      const insertedSems = await tx
        .insert(semesters)
        .values([
          {
            academicYearId: year.id,
            name: 'Ganjil',
            isActive: parsed.data.isActive && parsed.data.activeSemester === 'Ganjil',
          },
          {
            academicYearId: year.id,
            name: 'Genap',
            isActive: parsed.data.isActive && parsed.data.activeSemester === 'Genap',
          },
        ])
        .returning();

      return { ...year, semesters: insertedSems };
    });

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menambahkan tahun pelajaran ${created.name}`,
      module: 'master_data',
      entityType: 'academic_year',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Tahun pelajaran tersebut sudah ada.' });
      return;
    }
    res.status(500).json({ error: 'Gagal menambahkan tahun pelajaran.' });
  }
});

router.put('/academic-years/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ error: 'ID tidak valid.' });
      return;
    }
    const parsed = yearSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      if (parsed.data.isActive) {
        await tx.update(academicYears).set({ isActive: false });
      }
      const [row] = await tx
        .update(academicYears)
        .set({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.startDate !== undefined ? { startDate: parsed.data.startDate } : {}),
          ...(parsed.data.endDate !== undefined ? { endDate: parsed.data.endDate } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        })
        .where(eq(academicYears.id, id))
        .returning();
      return row;
    });

    if (!updated) {
      res.status(404).json({ error: 'Tahun pelajaran tidak ditemukan.' });
      return;
    }
    res.json(updated);
  } catch (err) {
    console.error('Update academic year error:', err);
    res.status(500).json({ error: 'Gagal memperbarui tahun pelajaran.' });
  }
});

router.post('/semesters/:id/activate', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const semId = Number(req.params.id);
    const [sem] = await db.select().from(semesters).where(eq(semesters.id, semId)).limit(1);
    if (!sem) {
      res.status(404).json({ error: 'Semester tidak ditemukan.' });
      return;
    }
    await db.transaction(async (tx) => {
      await tx.update(semesters).set({ isActive: false });
      await tx.update(academicYears).set({ isActive: false });
      await tx.update(semesters).set({ isActive: true }).where(eq(semesters.id, semId));
      await tx
        .update(academicYears)
        .set({ isActive: true })
        .where(eq(academicYears.id, sem.academicYearId));
    });
    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Mengaktifkan semester ${sem.name}`,
      module: 'master_data',
      entityType: 'semester',
      entityId: semId,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Activate semester error:', err);
    res.status(500).json({ error: 'Gagal mengaktifkan semester.' });
  }
});

router.delete('/academic-years/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(academicYears).where(eq(academicYears.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete year error:', err);
    res.status(500).json({ error: 'Gagal menghapus tahun pelajaran.' });
  }
});

// --- C. CLASSES (ROMBONGAN BELAJAR) ---
router.get('/classes', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: classes.id,
        academicYearId: classes.academicYearId,
        academicYearName: academicYears.name,
        name: classes.name,
        gradeLevel: classes.gradeLevel,
        homeroomTeacherName: classes.homeroomTeacherName,
        capacity: classes.capacity,
        isActive: classes.isActive,
        createdAt: classes.createdAt,
      })
      .from(classes)
      .leftJoin(academicYears, eq(classes.academicYearId, academicYears.id))
      .orderBy(asc(classes.gradeLevel), asc(classes.name));

    const counts = await db
      .select({
        classId: students.classId,
        total: sql<number>`count(*)::int`,
      })
      .from(students)
      .groupBy(students.classId);

    const countMap = new Map<number | null, number>();
    for (const c of counts) countMap.set(c.classId, c.total);

    res.json(
      rows.map((r) => ({
        ...r,
        studentCount: countMap.get(r.id) || 0,
      }))
    );
  } catch (err) {
    console.error('List classes error:', err);
    res.status(500).json({ error: 'Gagal memuat rombongan belajar.' });
  }
});

const classSchema = z.object({
  name: z.string().trim().min(1, 'Nama kelas wajib diisi').max(50),
  gradeLevel: z.enum(['VII', 'VIII', 'IX']),
  academicYearId: z.number().int().nullable().optional(),
  homeroomTeacherName: z.string().trim().max(150).optional().default(''),
  capacity: z.number().int().min(1).max(200).optional().default(32),
  isActive: z.boolean().optional().default(true),
});

router.post('/classes', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = classSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data kelas tidak valid.' });
      return;
    }
    const [created] = await db.insert(classes).values(parsed.data).returning();
    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menambahkan rombel ${created.name}`,
      module: 'master_data',
      entityType: 'class',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('Create class error:', err);
    res.status(500).json({ error: 'Gagal menambahkan rombongan belajar.' });
  }
});

router.put('/classes/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = classSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data kelas tidak valid.' });
      return;
    }
    const [updated] = await db
      .update(classes)
      .set(parsed.data)
      .where(eq(classes.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }
    res.json(updated);
  } catch (err) {
    console.error('Update class error:', err);
    res.status(500).json({ error: 'Gagal memperbarui kelas.' });
  }
});

router.delete('/classes/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(classes).where(eq(classes.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete class error:', err);
    res.status(500).json({ error: 'Gagal menghapus kelas.' });
  }
});

// --- D. SUBJECTS (MATA PELAJARAN) ---
router.get('/subjects', async (_req, res) => {
  try {
    const rows = await db.select().from(subjects).orderBy(asc(subjects.name));
    res.json(rows);
  } catch (err) {
    console.error('List subjects error:', err);
    res.status(500).json({ error: 'Gagal memuat mata pelajaran.' });
  }
});

const subjectSchema = z.object({
  code: z.string().trim().min(1, 'Kode mapel wajib diisi').max(24),
  name: z.string().trim().min(2, 'Nama mapel wajib diisi').max(120),
  gradeLevels: z.array(z.enum(['VII', 'VIII', 'IX'])).min(1).default(['VII', 'VIII', 'IX']),
  kkm: z.number().min(0).max(100).optional().default(75),
  description: z.string().trim().max(400).optional().default(''),
  isActive: z.boolean().optional().default(true),
});

router.post('/subjects', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = subjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data mapel tidak valid.' });
      return;
    }
    const [created] = await db
      .insert(subjects)
      .values({ ...parsed.data, code: parsed.data.code.toUpperCase() })
      .returning();
    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menambahkan mata pelajaran ${created.name}`,
      module: 'master_data',
      entityType: 'subject',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });
    res.status(201).json(created);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Kode mata pelajaran sudah digunakan.' });
      return;
    }
    res.status(500).json({ error: 'Gagal menambahkan mata pelajaran.' });
  }
});

router.put('/subjects/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = subjectSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data mapel tidak valid.' });
      return;
    }
    const payload = {
      ...parsed.data,
      ...(parsed.data.code ? { code: parsed.data.code.toUpperCase() } : {}),
    };
    const [updated] = await db
      .update(subjects)
      .set(payload)
      .where(eq(subjects.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
      return;
    }
    res.json(updated);
  } catch (err) {
    console.error('Update subject error:', err);
    res.status(500).json({ error: 'Gagal memperbarui mata pelajaran.' });
  }
});

router.delete('/subjects/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(subjects).where(eq(subjects.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete subject error:', err);
    res.status(500).json({ error: 'Gagal menghapus mata pelajaran.' });
  }
});

// --- E. TEACHERS (DATA GURU) ---
router.get('/teachers', requireRole('super_admin', 'wakasek', 'guru'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: teachers.id,
        userId: teachers.userId,
        nip: teachers.nip,
        fullName: teachers.fullName,
        gender: teachers.gender,
        phone: teachers.phone,
        subjectIds: teachers.subjectIds,
        status: teachers.status,
        username: users.username,
        email: users.email,
        isActive: users.isActive,
        canUseSharedBank: users.canUseSharedBank,
        roleCode: roles.code,
        createdAt: teachers.createdAt,
      })
      .from(teachers)
      .innerJoin(users, eq(teachers.userId, users.id))
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(asc(teachers.fullName));

    const allSubjects = await db.select().from(subjects);
    const subjMap = new Map(allSubjects.map((s) => [s.id, s.name]));

    res.json(
      rows.map((r) => ({
        ...r,
        subjectNames: (r.subjectIds || []).map((id) => subjMap.get(id)).filter(Boolean),
      }))
    );
  } catch (err) {
    console.error('List teachers error:', err);
    res.status(500).json({ error: 'Gagal memuat data guru.' });
  }
});

const teacherCreateSchema = z.object({
  nip: z.string().trim().max(40).optional().default(''),
  fullName: z.string().trim().min(2, 'Nama guru wajib diisi').max(150),
  gender: z.enum(['L', 'P']).optional().default('L'),
  phone: z.string().trim().max(40).optional().default(''),
  username: z.string().trim().min(3, 'Username minimal 3 karakter').max(60),
  email: z.string().trim().email().optional().or(z.literal('')),
  password: z.string().min(6, 'Password minimal 6 karakter').max(200),
  subjectIds: z.array(z.number().int()).optional().default([]),
  roleCode: z.enum(['guru', 'wakasek']).optional().default('guru'),
  isActive: z.boolean().optional().default(true),
  canUseSharedBank: z.boolean().optional().default(true),
});

router.post('/teachers', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = teacherCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data guru tidak valid.' });
      return;
    }

    const [roleRow] = await db
      .select()
      .from(roles)
      .where(eq(roles.code, parsed.data.roleCode))
      .limit(1);
    if (!roleRow) {
      res.status(500).json({ error: 'Peran guru tidak ditemukan.' });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          roleId: roleRow.id,
          username: parsed.data.username.toLowerCase(),
          email: parsed.data.email ? parsed.data.email.toLowerCase() : null,
          passwordHash,
          fullName: parsed.data.fullName,
          isActive: parsed.data.isActive,
          canUseSharedBank: parsed.data.canUseSharedBank,
        })
        .returning({ id: users.id, username: users.username, email: users.email });

      const [t] = await tx
        .insert(teachers)
        .values({
          userId: u.id,
          nip: parsed.data.nip,
          fullName: parsed.data.fullName,
          gender: parsed.data.gender,
          phone: parsed.data.phone,
          subjectIds: parsed.data.subjectIds,
          status: parsed.data.isActive ? 'aktif' : 'nonaktif',
        })
        .returning();

      return { ...t, username: u.username, email: u.email, isActive: parsed.data.isActive };
    });

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menambahkan data guru ${created.fullName}`,
      module: 'master_data',
      entityType: 'teacher',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email guru sudah terdaftar.' });
      return;
    }
    console.error('Create teacher error:', err);
    res.status(500).json({ error: 'Gagal menambahkan data guru.' });
  }
});

router.put('/teachers/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(teachers).where(eq(teachers.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }

    const updateSchema = teacherCreateSchema.partial().extend({
      password: z.string().min(6).max(200).optional().or(z.literal('')),
    });
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }

    let newRoleId: number | undefined;
    if (parsed.data.roleCode) {
      const [r] = await db
        .select()
        .from(roles)
        .where(eq(roles.code, parsed.data.roleCode))
        .limit(1);
      newRoleId = r?.id;
    }

    const newHash = parsed.data.password ? await hashPassword(parsed.data.password) : undefined;

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          ...(parsed.data.username ? { username: parsed.data.username.toLowerCase() } : {}),
          ...(parsed.data.email !== undefined
            ? { email: parsed.data.email ? parsed.data.email.toLowerCase() : null }
            : {}),
          ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(parsed.data.canUseSharedBank !== undefined
            ? { canUseSharedBank: parsed.data.canUseSharedBank }
            : {}),
          ...(newRoleId ? { roleId: newRoleId } : {}),
          ...(newHash ? { passwordHash: newHash } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.userId));

      await tx
        .update(teachers)
        .set({
          ...(parsed.data.nip !== undefined ? { nip: parsed.data.nip } : {}),
          ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
          ...(parsed.data.gender ? { gender: parsed.data.gender } : {}),
          ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
          ...(parsed.data.subjectIds !== undefined ? { subjectIds: parsed.data.subjectIds } : {}),
          ...(parsed.data.isActive !== undefined
            ? { status: parsed.data.isActive ? 'aktif' : 'nonaktif' }
            : {}),
        })
        .where(eq(teachers.id, id));
    });

    res.json({ ok: true });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email sudah digunakan.' });
      return;
    }
    res.status(500).json({ error: 'Gagal memperbarui data guru.' });
  }
});

router.delete('/teachers/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [t] = await db.select().from(teachers).where(eq(teachers.id, id)).limit(1);
    if (!t) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }
    await db.delete(users).where(eq(users.id, t.userId));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete teacher error:', err);
    res.status(500).json({ error: 'Gagal menghapus data guru.' });
  }
});

// --- F. STUDENTS (DATA PESERTA DIDIK) ---
router.get('/students', requireRole('super_admin', 'wakasek', 'guru'), async (req, res) => {
  try {
    const classIdParam = req.query.classId ? Number(req.query.classId) : null;
    const gradeParam = typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : null;

    const rows = await db
      .select({
        id: students.id,
        userId: students.userId,
        nis: students.nis,
        nisn: students.nisn,
        fullName: students.fullName,
        gender: students.gender,
        classId: students.classId,
        className: classes.name,
        gradeLevel: classes.gradeLevel,
        status: students.status,
        username: users.username,
        email: users.email,
        isActive: users.isActive,
        createdAt: students.createdAt,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .orderBy(asc(classes.gradeLevel), asc(classes.name), asc(students.fullName));

    const filtered = rows.filter((r) => {
      if (classIdParam && !Number.isNaN(classIdParam) && r.classId !== classIdParam) return false;
      if (gradeParam && gradeParam !== 'all' && r.gradeLevel !== gradeParam) return false;
      return true;
    });

    res.json(filtered);
  } catch (err) {
    console.error('List students error:', err);
    res.status(500).json({ error: 'Gagal memuat data peserta didik.' });
  }
});

const studentCreateSchema = z.object({
  nis: z.string().trim().max(40).optional().default(''),
  nisn: z.string().trim().max(40).optional().default(''),
  fullName: z.string().trim().min(2, 'Nama peserta didik wajib diisi').max(150),
  gender: z.enum(['L', 'P']).default('L'),
  classId: z.number().int().nullable().optional(),
  username: z.string().trim().min(3, 'Username minimal 3 karakter').max(60),
  email: z.string().trim().email().optional().or(z.literal('')),
  password: z.string().min(4, 'Password minimal 4 karakter').max(200),
  status: z.enum(['aktif', 'nonaktif', 'lulus', 'pindah']).optional().default('aktif'),
  isActive: z.boolean().optional().default(true),
});

router.post('/students', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = studentCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data siswa tidak valid.' });
      return;
    }

    const [roleRow] = await db
      .select()
      .from(roles)
      .where(eq(roles.code, 'peserta_didik'))
      .limit(1);
    if (!roleRow) {
      res.status(500).json({ error: 'Peran peserta_didik tidak ditemukan.' });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          roleId: roleRow.id,
          username: parsed.data.username.toLowerCase(),
          email: parsed.data.email ? parsed.data.email.toLowerCase() : null,
          passwordHash,
          fullName: parsed.data.fullName,
          isActive: parsed.data.isActive,
          canUseSharedBank: false,
        })
        .returning({ id: users.id, username: users.username });

      const [s] = await tx
        .insert(students)
        .values({
          userId: u.id,
          nis: parsed.data.nis,
          nisn: parsed.data.nisn,
          fullName: parsed.data.fullName,
          gender: parsed.data.gender,
          classId: parsed.data.classId ?? null,
          status: parsed.data.status,
        })
        .returning();

      return { ...s, username: u.username, isActive: parsed.data.isActive };
    });

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menambahkan peserta didik ${created.fullName}`,
      module: 'master_data',
      entityType: 'student',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email siswa sudah terdaftar.' });
      return;
    }
    res.status(500).json({ error: 'Gagal menambahkan peserta didik.' });
  }
});

router.put('/students/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(students).where(eq(students.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Peserta didik tidak ditemukan.' });
      return;
    }

    const updateSchema = studentCreateSchema.partial().extend({
      password: z.string().min(4).max(200).optional().or(z.literal('')),
    });
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }

    const newHash = parsed.data.password ? await hashPassword(parsed.data.password) : undefined;

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          ...(parsed.data.username ? { username: parsed.data.username.toLowerCase() } : {}),
          ...(parsed.data.email !== undefined
            ? { email: parsed.data.email ? parsed.data.email.toLowerCase() : null }
            : {}),
          ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(newHash ? { passwordHash: newHash } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.userId));

      await tx
        .update(students)
        .set({
          ...(parsed.data.nis !== undefined ? { nis: parsed.data.nis } : {}),
          ...(parsed.data.nisn !== undefined ? { nisn: parsed.data.nisn } : {}),
          ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
          ...(parsed.data.gender ? { gender: parsed.data.gender } : {}),
          ...(parsed.data.classId !== undefined ? { classId: parsed.data.classId } : {}),
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
        })
        .where(eq(students.id, id));
    });

    res.json({ ok: true });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email sudah digunakan.' });
      return;
    }
    res.status(500).json({ error: 'Gagal memperbarui peserta didik.' });
  }
});

router.delete('/students/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [s] = await db.select().from(students).where(eq(students.id, id)).limit(1);
    if (!s) {
      res.status(404).json({ error: 'Peserta didik tidak ditemukan.' });
      return;
    }
    await db.delete(users).where(eq(users.id, s.userId));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete student error:', err);
    res.status(500).json({ error: 'Gagal menghapus peserta didik.' });
  }
});

router.post('/students/bulk-delete', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const ids = z.array(z.number().int()).min(1).parse(req.body.ids);
    const rows = await db
      .select({ userId: students.userId })
      .from(students)
      .where(inArray(students.id, ids));
    if (rows.length > 0) {
      await db
        .delete(users)
        .where(inArray(users.id, rows.map((r) => r.userId)));
    }
    res.json({ deleted: rows.length });
  } catch (err) {
    console.error('Bulk delete students error:', err);
    res.status(400).json({ error: 'Gagal menghapus peserta didik terpilih.' });
  }
});

// --- G. USERS & ROLES ACCOUNT MANAGEMENT ---
router.get('/roles', requireRole('super_admin'), async (_req, res) => {
  const rows = await db.select().from(roles).orderBy(asc(roles.id));
  res.json(rows);
});

router.get('/users', requireRole('super_admin'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        username: users.username,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        canUseSharedBank: users.canUseSharedBank,
        extraPermissions: users.extraPermissions,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        roleId: roles.id,
        roleCode: roles.code,
        roleName: roles.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(asc(roles.id), asc(users.fullName));
    res.json(rows);
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar akun pengguna.' });
  }
});

const userCreateSchema = z.object({
  username: z.string().trim().min(3).max(60),
  email: z.string().trim().email().optional().or(z.literal('')),
  password: z.string().min(6).max(200).optional().or(z.literal('')),
  fullName: z.string().trim().min(2).max(150),
  roleCode: z.enum(['super_admin', 'wakasek', 'guru', 'peserta_didik']),
  isActive: z.boolean().optional().default(true),
  canUseSharedBank: z.boolean().optional().default(true),
  extraPermissions: z.array(z.string()).optional().default([]),
});

router.post('/users', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const parsed = userCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data akun tidak valid.' });
      return;
    }
    if (!parsed.data.password && !parsed.data.email) {
      res.status(400).json({ error: 'Isi password atau email Google agar akun dapat digunakan login.' });
      return;
    }
    const [roleRow] = await db
      .select()
      .from(roles)
      .where(eq(roles.code, parsed.data.roleCode))
      .limit(1);
    if (!roleRow) {
      res.status(400).json({ error: 'Peran tidak ditemukan.' });
      return;
    }
    const passwordHash = parsed.data.password ? await hashPassword(parsed.data.password) : null;
    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          roleId: roleRow.id,
          username: parsed.data.username.toLowerCase(),
          email: parsed.data.email ? parsed.data.email.toLowerCase() : null,
          passwordHash,
          fullName: parsed.data.fullName,
          isActive: parsed.data.isActive,
          canUseSharedBank: parsed.data.canUseSharedBank,
          extraPermissions: parsed.data.extraPermissions,
        })
        .returning({
          id: users.id,
          username: users.username,
          email: users.email,
          fullName: users.fullName,
          isActive: users.isActive,
        });

      if (parsed.data.roleCode === 'guru' || parsed.data.roleCode === 'wakasek') {
        await tx
          .insert(teachers)
          .values({
            userId: u.id,
            fullName: parsed.data.fullName,
            status: parsed.data.isActive ? 'aktif' : 'nonaktif',
          })
          .onConflictDoNothing();
      } else if (parsed.data.roleCode === 'peserta_didik') {
        await tx
          .insert(students)
          .values({
            userId: u.id,
            fullName: parsed.data.fullName,
            gender: 'L',
            status: parsed.data.isActive ? 'aktif' : 'nonaktif',
          })
          .onConflictDoNothing();
      }
      return u;
    });

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Membuat akun pengguna ${created.username} (${parsed.data.roleCode})`,
      module: 'users',
      entityType: 'user',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email sudah terdaftar.' });
      return;
    }
    res.status(500).json({ error: 'Gagal membuat akun pengguna.' });
  }
});

router.put('/users/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const parsed = userCreateSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data akun tidak valid.' });
      return;
    }
    if (id === req.authUser!.id && parsed.data.isActive === false) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun sendiri.' });
      return;
    }
    let roleId: number | undefined;
    if (parsed.data.roleCode) {
      const [r] = await db
        .select()
        .from(roles)
        .where(eq(roles.code, parsed.data.roleCode))
        .limit(1);
      roleId = r?.id;
    }
    const newHash = parsed.data.password ? await hashPassword(parsed.data.password) : undefined;
    await db
      .update(users)
      .set({
        ...(parsed.data.username ? { username: parsed.data.username.toLowerCase() } : {}),
        ...(parsed.data.email !== undefined
          ? { email: parsed.data.email ? parsed.data.email.toLowerCase() : null }
          : {}),
        ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        ...(parsed.data.canUseSharedBank !== undefined
          ? { canUseSharedBank: parsed.data.canUseSharedBank }
          : {}),
        ...(parsed.data.extraPermissions !== undefined
          ? { extraPermissions: parsed.data.extraPermissions }
          : {}),
        ...(roleId ? { roleId } : {}),
        ...(newHash ? { passwordHash: newHash } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));
    res.json({ ok: true });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Username atau email sudah digunakan.' });
      return;
    }
    res.status(500).json({ error: 'Gagal memperbarui akun.' });
  }
});

router.delete('/users/:id', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (id === req.authUser!.id) {
      res.status(400).json({ error: 'Anda tidak dapat menghapus akun sendiri.' });
      return;
    }
    await db.delete(users).where(eq(users.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Gagal menghapus akun.' });
  }
});

// --- H. EXCEL TEMPLATES, EXPORT & IMPORT FOR ALL MASTER DATA ---
router.get('/excel/:entity/template', requireRole('super_admin'), async (req, res) => {
  try {
    const entity = String(req.params.entity);
    let buf: Buffer;
    if (entity === 'teachers') {
      buf = await createExcelBuffer({
        sheetName: 'Template Guru',
        headers: ['nip', 'nama_guru', 'jenis_kelamin', 'username', 'email', 'password', 'kode_mapel', 'peran', 'status'],
        rows: [],
        notes: [
          'Petunjuk: Isi data mulai baris ke-2. jenis_kelamin: L atau P. kode_mapel: pisahkan dengan koma bila lebih dari satu (sesuai kode pada Master Mata Pelajaran). peran: guru atau wakasek. status: aktif atau nonaktif.',
        ],
      });
    } else if (entity === 'students') {
      buf = await createExcelBuffer({
        sheetName: 'Template Siswa',
        headers: ['nis', 'nisn', 'nama_lengkap', 'jenis_kelamin', 'nama_kelas', 'username', 'password', 'status'],
        rows: [],
        notes: [
          'Petunjuk: Isi data mulai baris ke-2. jenis_kelamin: L atau P. nama_kelas: harus sesuai nama pada Master Rombongan Belajar (mis. VII A). status: aktif/nonaktif/lulus/pindah.',
        ],
      });
    } else if (entity === 'classes') {
      buf = await createExcelBuffer({
        sheetName: 'Template Rombel',
        headers: ['nama_kelas', 'tingkat', 'wali_kelas', 'kapasitas', 'tahun_pelajaran'],
        rows: [],
        notes: ['Petunjuk: tingkat diisi VII, VIII, atau IX. kapasitas berupa angka (default 32).'],
      });
    } else if (entity === 'subjects') {
      buf = await createExcelBuffer({
        sheetName: 'Template Mapel',
        headers: ['kode', 'nama_mapel', 'tingkat', 'kkm', 'deskripsi'],
        rows: [],
        notes: ['Petunjuk: tingkat pisahkan dengan koma (mis. VII,VIII,IX). kkm berupa angka 0-100.'],
      });
    } else if (entity === 'academic_years') {
      buf = await createExcelBuffer({
        sheetName: 'Template Tahun Pelajaran',
        headers: ['nama', 'tanggal_mulai', 'tanggal_selesai', 'aktif'],
        rows: [],
        notes: ['Petunjuk: Format tanggal YYYY-MM-DD. aktif: ya atau tidak.'],
      });
    } else {
      res.status(404).json({ error: 'Template tidak tersedia.' });
      return;
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="template_${entity}_sipena.xlsx"`
    );
    res.send(buf);
  } catch (err) {
    console.error('Excel template error:', err);
    res.status(500).json({ error: 'Gagal membuat template Excel.' });
  }
});

router.get('/excel/:entity/export', requireRole('super_admin', 'wakasek'), async (req, res) => {
  try {
    const entity = String(req.params.entity);
    const [school] = await db.select().from(schools).limit(1);
    const schoolTitle = school?.name || 'SMP NEGERI 2 DARMARAJA';
    let buf: Buffer;

    if (entity === 'teachers') {
      const rows = await db
        .select({
          nip: teachers.nip,
          fullName: teachers.fullName,
          gender: teachers.gender,
          username: users.username,
          email: users.email,
          subjectIds: teachers.subjectIds,
          roleCode: roles.code,
          status: teachers.status,
        })
        .from(teachers)
        .innerJoin(users, eq(teachers.userId, users.id))
        .innerJoin(roles, eq(users.roleId, roles.id))
        .orderBy(asc(teachers.fullName));
      const subjList = await db.select().from(subjects);
      const subjMap = new Map(subjList.map((s) => [s.id, s.code]));
      buf = await createExcelBuffer({
        sheetName: 'Data Guru',
        title: `DATA GURU — ${schoolTitle}`,
        subtitle: school?.address || '',
        headers: ['No', 'NIP', 'Nama Guru', 'L/P', 'Username', 'Email', 'Kode Mapel', 'Peran', 'Status'],
        rows: rows.map((r, i) => [
          i + 1,
          r.nip || '',
          r.fullName,
          r.gender || 'L',
          r.username,
          r.email || '',
          (r.subjectIds || []).map((id) => subjMap.get(id)).filter(Boolean).join(', '),
          r.roleCode,
          r.status,
        ]),
      });
    } else if (entity === 'students') {
      const rows = await db
        .select({
          nis: students.nis,
          nisn: students.nisn,
          fullName: students.fullName,
          gender: students.gender,
          className: classes.name,
          gradeLevel: classes.gradeLevel,
          username: users.username,
          status: students.status,
        })
        .from(students)
        .innerJoin(users, eq(students.userId, users.id))
        .leftJoin(classes, eq(students.classId, classes.id))
        .orderBy(asc(classes.name), asc(students.fullName));
      buf = await createExcelBuffer({
        sheetName: 'Data Peserta Didik',
        title: `DATA PESERTA DIDIK — ${schoolTitle}`,
        subtitle: school?.address || '',
        headers: ['No', 'NIS', 'NISN', 'Nama Lengkap', 'L/P', 'Kelas', 'Tingkat', 'Username', 'Status'],
        rows: rows.map((r, i) => [
          i + 1,
          r.nis || '',
          r.nisn || '',
          r.fullName,
          r.gender,
          r.className || '',
          r.gradeLevel || '',
          r.username,
          r.status,
        ]),
      });
    } else if (entity === 'classes') {
      const rows = await db
        .select({
          name: classes.name,
          gradeLevel: classes.gradeLevel,
          homeroom: classes.homeroomTeacherName,
          capacity: classes.capacity,
          yearName: academicYears.name,
        })
        .from(classes)
        .leftJoin(academicYears, eq(classes.academicYearId, academicYears.id))
        .orderBy(asc(classes.gradeLevel), asc(classes.name));
      buf = await createExcelBuffer({
        sheetName: 'Rombongan Belajar',
        title: `DATA ROMBONGAN BELAJAR — ${schoolTitle}`,
        subtitle: school?.address || '',
        headers: ['No', 'Nama Kelas', 'Tingkat', 'Wali Kelas', 'Kapasitas', 'Tahun Pelajaran'],
        rows: rows.map((r, i) => [i + 1, r.name, r.gradeLevel, r.homeroom || '', r.capacity || 32, r.yearName || '']),
      });
    } else if (entity === 'subjects') {
      const rows = await db.select().from(subjects).orderBy(asc(subjects.name));
      buf = await createExcelBuffer({
        sheetName: 'Mata Pelajaran',
        title: `DATA MATA PELAJARAN — ${schoolTitle}`,
        subtitle: school?.address || '',
        headers: ['No', 'Kode', 'Nama Mata Pelajaran', 'Tingkat', 'KKM/KKTP', 'Deskripsi'],
        rows: rows.map((r, i) => [
          i + 1,
          r.code,
          r.name,
          (r.gradeLevels || []).join(', '),
          r.kkm,
          r.description || '',
        ]),
      });
    } else if (entity === 'academic_years') {
      const rows = await db.select().from(academicYears).orderBy(desc(academicYears.id));
      buf = await createExcelBuffer({
        sheetName: 'Tahun Pelajaran',
        title: `DATA TAHUN PELAJARAN — ${schoolTitle}`,
        subtitle: school?.address || '',
        headers: ['No', 'Tahun Pelajaran', 'Tanggal Mulai', 'Tanggal Selesai', 'Status'],
        rows: rows.map((r, i) => [
          i + 1,
          r.name,
          r.startDate || '',
          r.endDate || '',
          r.isActive ? 'Aktif' : 'Nonaktif',
        ]),
      });
    } else {
      res.status(404).json({ error: 'Jenis ekspor tidak dikenal.' });
      return;
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="ekspor_${entity}_sipena.xlsx"`
    );
    res.send(buf);
  } catch (err) {
    console.error('Excel export error:', err);
    res.status(500).json({ error: 'Gagal mengekspor data Excel.' });
  }
});

router.post('/excel/:entity/import', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const entity = String(req.params.entity);
    const { fileBase64 } = req.body as { fileBase64?: string };
    if (!fileBase64) {
      res.status(400).json({ error: 'Berkas Excel wajib diunggah.' });
      return;
    }

    const { rows } = await parseExcelBase64(fileBase64);
    if (rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada baris data yang ditemukan pada file Excel.' });
      return;
    }

    let imported = 0;
    const errors: string[] = [];

    if (entity === 'subjects') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const code = (r.kode || r.code || '').toUpperCase().trim();
        const name = (r.nama_mapel || r.nama_mata_pelajaran || r.name || '').trim();
        if (!code || !name) {
          errors.push(`Baris ${i + 2}: kode dan nama_mapel wajib diisi.`);
          continue;
        }
        const rawGrades = (r.tingkat || 'VII,VIII,IX')
          .split(/[,;/]/)
          .map((x) => x.trim().toUpperCase())
          .filter((x) => ['VII', 'VIII', 'IX'].includes(x));
        const kkm = Number(r.kkm || r.kkmkktp || 75) || 75;
        await db
          .insert(subjects)
          .values({
            code,
            name,
            gradeLevels: rawGrades.length ? rawGrades : ['VII', 'VIII', 'IX'],
            kkm,
            description: r.deskripsi || '',
          })
          .onConflictDoUpdate({
            target: subjects.code,
            set: { name, gradeLevels: rawGrades.length ? rawGrades : ['VII', 'VIII', 'IX'], kkm },
          });
        imported++;
      }
    } else if (entity === 'academic_years') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = (r.nama || r.tahun_pelajaran || '').trim();
        if (!name) {
          errors.push(`Baris ${i + 2}: nama tahun pelajaran wajib diisi.`);
          continue;
        }
        const isActive = ['ya', 'true', '1', 'aktif'].includes((r.aktif || r.status || '').toLowerCase());
        const [existing] = await db
          .select()
          .from(academicYears)
          .where(eq(academicYears.name, name))
          .limit(1);
        if (!existing) {
          const [yr] = await db
            .insert(academicYears)
            .values({
              name,
              startDate: r.tanggal_mulai || '',
              endDate: r.tanggal_selesai || '',
              isActive,
            })
            .returning();
          await db.insert(semesters).values([
            { academicYearId: yr.id, name: 'Ganjil', isActive },
            { academicYearId: yr.id, name: 'Genap', isActive: false },
          ]);
          imported++;
        }
      }
    } else if (entity === 'classes') {
      const years = await db.select().from(academicYears);
      const yearMap = new Map(years.map((y) => [y.name.toLowerCase(), y.id]));
      const activeYear = years.find((y) => y.isActive);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = (r.nama_kelas || r.name || '').trim();
        const grade = (r.tingkat || '').toUpperCase().trim();
        if (!name || !['VII', 'VIII', 'IX'].includes(grade)) {
          errors.push(`Baris ${i + 2}: nama_kelas dan tingkat (VII/VIII/IX) wajib valid.`);
          continue;
        }
        const yearId = r.tahun_pelajaran
          ? yearMap.get(r.tahun_pelajaran.toLowerCase()) ?? activeYear?.id ?? null
          : activeYear?.id ?? null;
        await db.insert(classes).values({
          name,
          gradeLevel: grade,
          homeroomTeacherName: r.wali_kelas || '',
          capacity: Number(r.kapasitas) || 32,
          academicYearId: yearId,
        });
        imported++;
      }
    } else if (entity === 'teachers') {
      const roleRows = await db.select().from(roles);
      const roleMap = new Map(roleRows.map((x) => [x.code, x.id]));
      const subjRows = await db.select().from(subjects);
      const subjByCode = new Map(subjRows.map((s) => [s.code.toUpperCase(), s.id]));

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const fullName = (r.nama_guru || r.nama_lengkap || '').trim();
        const username = (r.username || r.nip || '').toLowerCase().trim();
        const password = (r.password || '').trim();
        if (!fullName || !username || password.length < 6) {
          errors.push(`Baris ${i + 2}: nama_guru, username, dan password (min 6 karakter) wajib diisi.`);
          continue;
        }
        const roleCode = r.peran?.toLowerCase() === 'wakasek' ? 'wakasek' : 'guru';
        const roleId = roleMap.get(roleCode);
        if (!roleId) continue;

        const subjectIds = (r.kode_mapel || '')
          .split(/[,;/]/)
          .map((c) => subjByCode.get(c.trim().toUpperCase()))
          .filter((x): x is number => Boolean(x));

        const isActive = (r.status || 'aktif').toLowerCase() !== 'nonaktif';
        try {
          const passwordHash = await hashPassword(password);
          await db.transaction(async (tx) => {
            const [u] = await tx
              .insert(users)
              .values({
                roleId,
                username,
                email: r.email ? r.email.toLowerCase().trim() : null,
                passwordHash,
                fullName,
                isActive,
                canUseSharedBank: true,
              })
              .returning({ id: users.id });
            await tx.insert(teachers).values({
              userId: u.id,
              nip: r.nip || '',
              fullName,
              gender: (r.jenis_kelamin || r.lp || 'L').toUpperCase().startsWith('P') ? 'P' : 'L',
              subjectIds,
              status: isActive ? 'aktif' : 'nonaktif',
            });
          });
          imported++;
        } catch {
          errors.push(`Baris ${i + 2}: username/email "${username}" sudah ada atau gagal disimpan.`);
        }
      }
    } else if (entity === 'students') {
      const [studentRole] = await db
        .select()
        .from(roles)
        .where(eq(roles.code, 'peserta_didik'))
        .limit(1);
      if (!studentRole) {
        res.status(500).json({ error: 'Peran peserta_didik tidak ditemukan.' });
        return;
      }
      const allClasses = await db.select().from(classes);
      const classMap = new Map(allClasses.map((c) => [c.name.toLowerCase().trim(), c.id]));

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const fullName = (r.nama_lengkap || r.nama || '').trim();
        const username = (r.username || r.nisn || r.nis || '').toLowerCase().trim();
        const password = (r.password || '').trim();
        if (!fullName || !username || password.length < 4) {
          errors.push(`Baris ${i + 2}: nama_lengkap, username, dan password (min 4 karakter) wajib diisi.`);
          continue;
        }
        const classKey = (r.nama_kelas || r.kelas || '').toLowerCase().trim();
        const classId = classKey ? classMap.get(classKey) ?? null : null;
        const statusRaw = (r.status || 'aktif').toLowerCase();
        const status = ['aktif', 'nonaktif', 'lulus', 'pindah'].includes(statusRaw)
          ? statusRaw
          : 'aktif';
        const isActive = status === 'aktif';

        try {
          const passwordHash = await hashPassword(password);
          await db.transaction(async (tx) => {
            const [u] = await tx
              .insert(users)
              .values({
                roleId: studentRole.id,
                username,
                email: null,
                passwordHash,
                fullName,
                isActive,
                canUseSharedBank: false,
              })
              .returning({ id: users.id });
            await tx.insert(students).values({
              userId: u.id,
              nis: r.nis || '',
              nisn: r.nisn || '',
              fullName,
              gender: (r.jenis_kelamin || r.lp || 'L').toUpperCase().startsWith('P') ? 'P' : 'L',
              classId,
              status,
            });
          });
          imported++;
        } catch {
          errors.push(`Baris ${i + 2}: username "${username}" sudah ada atau gagal disimpan.`);
        }
      }
    } else {
      res.status(404).json({ error: 'Jenis impor tidak dikenal.' });
      return;
    }

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Impor Excel ${entity}: ${imported} berhasil, ${errors.length} dilewati`,
      module: 'master_data',
      ipAddress: getClientIp(req),
    });

    res.json({ imported, totalRows: rows.length, errors: errors.slice(0, 30) });
  } catch (err: unknown) {
    console.error('Excel import error:', err);
    res.status(400).json({ error: (err as Error).message || 'Gagal mengimpor file Excel.' });
  }
});

export default router;
