import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  assessmentBlueprints,
  learningObjectives,
  questionBanks,
  questionMedia,
  questionOptions,
  questions,
  scoringRubrics,
  semesters,
  subjects,
  users,
  type BlueprintRow,
} from '../../db/schema.ts';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  getClientIp,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  getSettingValue,
  logActivity,
  validateBase64Media,
} from '../security.ts';
import { createExcelBuffer, parseExcelBase64 } from '../excel.ts';

const router = Router();
router.use(requireAuth);

// --- LEARNING OBJECTIVES (Tujuan Pembelajaran) ---
router.get('/learning-objectives', requireRole('super_admin', 'wakasek', 'guru'), async (req, res) => {
  try {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const gradeLevel = typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : null;
    const rows = await db
      .select({
        id: learningObjectives.id,
        subjectId: learningObjectives.subjectId,
        subjectName: subjects.name,
        subjectCode: subjects.code,
        gradeLevel: learningObjectives.gradeLevel,
        semesterName: learningObjectives.semesterName,
        code: learningObjectives.code,
        chapter: learningObjectives.chapter,
        description: learningObjectives.description,
        createdBy: learningObjectives.createdBy,
        createdAt: learningObjectives.createdAt,
      })
      .from(learningObjectives)
      .innerJoin(subjects, eq(learningObjectives.subjectId, subjects.id))
      .orderBy(asc(subjects.name), asc(learningObjectives.gradeLevel), asc(learningObjectives.code));

    res.json(
      rows.filter((r) => {
        if (subjectId && r.subjectId !== subjectId) return false;
        if (gradeLevel && gradeLevel !== 'all' && r.gradeLevel !== gradeLevel) return false;
        return true;
      })
    );
  } catch (err) {
    console.error('List LO error:', err);
    res.status(500).json({ error: 'Gagal memuat tujuan pembelajaran.' });
  }
});

const loSchema = z.object({
  subjectId: z.number().int(),
  gradeLevel: z.enum(['VII', 'VIII', 'IX']),
  semesterName: z.enum(['Ganjil', 'Genap']),
  code: z.string().trim().min(1).max(30),
  chapter: z.string().trim().max(150).optional().default(''),
  description: z.string().trim().min(3).max(1000),
});

router.post('/learning-objectives', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const parsed = loSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data TP tidak valid.' });
      return;
    }
    const [created] = await db
      .insert(learningObjectives)
      .values({ ...parsed.data, createdBy: req.authUser!.id })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('Create LO error:', err);
    res.status(500).json({ error: 'Gagal menambahkan tujuan pembelajaran.' });
  }
});

router.put('/learning-objectives/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(learningObjectives).where(eq(learningObjectives.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Tujuan pembelajaran tidak ditemukan.' });
      return;
    }
    if (req.authUser!.role === 'guru' && existing.createdBy !== req.authUser!.id) {
      res.status(403).json({ error: 'Anda hanya dapat mengubah tujuan pembelajaran yang Anda buat.' });
      return;
    }
    const parsed = loSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }
    const [updated] = await db
      .update(learningObjectives)
      .set(parsed.data)
      .where(eq(learningObjectives.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('Update LO error:', err);
    res.status(500).json({ error: 'Gagal memperbarui tujuan pembelajaran.' });
  }
});

router.delete('/learning-objectives/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(learningObjectives).where(eq(learningObjectives.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Tidak ditemukan.' });
      return;
    }
    if (req.authUser!.role === 'guru' && existing.createdBy !== req.authUser!.id) {
      res.status(403).json({ error: 'Anda hanya dapat menghapus TP yang Anda buat.' });
      return;
    }
    await db.delete(learningObjectives).where(eq(learningObjectives.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete LO error:', err);
    res.status(500).json({ error: 'Gagal menghapus tujuan pembelajaran.' });
  }
});

// --- QUESTION BANKS (Bank Soal Pribadi & Bersama) ---
async function canReadBank(user: AuthRequest['authUser'], bank: typeof questionBanks.$inferSelect): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'super_admin' || user.role === 'wakasek') return true;
  if (bank.ownerId === user.id) return true;
  if (bank.visibility === 'shared') {
    const globalAllow = await getSettingValue<boolean>('allow_shared_question_bank', true);
    return globalAllow && user.canUseSharedBank;
  }
  return false;
}

function canEditBank(user: AuthRequest['authUser'], bank: typeof questionBanks.$inferSelect): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  return bank.ownerId === user.id;
}

router.get('/banks', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const globalAllowShared = await getSettingValue<boolean>('allow_shared_question_bank', true);
    const allowShared = globalAllowShared && user.canUseSharedBank;

    const allBanks = await db
      .select({
        id: questionBanks.id,
        name: questionBanks.name,
        subjectId: questionBanks.subjectId,
        subjectName: subjects.name,
        subjectCode: subjects.code,
        gradeLevel: questionBanks.gradeLevel,
        semesterName: questionBanks.semesterName,
        description: questionBanks.description,
        visibility: questionBanks.visibility,
        ownerId: questionBanks.ownerId,
        ownerName: users.fullName,
        createdAt: questionBanks.createdAt,
        updatedAt: questionBanks.updatedAt,
      })
      .from(questionBanks)
      .innerJoin(subjects, eq(questionBanks.subjectId, subjects.id))
      .innerJoin(users, eq(questionBanks.ownerId, users.id))
      .where(
        user.role === 'super_admin' || user.role === 'wakasek'
          ? undefined
          : allowShared
            ? or(eq(questionBanks.ownerId, user.id), eq(questionBanks.visibility, 'shared'))
            : eq(questionBanks.ownerId, user.id)
      )
      .orderBy(desc(questionBanks.updatedAt));

    const qCounts = await db
      .select({
        bankId: questions.bankId,
        total: sql<number>`count(*)::int`,
      })
      .from(questions)
      .groupBy(questions.bankId);

    const countMap = new Map(qCounts.map((c) => [c.bankId, c.total]));

    res.json(
      allBanks.map((b) => ({
        ...b,
        questionCount: countMap.get(b.id) || 0,
        canEdit: user.role === 'super_admin' || b.ownerId === user.id,
      }))
    );
  } catch (err) {
    console.error('List banks error:', err);
    res.status(500).json({ error: 'Gagal memuat bank soal.' });
  }
});

const bankSchema = z.object({
  name: z.string().trim().min(2, 'Nama bank soal wajib diisi').max(150),
  subjectId: z.number().int(),
  gradeLevel: z.enum(['VII', 'VIII', 'IX']),
  semesterName: z.enum(['Ganjil', 'Genap']),
  description: z.string().trim().max(500).optional().default(''),
  visibility: z.enum(['private', 'shared']).default('private'),
});

router.post('/banks', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const parsed = bankSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data bank soal tidak valid.' });
      return;
    }
    const [created] = await db
      .insert(questionBanks)
      .values({ ...parsed.data, ownerId: req.authUser!.id })
      .returning();

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Membuat bank soal "${created.name}" (${created.visibility})`,
      module: 'question_bank',
      entityType: 'question_bank',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('Create bank error:', err);
    res.status(500).json({ error: 'Gagal membuat bank soal.' });
  }
});

router.put('/banks/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(questionBanks).where(eq(questionBanks.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Bank soal tidak ditemukan.' });
      return;
    }
    if (!canEditBank(req.authUser, existing)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah bank soal milik guru lain.' });
      return;
    }
    const parsed = bankSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }
    const [updated] = await db
      .update(questionBanks)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(questionBanks.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('Update bank error:', err);
    res.status(500).json({ error: 'Gagal memperbarui bank soal.' });
  }
});

router.delete('/banks/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(questionBanks).where(eq(questionBanks.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Bank soal tidak ditemukan.' });
      return;
    }
    if (!canEditBank(req.authUser, existing)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus bank soal ini.' });
      return;
    }
    await db.delete(questionBanks).where(eq(questionBanks.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete bank error:', err);
    res.status(500).json({ error: 'Gagal menghapus bank soal.' });
  }
});

// --- QUESTIONS CRUD ---
router.get('/items', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const bankId = req.query.bankId ? Number(req.query.bankId) : null;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const gradeLevel = typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : null;
    const qType = typeof req.query.questionType === 'string' ? req.query.questionType : null;
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : null;
    const chapter = typeof req.query.chapter === 'string' ? req.query.chapter.toLowerCase().trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.toLowerCase().trim() : '';

    const globalAllowShared = await getSettingValue<boolean>('allow_shared_question_bank', true);
    const allowShared = globalAllowShared && user.canUseSharedBank;

    // Resolve accessible bank IDs
    const accessibleBanks = await db
      .select({ id: questionBanks.id, ownerId: questionBanks.ownerId, name: questionBanks.name, visibility: questionBanks.visibility })
      .from(questionBanks)
      .where(
        user.role === 'super_admin' || user.role === 'wakasek'
          ? undefined
          : allowShared
            ? or(eq(questionBanks.ownerId, user.id), eq(questionBanks.visibility, 'shared'))
            : eq(questionBanks.ownerId, user.id)
      );

    if (accessibleBanks.length === 0) {
      res.json([]);
      return;
    }

    const accessibleIds = accessibleBanks.map((b) => b.id);
    if (bankId && !accessibleIds.includes(bankId)) {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke bank soal tersebut.' });
      return;
    }

    const qRows = await db
      .select({
        id: questions.id,
        bankId: questions.bankId,
        bankName: questionBanks.name,
        bankVisibility: questionBanks.visibility,
        bankOwnerId: questionBanks.ownerId,
        subjectId: questions.subjectId,
        subjectName: subjects.name,
        learningObjectiveId: questions.learningObjectiveId,
        loCode: learningObjectives.code,
        loDescription: learningObjectives.description,
        gradeLevel: questions.gradeLevel,
        semesterName: questions.semesterName,
        chapter: questions.chapter,
        indicator: questions.indicator,
        cognitiveLevel: questions.cognitiveLevel,
        questionType: questions.questionType,
        difficulty: questions.difficulty,
        prompt: questions.prompt,
        tableData: questions.tableData,
        correctAnswer: questions.correctAnswer,
        scoringMethod: questions.scoringMethod,
        explanation: questions.explanation,
        weight: questions.weight,
        caseSensitive: questions.caseSensitive,
        createdBy: questions.createdBy,
        createdAt: questions.createdAt,
        updatedAt: questions.updatedAt,
      })
      .from(questions)
      .innerJoin(questionBanks, eq(questions.bankId, questionBanks.id))
      .innerJoin(subjects, eq(questions.subjectId, subjects.id))
      .leftJoin(learningObjectives, eq(questions.learningObjectiveId, learningObjectives.id))
      .where(
        bankId
          ? eq(questions.bankId, bankId)
          : inArray(questions.bankId, accessibleIds)
      )
      .orderBy(desc(questions.id));

    const filtered = qRows.filter((q) => {
      if (subjectId && q.subjectId !== subjectId) return false;
      if (gradeLevel && gradeLevel !== 'all' && q.gradeLevel !== gradeLevel) return false;
      if (qType && qType !== 'all' && q.questionType !== qType) return false;
      if (difficulty && difficulty !== 'all' && q.difficulty !== difficulty) return false;
      if (chapter && !(q.chapter || '').toLowerCase().includes(chapter)) return false;
      if (
        search &&
        !q.prompt.toLowerCase().includes(search) &&
        !(q.chapter || '').toLowerCase().includes(search) &&
        !(q.indicator || '').toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      res.json([]);
      return;
    }

    const ids = filtered.map((q) => q.id);
    const [opts, media, rubrics] = await Promise.all([
      db
        .select()
        .from(questionOptions)
        .where(inArray(questionOptions.questionId, ids))
        .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id)),
      db
        .select({
          id: questionMedia.id,
          questionId: questionMedia.questionId,
          mediaType: questionMedia.mediaType,
          fileName: questionMedia.fileName,
          mimeType: questionMedia.mimeType,
          fileSize: questionMedia.fileSize,
          caption: questionMedia.caption,
        })
        .from(questionMedia)
        .where(inArray(questionMedia.questionId, ids)),
      db
        .select()
        .from(scoringRubrics)
        .where(inArray(scoringRubrics.questionId, ids))
        .orderBy(asc(scoringRubrics.sortOrder), asc(scoringRubrics.id)),
    ]);

    const optMap = new Map<number, typeof opts>();
    for (const o of opts) {
      const arr = optMap.get(o.questionId) || [];
      arr.push(o);
      optMap.set(o.questionId, arr);
    }

    const mediaMap = new Map<number, typeof media>();
    for (const m of media) {
      const arr = mediaMap.get(m.questionId) || [];
      arr.push(m);
      mediaMap.set(m.questionId, arr);
    }

    const rubricMap = new Map<number, typeof rubrics>();
    for (const r of rubrics) {
      const arr = rubricMap.get(r.questionId) || [];
      arr.push(r);
      rubricMap.set(r.questionId, arr);
    }

    res.json(
      filtered.map((q) => ({
        ...q,
        options: optMap.get(q.id) || [],
        media: mediaMap.get(q.id) || [],
        rubrics: rubricMap.get(q.id) || [],
        canEdit: user.role === 'super_admin' || q.bankOwnerId === user.id,
      }))
    );
  } catch (err) {
    console.error('List questions error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar soal.' });
  }
});

const questionPayloadSchema = z.object({
  bankId: z.number().int(),
  learningObjectiveId: z.number().int().nullable().optional(),
  chapter: z.string().trim().max(200).optional().default(''),
  indicator: z.string().trim().max(500).optional().default(''),
  cognitiveLevel: z.string().trim().max(20).optional().default(''),
  questionType: z.enum([
    'pg',
    'pg_kompleks',
    'benar_salah',
    'menjodohkan',
    'isian_singkat',
    'uraian',
  ]),
  difficulty: z.enum(['mudah', 'sedang', 'sulit']).default('sedang'),
  prompt: z.string().trim().min(1, 'Teks pertanyaan wajib diisi').max(15000),
  tableData: z
    .object({
      headers: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    })
    .nullable()
    .optional(),
  correctAnswer: z.unknown().optional(),
  scoringMethod: z.enum(['exact', 'partial', 'proportional']).default('exact'),
  explanation: z.string().trim().max(10000).optional().default(''),
  weight: z.number().min(0.1).max(1000).default(1),
  caseSensitive: z.boolean().optional().default(false),
  options: z
    .array(
      z.object({
        label: z.string().trim().max(20),
        content: z.string().trim().max(5000),
        matchTarget: z.string().trim().max(5000).optional().default(''),
        isCorrect: z.boolean().default(false),
      })
    )
    .optional()
    .default([]),
  rubrics: z
    .array(
      z.object({
        criteria: z.string().trim().min(1).max(200),
        description: z.string().trim().max(1000).optional().default(''),
        maxScore: z.number().min(0).max(1000).default(1),
      })
    )
    .optional()
    .default([]),
});

router.post('/items', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const parsed = questionPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data soal tidak valid.' });
      return;
    }

    const [bank] = await db
      .select()
      .from(questionBanks)
      .where(eq(questionBanks.id, parsed.data.bankId))
      .limit(1);
    if (!bank) {
      res.status(404).json({ error: 'Bank soal tidak ditemukan.' });
      return;
    }
    if (!canEditBank(req.authUser, bank)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menambah soal ke bank ini.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [q] = await tx
        .insert(questions)
        .values({
          bankId: bank.id,
          subjectId: bank.subjectId,
          learningObjectiveId: parsed.data.learningObjectiveId ?? null,
          gradeLevel: bank.gradeLevel,
          semesterName: bank.semesterName,
          chapter: parsed.data.chapter,
          indicator: parsed.data.indicator,
          cognitiveLevel: parsed.data.cognitiveLevel,
          questionType: parsed.data.questionType,
          difficulty: parsed.data.difficulty,
          prompt: parsed.data.prompt,
          tableData: parsed.data.tableData ?? null,
          correctAnswer: parsed.data.correctAnswer ?? null,
          scoringMethod: parsed.data.scoringMethod,
          explanation: parsed.data.explanation,
          weight: parsed.data.weight,
          caseSensitive: parsed.data.caseSensitive,
          createdBy: req.authUser!.id,
        })
        .returning();

      if (parsed.data.options.length > 0) {
        await tx.insert(questionOptions).values(
          parsed.data.options.map((o, idx) => ({
            questionId: q.id,
            label: o.label || String.fromCharCode(65 + idx),
            content: o.content,
            matchTarget: o.matchTarget || '',
            isCorrect: o.isCorrect,
            sortOrder: idx,
          }))
        );
      }

      if (parsed.data.rubrics.length > 0) {
        await tx.insert(scoringRubrics).values(
          parsed.data.rubrics.map((r, idx) => ({
            questionId: q.id,
            criteria: r.criteria,
            description: r.description || '',
            maxScore: r.maxScore,
            sortOrder: idx,
          }))
        );
      }

      await tx
        .update(questionBanks)
        .set({ updatedAt: new Date() })
        .where(eq(questionBanks.id, bank.id));

      return q;
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('Create question error:', err);
    res.status(500).json({ error: 'Gagal menyimpan soal.' });
  }
});

router.put('/items/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }
    const [bank] = await db
      .select()
      .from(questionBanks)
      .where(eq(questionBanks.id, existing.bankId))
      .limit(1);
    if (!bank || !canEditBank(req.authUser, bank)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah soal ini.' });
      return;
    }

    const parsed = questionPayloadSchema.safeParse({ ...req.body, bankId: existing.bankId });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data soal tidak valid.' });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [q] = await tx
        .update(questions)
        .set({
          learningObjectiveId: parsed.data.learningObjectiveId ?? null,
          chapter: parsed.data.chapter,
          indicator: parsed.data.indicator,
          cognitiveLevel: parsed.data.cognitiveLevel,
          questionType: parsed.data.questionType,
          difficulty: parsed.data.difficulty,
          prompt: parsed.data.prompt,
          tableData: parsed.data.tableData ?? null,
          correctAnswer: parsed.data.correctAnswer ?? null,
          scoringMethod: parsed.data.scoringMethod,
          explanation: parsed.data.explanation,
          weight: parsed.data.weight,
          caseSensitive: parsed.data.caseSensitive,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, id))
        .returning();

      await tx.delete(questionOptions).where(eq(questionOptions.questionId, id));
      if (parsed.data.options.length > 0) {
        await tx.insert(questionOptions).values(
          parsed.data.options.map((o, idx) => ({
            questionId: id,
            label: o.label || String.fromCharCode(65 + idx),
            content: o.content,
            matchTarget: o.matchTarget || '',
            isCorrect: o.isCorrect,
            sortOrder: idx,
          }))
        );
      }

      await tx.delete(scoringRubrics).where(eq(scoringRubrics.questionId, id));
      if (parsed.data.rubrics.length > 0) {
        await tx.insert(scoringRubrics).values(
          parsed.data.rubrics.map((r, idx) => ({
            questionId: id,
            criteria: r.criteria,
            description: r.description || '',
            maxScore: r.maxScore,
            sortOrder: idx,
          }))
        );
      }

      return q;
    });

    res.json(updated);
  } catch (err) {
    console.error('Update question error:', err);
    res.status(500).json({ error: 'Gagal memperbarui soal.' });
  }
});

router.post('/items/:id/duplicate', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const targetBankId = req.body.targetBankId ? Number(req.body.targetBankId) : null;
    const [orig] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
    if (!orig) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }
    const [origBank] = await db.select().from(questionBanks).where(eq(questionBanks.id, orig.bankId)).limit(1);
    if (!origBank || !(await canReadBank(req.authUser, origBank))) {
      res.status(403).json({ error: 'Tidak memiliki akses membaca soal asal.' });
      return;
    }

    const destBankId = targetBankId || orig.bankId;
    const [destBank] = await db.select().from(questionBanks).where(eq(questionBanks.id, destBankId)).limit(1);
    if (!destBank || !canEditBank(req.authUser, destBank)) {
      res.status(403).json({ error: 'Tidak memiliki izin menyalin ke bank tujuan.' });
      return;
    }

    const [opts, rubrics, media] = await Promise.all([
      db.select().from(questionOptions).where(eq(questionOptions.questionId, id)),
      db.select().from(scoringRubrics).where(eq(scoringRubrics.questionId, id)),
      db.select().from(questionMedia).where(eq(questionMedia.questionId, id)),
    ]);

    const cloned = await db.transaction(async (tx) => {
      const [q] = await tx
        .insert(questions)
        .values({
          bankId: destBank.id,
          subjectId: destBank.subjectId,
          learningObjectiveId: orig.learningObjectiveId,
          gradeLevel: destBank.gradeLevel,
          semesterName: destBank.semesterName,
          chapter: orig.chapter,
          indicator: orig.indicator,
          cognitiveLevel: orig.cognitiveLevel,
          questionType: orig.questionType,
          difficulty: orig.difficulty,
          prompt: `${orig.prompt} (Salinan)`,
          tableData: orig.tableData,
          correctAnswer: orig.correctAnswer,
          scoringMethod: orig.scoringMethod,
          explanation: orig.explanation,
          weight: orig.weight,
          caseSensitive: orig.caseSensitive,
          createdBy: req.authUser!.id,
        })
        .returning();

      if (opts.length > 0) {
        await tx.insert(questionOptions).values(
          opts.map((o) => ({
            questionId: q.id,
            label: o.label,
            content: o.content,
            matchTarget: o.matchTarget,
            isCorrect: o.isCorrect,
            sortOrder: o.sortOrder,
          }))
        );
      }
      if (rubrics.length > 0) {
        await tx.insert(scoringRubrics).values(
          rubrics.map((r) => ({
            questionId: q.id,
            criteria: r.criteria,
            description: r.description,
            maxScore: r.maxScore,
            sortOrder: r.sortOrder,
          }))
        );
      }
      if (media.length > 0) {
        await tx.insert(questionMedia).values(
          media.map((m) => ({
            questionId: q.id,
            mediaType: m.mediaType,
            fileName: m.fileName,
            mimeType: m.mimeType,
            fileSize: m.fileSize,
            dataBase64: m.dataBase64,
            caption: m.caption,
            uploadedBy: req.authUser!.id,
          }))
        );
      }
      return q;
    });

    res.status(201).json(cloned);
  } catch (err) {
    console.error('Duplicate question error:', err);
    res.status(500).json({ error: 'Gagal menggandakan soal.' });
  }
});

router.delete('/items/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }
    const [bank] = await db.select().from(questionBanks).where(eq(questionBanks.id, existing.bankId)).limit(1);
    if (!bank || !canEditBank(req.authUser, bank)) {
      res.status(403).json({ error: 'Tidak memiliki izin menghapus soal ini.' });
      return;
    }
    await db.delete(questions).where(eq(questions.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete question error:', err);
    res.status(500).json({ error: 'Gagal menghapus soal.' });
  }
});

// --- QUESTION MEDIA (Image / Audio persisted in PostgreSQL) ---
router.post('/items/:id/media', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const questionId = Number(req.params.id);
    const [q] = await db.select().from(questions).where(eq(questions.id, questionId)).limit(1);
    if (!q) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }
    const [bank] = await db.select().from(questionBanks).where(eq(questionBanks.id, q.bankId)).limit(1);
    if (!bank || !canEditBank(req.authUser, bank)) {
      res.status(403).json({ error: 'Tidak memiliki izin mengunggah media ke soal ini.' });
      return;
    }

    const { mediaType, fileName, mimeType, dataBase64, caption } = req.body as {
      mediaType?: 'image' | 'audio';
      fileName?: string;
      mimeType?: string;
      dataBase64?: string;
      caption?: string;
    };
    if (!mediaType || !['image', 'audio'].includes(mediaType) || !dataBase64 || !mimeType) {
      res.status(400).json({ error: 'Data media tidak lengkap.' });
      return;
    }

    const validated = validateBase64Media(dataBase64, mimeType, mediaType, 5 * 1024 * 1024);
    const safeName = (fileName || 'media').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

    const [saved] = await db
      .insert(questionMedia)
      .values({
        questionId,
        mediaType,
        fileName: safeName,
        mimeType: validated.normalizedMime,
        fileSize: validated.size,
        dataBase64: validated.cleanBase64,
        caption: (caption || '').slice(0, 250),
        uploadedBy: req.authUser!.id,
      })
      .returning({
        id: questionMedia.id,
        questionId: questionMedia.questionId,
        mediaType: questionMedia.mediaType,
        fileName: questionMedia.fileName,
        mimeType: questionMedia.mimeType,
        fileSize: questionMedia.fileSize,
        caption: questionMedia.caption,
      });

    res.status(201).json(saved);
  } catch (err: unknown) {
    res.status(400).json({ error: (err as Error).message || 'Gagal mengunggah media.' });
  }
});

router.get('/media/:mediaId', async (req, res) => {
  try {
    const mediaId = Number(req.params.mediaId);
    const [m] = await db.select().from(questionMedia).where(eq(questionMedia.id, mediaId)).limit(1);
    if (!m) {
      res.status(404).json({ error: 'Media tidak ditemukan.' });
      return;
    }
    const buf = Buffer.from(m.dataBase64, 'base64');
    res.setHeader('Content-Type', m.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buf);
  } catch (err) {
    console.error('Serve media error:', err);
    res.status(500).json({ error: 'Gagal memuat media.' });
  }
});

router.delete('/media/:mediaId', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const mediaId = Number(req.params.mediaId);
    const [m] = await db.select().from(questionMedia).where(eq(questionMedia.id, mediaId)).limit(1);
    if (!m) {
      res.status(404).json({ error: 'Media tidak ditemukan.' });
      return;
    }
    const [q] = await db.select().from(questions).where(eq(questions.id, m.questionId)).limit(1);
    const [bank] = q
      ? await db.select().from(questionBanks).where(eq(questionBanks.id, q.bankId)).limit(1)
      : [];
    if (!bank || !canEditBank(req.authUser, bank)) {
      res.status(403).json({ error: 'Tidak memiliki izin menghapus media ini.' });
      return;
    }
    await db.delete(questionMedia).where(eq(questionMedia.id, mediaId));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete media error:', err);
    res.status(500).json({ error: 'Gagal menghapus media.' });
  }
});

// --- EXCEL TEMPLATE, IMPORT & EXPORT FOR QUESTION BANK ---
router.get('/excel/template', requireRole('super_admin', 'wakasek', 'guru'), async (_req, res) => {
  const buf = await createExcelBuffer({
    sheetName: 'Template Bank Soal',
    headers: [
      'materi',
      'indikator',
      'level_kognitif',
      'bentuk_soal',
      'tingkat_kesulitan',
      'bobot',
      'pertanyaan',
      'opsi_a',
      'opsi_b',
      'opsi_c',
      'opsi_d',
      'opsi_e',
      'kunci_jawaban',
      'pembahasan',
    ],
    rows: [],
    notes: [
      'bentuk_soal: pg | pg_kompleks | benar_salah | menjodohkan | isian_singkat | uraian.',
      'tingkat_kesulitan: mudah | sedang | sulit. level_kognitif: L1/L2/L3 atau C1-C6 (opsional).',
      'kunci_jawaban: Untuk PG isi A/B/C/D/E. Untuk PG Kompleks pisahkan koma (A,C). Untuk Benar-Salah isi Benar atau Salah. Untuk Isian Singkat pisahkan alternatif dengan | (mis. Jakarta|DKI Jakarta). Untuk Menjodohkan isi opsi_a..d dengan format "Pernyataan == Pasangan".',
    ],
  });
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="template_bank_soal_sipena.xlsx"');
  res.send(buf);
});

router.get('/banks/:id/export', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const bankId = Number(req.params.id);
    const [bank] = await db.select().from(questionBanks).where(eq(questionBanks.id, bankId)).limit(1);
    if (!bank || !(await canReadBank(req.authUser, bank))) {
      res.status(403).json({ error: 'Bank soal tidak ditemukan atau akses ditolak.' });
      return;
    }
    const qRows = await db.select().from(questions).where(eq(questions.bankId, bankId)).orderBy(asc(questions.id));
    const optRows =
      qRows.length > 0
        ? await db
            .select()
            .from(questionOptions)
            .where(inArray(questionOptions.questionId, qRows.map((q) => q.id)))
            .orderBy(asc(questionOptions.sortOrder))
        : [];
    const optByQ = new Map<number, typeof optRows>();
    for (const o of optRows) {
      const arr = optByQ.get(o.questionId) || [];
      arr.push(o);
      optByQ.set(o.questionId, arr);
    }

    const buf = await createExcelBuffer({
      sheetName: bank.name.slice(0, 30),
      title: `BANK SOAL: ${bank.name}`,
      subtitle: `Kelas ${bank.gradeLevel} · Semester ${bank.semesterName} · SMP Negeri 2 Darmaraja`,
      headers: [
        'No',
        'Materi',
        'Indikator',
        'Level Kognitif',
        'Bentuk Soal',
        'Kesulitan',
        'Bobot',
        'Pertanyaan',
        'Opsi A',
        'Opsi B',
        'Opsi C',
        'Opsi D',
        'Opsi E',
        'Kunci Jawaban',
        'Pembahasan',
      ],
      rows: qRows.map((q, idx) => {
        const opts = optByQ.get(q.id) || [];
        const getOpt = (i: number) => {
          const o = opts[i];
          if (!o) return '';
          return q.questionType === 'menjodohkan' ? `${o.content} == ${o.matchTarget || ''}` : o.content;
        };
        let keyStr = '';
        if (q.questionType === 'pg' || q.questionType === 'pg_kompleks') {
          keyStr = opts
            .filter((o) => o.isCorrect)
            .map((o) => o.label)
            .join(',');
        } else if (q.questionType === 'isian_singkat') {
          keyStr = Array.isArray(q.correctAnswer)
            ? q.correctAnswer.join(' | ')
            : String(q.correctAnswer ?? '');
        } else if (q.questionType === 'benar_salah') {
          keyStr =
            opts.length >= 2 && opts.some((o) => o.label !== 'B' && o.label !== 'S')
              ? opts.map((o) => `${o.label}:${o.isCorrect ? 'B' : 'S'}`).join(', ')
              : q.correctAnswer === true || q.correctAnswer === 'benar'
                ? 'Benar'
                : 'Salah';
        } else if (q.questionType === 'menjodohkan') {
          keyStr = opts.map((o) => `${o.label}->${o.matchTarget}`).join('; ');
        } else {
          keyStr = String(q.correctAnswer ?? '');
        }
        return [
          idx + 1,
          q.chapter || '',
          q.indicator || '',
          q.cognitiveLevel || '',
          q.questionType,
          q.difficulty,
          q.weight,
          q.prompt,
          getOpt(0),
          getOpt(1),
          getOpt(2),
          getOpt(3),
          getOpt(4),
          keyStr,
          q.explanation || '',
        ];
      }),
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="bank_soal_${bank.id}.xlsx"`);
    res.send(buf);
  } catch (err) {
    console.error('Export bank error:', err);
    res.status(500).json({ error: 'Gagal mengekspor bank soal.' });
  }
});

router.post('/banks/:id/import', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const bankId = Number(req.params.id);
    const [bank] = await db.select().from(questionBanks).where(eq(questionBanks.id, bankId)).limit(1);
    if (!bank || !canEditBank(req.authUser, bank)) {
      res.status(403).json({ error: 'Bank soal tidak ditemukan atau akses ditolak.' });
      return;
    }
    const { fileBase64 } = req.body as { fileBase64?: string };
    if (!fileBase64) {
      res.status(400).json({ error: 'File Excel wajib diunggah.' });
      return;
    }

    const { rows } = await parseExcelBase64(fileBase64);
    let imported = 0;
    const errors: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const prompt = (r.pertanyaan || r.soal || '').trim();
      const rawType = (r.bentuk_soal || 'pg').toLowerCase().trim();
      const qType = ['pg', 'pg_kompleks', 'benar_salah', 'menjodohkan', 'isian_singkat', 'uraian'].includes(rawType)
        ? rawType
        : 'pg';
      const rawDiff = (r.tingkat_kesulitan || r.kesulitan || 'sedang').toLowerCase().trim();
      const difficulty = ['mudah', 'sedang', 'sulit'].includes(rawDiff) ? rawDiff : 'sedang';
      const weight = Number(r.bobot || 1) || 1;
      const keyRaw = (r.kunci_jawaban || r.kunci || '').trim();

      if (!prompt) {
        errors.push(`Baris ${i + 2}: teks pertanyaan kosong.`);
        continue;
      }

      const rawOpts = [
        { label: 'A', val: r.opsi_a || '' },
        { label: 'B', val: r.opsi_b || '' },
        { label: 'C', val: r.opsi_c || '' },
        { label: 'D', val: r.opsi_d || '' },
        { label: 'E', val: r.opsi_e || '' },
      ].filter((o) => o.val.trim().length > 0);

      let correctAnswer: unknown = keyRaw || null;
      if (qType === 'isian_singkat') {
        correctAnswer = keyRaw
          .split(/[|;]/)
          .map((x) => x.trim())
          .filter(Boolean);
      } else if (qType === 'benar_salah') {
        correctAnswer = ['benar', 'b', 'true', '1'].includes(keyRaw.toLowerCase());
      }

      const keySet = new Set(
        keyRaw
          .split(/[,;/\s]+/)
          .map((x) => x.trim().toUpperCase())
          .filter(Boolean)
      );

      await db.transaction(async (tx) => {
        const [q] = await tx
          .insert(questions)
          .values({
            bankId: bank.id,
            subjectId: bank.subjectId,
            gradeLevel: bank.gradeLevel,
            semesterName: bank.semesterName,
            chapter: r.materi || '',
            indicator: r.indikator || '',
            cognitiveLevel: r.level_kognitif || '',
            questionType: qType,
            difficulty,
            prompt,
            correctAnswer,
            scoringMethod: qType === 'pg_kompleks' ? 'partial' : 'exact',
            explanation: r.pembahasan || '',
            weight,
            createdBy: req.authUser!.id,
          })
          .returning();

        if (qType === 'pg' || qType === 'pg_kompleks') {
          if (rawOpts.length > 0) {
            await tx.insert(questionOptions).values(
              rawOpts.map((o, idx) => ({
                questionId: q.id,
                label: o.label,
                content: o.val.trim(),
                isCorrect: keySet.has(o.label),
                sortOrder: idx,
              }))
            );
          }
        } else if (qType === 'menjodohkan') {
          const pairs = rawOpts
            .map((o, idx) => {
              const parts = o.val.split('==');
              return {
                questionId: q.id,
                label: String(idx + 1),
                content: (parts[0] || '').trim(),
                matchTarget: (parts[1] || '').trim(),
                isCorrect: true,
                sortOrder: idx,
              };
            })
            .filter((p) => p.content);
          if (pairs.length > 0) await tx.insert(questionOptions).values(pairs);
        } else if (qType === 'benar_salah') {
          await tx.insert(questionOptions).values([
            { questionId: q.id, label: 'B', content: 'Benar', isCorrect: correctAnswer === true, sortOrder: 0 },
            { questionId: q.id, label: 'S', content: 'Salah', isCorrect: correctAnswer === false, sortOrder: 1 },
          ]);
        }
      });
      imported++;
    }

    await db.update(questionBanks).set({ updatedAt: new Date() }).where(eq(questionBanks.id, bank.id));
    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Impor Excel ${imported} soal ke bank "${bank.name}"`,
      module: 'question_bank',
      entityType: 'question_bank',
      entityId: bank.id,
      ipAddress: getClientIp(req),
    });

    res.json({ imported, totalRows: rows.length, errors: errors.slice(0, 30) });
  } catch (err: unknown) {
    res.status(400).json({ error: (err as Error).message || 'Gagal mengimpor soal.' });
  }
});

// --- ASSESSMENT BLUEPRINTS (Kisi-Kisi Asesmen) ---
router.get('/blueprints', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const rows = await db
      .select({
        id: assessmentBlueprints.id,
        title: assessmentBlueprints.title,
        subjectId: assessmentBlueprints.subjectId,
        subjectName: subjects.name,
        academicYearId: assessmentBlueprints.academicYearId,
        academicYearName: academicYears.name,
        semesterId: assessmentBlueprints.semesterId,
        semesterName: semesters.name,
        gradeLevel: assessmentBlueprints.gradeLevel,
        assessmentCategory: assessmentBlueprints.assessmentCategory,
        notes: assessmentBlueprints.notes,
        items: assessmentBlueprints.items,
        createdBy: assessmentBlueprints.createdBy,
        creatorName: users.fullName,
        createdAt: assessmentBlueprints.createdAt,
        updatedAt: assessmentBlueprints.updatedAt,
      })
      .from(assessmentBlueprints)
      .innerJoin(subjects, eq(assessmentBlueprints.subjectId, subjects.id))
      .innerJoin(users, eq(assessmentBlueprints.createdBy, users.id))
      .leftJoin(academicYears, eq(assessmentBlueprints.academicYearId, academicYears.id))
      .leftJoin(semesters, eq(assessmentBlueprints.semesterId, semesters.id))
      .where(
        user.role === 'super_admin' || user.role === 'wakasek'
          ? undefined
          : eq(assessmentBlueprints.createdBy, user.id)
      )
      .orderBy(desc(assessmentBlueprints.updatedAt));
    res.json(rows);
  } catch (err) {
    console.error('List blueprints error:', err);
    res.status(500).json({ error: 'Gagal memuat kisi-kisi asesmen.' });
  }
});

const blueprintSchema = z.object({
  title: z.string().trim().min(2).max(200),
  subjectId: z.number().int(),
  academicYearId: z.number().int().nullable().optional(),
  semesterId: z.number().int().nullable().optional(),
  gradeLevel: z.enum(['VII', 'VIII', 'IX']),
  assessmentCategory: z.enum(['formatif', 'sumatif']).default('formatif'),
  notes: z.string().trim().max(1000).optional().default(''),
  items: z
    .array(
      z.object({
        id: z.string(),
        questionNumber: z.string(),
        learningObjectiveId: z.number().int().nullable().optional(),
        learningObjectiveText: z.string(),
        chapter: z.string(),
        indicator: z.string(),
        cognitiveLevel: z.string(),
        questionType: z.string(),
        difficulty: z.string(),
        weight: z.number(),
      })
    )
    .default([]),
});

router.post('/blueprints', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const parsed = blueprintSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data kisi-kisi tidak valid.' });
      return;
    }
    const [created] = await db
      .insert(assessmentBlueprints)
      .values({
        ...parsed.data,
        items: parsed.data.items as BlueprintRow[],
        createdBy: req.authUser!.id,
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('Create blueprint error:', err);
    res.status(500).json({ error: 'Gagal menyimpan kisi-kisi.' });
  }
});

router.put('/blueprints/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessmentBlueprints).where(eq(assessmentBlueprints.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Kisi-kisi tidak ditemukan.' });
      return;
    }
    if (req.authUser!.role === 'guru' && existing.createdBy !== req.authUser!.id) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah kisi-kisi guru lain.' });
      return;
    }
    const parsed = blueprintSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data tidak valid.' });
      return;
    }
    const [updated] = await db
      .update(assessmentBlueprints)
      .set({
        ...parsed.data,
        ...(parsed.data.items ? { items: parsed.data.items as BlueprintRow[] } : {}),
        updatedAt: new Date(),
      })
      .where(eq(assessmentBlueprints.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('Update blueprint error:', err);
    res.status(500).json({ error: 'Gagal memperbarui kisi-kisi.' });
  }
});

router.delete('/blueprints/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessmentBlueprints).where(eq(assessmentBlueprints.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Kisi-kisi tidak ditemukan.' });
      return;
    }
    if (req.authUser!.role === 'guru' && existing.createdBy !== req.authUser!.id) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus kisi-kisi guru lain.' });
      return;
    }
    await db.delete(assessmentBlueprints).where(eq(assessmentBlueprints.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete blueprint error:', err);
    res.status(500).json({ error: 'Gagal menghapus kisi-kisi.' });
  }
});

export default router;
