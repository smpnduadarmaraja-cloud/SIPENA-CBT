import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { db } from '../../db/index.ts';
import {
  academicYears,
  assessmentParticipants,
  assessmentQuestions,
  assessmentResults,
  assessments,
  assessmentSchedules,
  assessmentSessions,
  classes,
  questionBanks,
  questions,
  semesters,
  studentAnswers,
  students,
  subjects,
  users,
} from '../../db/schema.ts';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  canAccessAllAssessments,
  getClientIp,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  generateExamToken,
  getSettingValue,
  logActivity,
} from '../security.ts';
import { gradeAndCalculateSession, recalculateItemAnalysis } from '../grading.ts';

const router = Router();
router.use(requireAuth);

function canManageAssessment(
  user: AuthRequest['authUser'],
  a: { teacherId: number }
): boolean {
  if (!user) return false;
  if (user.role === 'super_admin' || user.role === 'wakasek') return true;
  if (user.extraPermissions.includes('manage_all_assessments')) return true;
  return a.teacherId === user.id;
}

function canViewAssessment(
  user: AuthRequest['authUser'],
  a: { teacherId: number }
): boolean {
  if (!user) return false;
  if (canAccessAllAssessments(user)) return true;
  return a.teacherId === user.id;
}

// --- LIST ASSESSMENTS ---
router.get('/', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const category = typeof req.query.category === 'string' ? req.query.category : null;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const gradeLevel = typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : null;
    const academicYearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;
    const semesterId = req.query.semesterId ? Number(req.query.semesterId) : null;

    const rows = await db
      .select({
        id: assessments.id,
        title: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        subjectId: assessments.subjectId,
        subjectName: subjects.name,
        subjectCode: subjects.code,
        academicYearId: assessments.academicYearId,
        academicYearName: academicYears.name,
        semesterId: assessments.semesterId,
        semesterName: semesters.name,
        gradeLevel: assessments.gradeLevel,
        teacherId: assessments.teacherId,
        teacherName: users.fullName,
        blueprintId: assessments.blueprintId,
        topics: assessments.topics,
        instructions: assessments.instructions,
        questionCount: assessments.questionCount,
        durationMinutes: assessments.durationMinutes,
        startTime: assessments.startTime,
        endTime: assessments.endTime,
        entryToleranceMinutes: assessments.entryToleranceMinutes,
        submissionDeadline: assessments.submissionDeadline,
        allowEarlyView: assessments.allowEarlyView,
        allowLateSubmit: assessments.allowLateSubmit,
        shuffleQuestions: assessments.shuffleQuestions,
        shuffleOptions: assessments.shuffleOptions,
        maxScore: assessments.maxScore,
        passingScore: assessments.passingScore,
        scoringSystem: assessments.scoringSystem,
        pgKompleksMethod: assessments.pgKompleksMethod,
        token: assessments.token,
        requireToken: assessments.requireToken,
        maxAttempts: assessments.maxAttempts,
        singleDevice: assessments.singleDevice,
        autoSubmitOnTimeout: assessments.autoSubmitOnTimeout,
        showScoreToStudent: assessments.showScoreToStudent,
        showAnswersToStudent: assessments.showAnswersToStudent,
        status: assessments.status,
        approvalNote: assessments.approvalNote,
        targetMode: assessments.targetMode,
        targetClassIds: assessments.targetClassIds,
        createdAt: assessments.createdAt,
        updatedAt: assessments.updatedAt,
      })
      .from(assessments)
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .leftJoin(academicYears, eq(assessments.academicYearId, academicYears.id))
      .leftJoin(semesters, eq(assessments.semesterId, semesters.id))
      .where(canAccessAllAssessments(user) ? undefined : eq(assessments.teacherId, user.id))
      .orderBy(desc(assessments.updatedAt));

    const filtered = rows.filter((r) => {
      if (category && category !== 'all' && r.category !== category) return false;
      if (subjectId && r.subjectId !== subjectId) return false;
      if (status && status !== 'all' && r.status !== status) return false;
      if (gradeLevel && gradeLevel !== 'all' && r.gradeLevel !== gradeLevel) return false;
      if (academicYearId && r.academicYearId !== academicYearId) return false;
      if (semesterId && r.semesterId !== semesterId) return false;
      return true;
    });

    if (filtered.length === 0) {
      res.json([]);
      return;
    }

    const ids = filtered.map((a) => a.id);
    const [pCounts, qCounts, sCounts] = await Promise.all([
      db
        .select({
          assessmentId: assessmentParticipants.assessmentId,
          total: sql<number>`count(*)::int`,
          submitted: sql<number>`count(*) filter (where ${assessmentParticipants.status} = 'submitted')::int`,
          inProgress: sql<number>`count(*) filter (where ${assessmentParticipants.status} = 'in_progress')::int`,
        })
        .from(assessmentParticipants)
        .where(inArray(assessmentParticipants.assessmentId, ids))
        .groupBy(assessmentParticipants.assessmentId),
      db
        .select({
          assessmentId: assessmentQuestions.assessmentId,
          total: sql<number>`count(*)::int`,
        })
        .from(assessmentQuestions)
        .where(inArray(assessmentQuestions.assessmentId, ids))
        .groupBy(assessmentQuestions.assessmentId),
      db
        .select({
          assessmentId: assessmentResults.assessmentId,
          pendingGrading: sql<number>`count(*) filter (where ${assessmentResults.manualPendingCount} > 0)::int`,
        })
        .from(assessmentResults)
        .where(inArray(assessmentResults.assessmentId, ids))
        .groupBy(assessmentResults.assessmentId),
    ]);

    const pMap = new Map(pCounts.map((c) => [c.assessmentId, c]));
    const qMap = new Map(qCounts.map((c) => [c.assessmentId, c.total]));
    const gMap = new Map(sCounts.map((c) => [c.assessmentId, c.pendingGrading]));

    res.json(
      filtered.map((r) => ({
        ...r,
        attachedQuestions: qMap.get(r.id) || 0,
        participantCount: pMap.get(r.id)?.total || 0,
        submittedCount: pMap.get(r.id)?.submitted || 0,
        inProgressCount: pMap.get(r.id)?.inProgress || 0,
        pendingGradingCount: gMap.get(r.id) || 0,
        canEdit: canManageAssessment(user, r),
      }))
    );
  } catch (err) {
    console.error('List assessments error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar asesmen.' });
  }
});

// --- GET SINGLE ASSESSMENT DETAIL ---
router.get('/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ error: 'ID asesmen tidak valid.' });
      return;
    }
    const [a] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!a) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }
    if (!canViewAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke asesmen guru lain.' });
      return;
    }

    const [aqList, participantList, scheduleList] = await Promise.all([
      db
        .select({
          id: assessmentQuestions.id,
          questionId: assessmentQuestions.questionId,
          sortOrder: assessmentQuestions.sortOrder,
          weight: assessmentQuestions.weight,
          isRandomPool: assessmentQuestions.isRandomPool,
          questionType: questions.questionType,
          difficulty: questions.difficulty,
          chapter: questions.chapter,
          cognitiveLevel: questions.cognitiveLevel,
          prompt: questions.prompt,
          bankId: questions.bankId,
        })
        .from(assessmentQuestions)
        .innerJoin(questions, eq(assessmentQuestions.questionId, questions.id))
        .where(eq(assessmentQuestions.assessmentId, id))
        .orderBy(asc(assessmentQuestions.sortOrder), asc(assessmentQuestions.id)),
      db
        .select({
          id: assessmentParticipants.id,
          studentId: assessmentParticipants.studentId,
          studentName: students.fullName,
          nis: students.nis,
          nisn: students.nisn,
          classId: students.classId,
          className: classes.name,
          status: assessmentParticipants.status,
          roomName: assessmentParticipants.roomName,
          sessionName: assessmentParticipants.sessionName,
          extraAttempts: assessmentParticipants.extraAttempts,
          attendanceStatus: assessmentParticipants.attendanceStatus,
        })
        .from(assessmentParticipants)
        .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
        .leftJoin(classes, eq(students.classId, classes.id))
        .where(eq(assessmentParticipants.assessmentId, id))
        .orderBy(asc(classes.name), asc(students.fullName)),
      db
        .select()
        .from(assessmentSchedules)
        .where(eq(assessmentSchedules.assessmentId, id))
        .orderBy(asc(assessmentSchedules.scheduleDate), asc(assessmentSchedules.startTime)),
    ]);

    res.json({
      ...a,
      questions: aqList,
      participants: participantList,
      schedules: scheduleList,
    });
  } catch (err) {
    console.error('Get assessment error:', err);
    res.status(500).json({ error: 'Gagal memuat detail asesmen.' });
  }
});

const assessmentSchema = z.object({
  title: z.string().trim().min(2, 'Nama asesmen wajib diisi').max(220),
  category: z.enum(['formatif', 'sumatif']),
  subType: z.string().trim().min(1, 'Jenis asesmen spesifik wajib diisi').max(120),
  subjectId: z.number().int(),
  academicYearId: z.number().int().nullable().optional(),
  semesterId: z.number().int().nullable().optional(),
  gradeLevel: z.enum(['VII', 'VIII', 'IX']),
  blueprintId: z.number().int().nullable().optional(),
  topics: z.string().trim().max(1000).optional().default(''),
  instructions: z.string().trim().max(5000).optional().default(''),
  questionCount: z.number().int().min(0).max(500).optional().default(0),
  durationMinutes: z.number().int().min(1).max(600).default(60),
  startTime: z.string().nullable().optional(),
  endTime: z.string().nullable().optional(),
  entryToleranceMinutes: z.number().int().min(0).max(180).optional().default(15),
  submissionDeadline: z.string().nullable().optional(),
  allowEarlyView: z.boolean().optional().default(true),
  allowLateSubmit: z.boolean().optional().default(false),
  shuffleQuestions: z.boolean().optional().default(false),
  shuffleOptions: z.boolean().optional().default(false),
  maxScore: z.number().min(1).max(1000).optional().default(100),
  passingScore: z.number().min(0).max(1000).optional().default(75),
  scoringSystem: z.enum(['weighted_100', 'raw_sum']).optional().default('weighted_100'),
  pgKompleksMethod: z.enum(['exact', 'partial', 'proportional']).optional().default('partial'),
  token: z.string().trim().max(20).optional(),
  requireToken: z.boolean().optional().default(false),
  maxAttempts: z.number().int().min(1).max(20).optional().default(1),
  singleDevice: z.boolean().optional().default(true),
  autoSubmitOnTimeout: z.boolean().optional().default(true),
  showScoreToStudent: z.boolean().optional().default(false),
  showAnswersToStudent: z.boolean().optional().default(false),
  status: z
    .enum([
      'draft',
      'pending_approval',
      'approved',
      'returned',
      'published',
      'ongoing',
      'completed',
      'archived',
    ])
    .optional(),
  targetMode: z.enum(['classes', 'grade', 'students']).optional().default('classes'),
  targetClassIds: z.array(z.number().int()).optional().default([]),
  targetStudentIds: z.array(z.number().int()).optional(),
});

function parseDateOrNull(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function syncParticipants(
  assessmentId: number,
  targetMode: string,
  gradeLevel: string,
  targetClassIds: number[],
  targetStudentIds?: number[]
) {
  let studentIds: number[] = [];
  if (targetMode === 'students' && targetStudentIds) {
    studentIds = targetStudentIds;
  } else if (targetMode === 'grade') {
    const gradeClasses = await db
      .select({ id: classes.id })
      .from(classes)
      .where(eq(classes.gradeLevel, gradeLevel));
    if (gradeClasses.length > 0) {
      const sRows = await db
        .select({ id: students.id })
        .from(students)
        .where(
          and(
            inArray(students.classId, gradeClasses.map((c) => c.id)),
            eq(students.status, 'aktif')
          )
        );
      studentIds = sRows.map((s) => s.id);
    }
  } else if (targetClassIds.length > 0) {
    const sRows = await db
      .select({ id: students.id })
      .from(students)
      .where(
        and(inArray(students.classId, targetClassIds), eq(students.status, 'aktif'))
      );
    studentIds = sRows.map((s) => s.id);
  }

  const existing = await db
    .select({ id: assessmentParticipants.id, studentId: assessmentParticipants.studentId, status: assessmentParticipants.status })
    .from(assessmentParticipants)
    .where(eq(assessmentParticipants.assessmentId, assessmentId));

  const targetSet = new Set(studentIds);
  const existingSet = new Set(existing.map((e) => e.studentId));

  // Remove only participants who haven't started yet
  const toRemove = existing
    .filter((e) => !targetSet.has(e.studentId) && e.status === 'not_started')
    .map((e) => e.id);
  if (toRemove.length > 0) {
    await db
      .delete(assessmentParticipants)
      .where(inArray(assessmentParticipants.id, toRemove));
  }

  const toAdd = studentIds.filter((sid) => !existingSet.has(sid));
  if (toAdd.length > 0) {
    await db
      .insert(assessmentParticipants)
      .values(
        toAdd.map((sid) => ({
          assessmentId,
          studentId: sid,
          status: 'not_started',
          attendanceStatus: 'belum_hadir',
        }))
      )
      .onConflictDoNothing();
  }
}

router.post('/', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const parsed = assessmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data asesmen tidak valid.' });
      return;
    }

    const requireApproval = await getSettingValue<boolean>('require_assessment_approval', false);
    let desiredStatus = parsed.data.status || 'draft';
    if (
      requireApproval &&
      req.authUser!.role === 'guru' &&
      (desiredStatus === 'published' || desiredStatus === 'ongoing')
    ) {
      desiredStatus = 'pending_approval';
    }

    const tokenValue =
      parsed.data.token && parsed.data.token.length > 0
        ? parsed.data.token.toUpperCase()
        : generateExamToken(6);

    const [created] = await db
      .insert(assessments)
      .values({
        title: parsed.data.title,
        category: parsed.data.category,
        subType: parsed.data.subType,
        subjectId: parsed.data.subjectId,
        academicYearId: parsed.data.academicYearId ?? null,
        semesterId: parsed.data.semesterId ?? null,
        gradeLevel: parsed.data.gradeLevel,
        teacherId: req.authUser!.id,
        blueprintId: parsed.data.blueprintId ?? null,
        topics: parsed.data.topics,
        instructions: parsed.data.instructions,
        questionCount: parsed.data.questionCount,
        durationMinutes: parsed.data.durationMinutes,
        startTime: parseDateOrNull(parsed.data.startTime),
        endTime: parseDateOrNull(parsed.data.endTime),
        entryToleranceMinutes: parsed.data.entryToleranceMinutes,
        submissionDeadline: parseDateOrNull(parsed.data.submissionDeadline),
        allowEarlyView: parsed.data.allowEarlyView,
        allowLateSubmit: parsed.data.allowLateSubmit,
        shuffleQuestions: parsed.data.shuffleQuestions,
        shuffleOptions: parsed.data.shuffleOptions,
        maxScore: parsed.data.maxScore,
        passingScore: parsed.data.passingScore,
        scoringSystem: parsed.data.scoringSystem,
        pgKompleksMethod: parsed.data.pgKompleksMethod,
        token: tokenValue,
        requireToken: parsed.data.requireToken,
        maxAttempts: parsed.data.maxAttempts,
        singleDevice: parsed.data.singleDevice,
        autoSubmitOnTimeout: parsed.data.autoSubmitOnTimeout,
        showScoreToStudent: parsed.data.showScoreToStudent,
        showAnswersToStudent: parsed.data.showAnswersToStudent,
        status: desiredStatus,
        targetMode: parsed.data.targetMode,
        targetClassIds: parsed.data.targetClassIds,
      })
      .returning();

    await syncParticipants(
      created.id,
      parsed.data.targetMode,
      parsed.data.gradeLevel,
      parsed.data.targetClassIds,
      parsed.data.targetStudentIds
    );

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Membuat asesmen "${created.title}" (${created.category} - ${created.subType})`,
      module: 'assessments',
      entityType: 'assessment',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('Create assessment error:', err);
    res.status(500).json({ error: 'Gagal membuat asesmen.' });
  }
});

router.put('/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }
    if (!canManageAssessment(req.authUser, existing)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah asesmen ini.' });
      return;
    }

    const parsed = assessmentSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data asesmen tidak valid.' });
      return;
    }

    const requireApproval = await getSettingValue<boolean>('require_assessment_approval', false);
    let nextStatus = parsed.data.status ?? existing.status;
    if (
      requireApproval &&
      req.authUser!.role === 'guru' &&
      (nextStatus === 'published' || nextStatus === 'ongoing') &&
      existing.status !== 'approved' &&
      existing.status !== 'published' &&
      existing.status !== 'ongoing'
    ) {
      nextStatus = 'pending_approval';
    }

    const [updated] = await db
      .update(assessments)
      .set({
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
        ...(parsed.data.subType !== undefined ? { subType: parsed.data.subType } : {}),
        ...(parsed.data.subjectId !== undefined ? { subjectId: parsed.data.subjectId } : {}),
        ...(parsed.data.academicYearId !== undefined ? { academicYearId: parsed.data.academicYearId } : {}),
        ...(parsed.data.semesterId !== undefined ? { semesterId: parsed.data.semesterId } : {}),
        ...(parsed.data.gradeLevel !== undefined ? { gradeLevel: parsed.data.gradeLevel } : {}),
        ...(parsed.data.blueprintId !== undefined ? { blueprintId: parsed.data.blueprintId } : {}),
        ...(parsed.data.topics !== undefined ? { topics: parsed.data.topics } : {}),
        ...(parsed.data.instructions !== undefined ? { instructions: parsed.data.instructions } : {}),
        ...(parsed.data.questionCount !== undefined ? { questionCount: parsed.data.questionCount } : {}),
        ...(parsed.data.durationMinutes !== undefined ? { durationMinutes: parsed.data.durationMinutes } : {}),
        ...(parsed.data.startTime !== undefined ? { startTime: parseDateOrNull(parsed.data.startTime) } : {}),
        ...(parsed.data.endTime !== undefined ? { endTime: parseDateOrNull(parsed.data.endTime) } : {}),
        ...(parsed.data.entryToleranceMinutes !== undefined
          ? { entryToleranceMinutes: parsed.data.entryToleranceMinutes }
          : {}),
        ...(parsed.data.submissionDeadline !== undefined
          ? { submissionDeadline: parseDateOrNull(parsed.data.submissionDeadline) }
          : {}),
        ...(parsed.data.allowEarlyView !== undefined ? { allowEarlyView: parsed.data.allowEarlyView } : {}),
        ...(parsed.data.allowLateSubmit !== undefined ? { allowLateSubmit: parsed.data.allowLateSubmit } : {}),
        ...(parsed.data.shuffleQuestions !== undefined ? { shuffleQuestions: parsed.data.shuffleQuestions } : {}),
        ...(parsed.data.shuffleOptions !== undefined ? { shuffleOptions: parsed.data.shuffleOptions } : {}),
        ...(parsed.data.maxScore !== undefined ? { maxScore: parsed.data.maxScore } : {}),
        ...(parsed.data.passingScore !== undefined ? { passingScore: parsed.data.passingScore } : {}),
        ...(parsed.data.scoringSystem !== undefined ? { scoringSystem: parsed.data.scoringSystem } : {}),
        ...(parsed.data.pgKompleksMethod !== undefined ? { pgKompleksMethod: parsed.data.pgKompleksMethod } : {}),
        ...(parsed.data.token !== undefined ? { token: parsed.data.token.toUpperCase() } : {}),
        ...(parsed.data.requireToken !== undefined ? { requireToken: parsed.data.requireToken } : {}),
        ...(parsed.data.maxAttempts !== undefined ? { maxAttempts: parsed.data.maxAttempts } : {}),
        ...(parsed.data.singleDevice !== undefined ? { singleDevice: parsed.data.singleDevice } : {}),
        ...(parsed.data.autoSubmitOnTimeout !== undefined
          ? { autoSubmitOnTimeout: parsed.data.autoSubmitOnTimeout }
          : {}),
        ...(parsed.data.showScoreToStudent !== undefined
          ? { showScoreToStudent: parsed.data.showScoreToStudent }
          : {}),
        ...(parsed.data.showAnswersToStudent !== undefined
          ? { showAnswersToStudent: parsed.data.showAnswersToStudent }
          : {}),
        status: nextStatus,
        ...(parsed.data.targetMode !== undefined ? { targetMode: parsed.data.targetMode } : {}),
        ...(parsed.data.targetClassIds !== undefined ? { targetClassIds: parsed.data.targetClassIds } : {}),
        updatedAt: new Date(),
      })
      .where(eq(assessments.id, id))
      .returning();

    if (
      parsed.data.targetMode !== undefined ||
      parsed.data.targetClassIds !== undefined ||
      parsed.data.targetStudentIds !== undefined
    ) {
      await syncParticipants(
        id,
        updated.targetMode,
        updated.gradeLevel,
        updated.targetClassIds,
        parsed.data.targetStudentIds
      );
    }

    // Sync published status on assessment_results if showScoreToStudent toggled
    if (parsed.data.showScoreToStudent !== undefined) {
      if (parsed.data.showScoreToStudent) {
        await db
          .update(assessmentResults)
          .set({ status: 'published' })
          .where(
            and(
              eq(assessmentResults.assessmentId, id),
              eq(assessmentResults.manualPendingCount, 0)
            )
          );
      } else {
        await db
          .update(assessmentResults)
          .set({ status: 'graded' })
          .where(
            and(
              eq(assessmentResults.assessmentId, id),
              eq(assessmentResults.status, 'published')
            )
          );
      }
    }

    res.json(updated);
  } catch (err) {
    console.error('Update assessment error:', err);
    res.status(500).json({ error: 'Gagal memperbarui asesmen.' });
  }
});

router.delete('/:id', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }
    if (!canManageAssessment(req.authUser, existing)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus asesmen ini.' });
      return;
    }
    await db.delete(assessments).where(eq(assessments.id, id));
    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menghapus asesmen "${existing.title}"`,
      module: 'assessments',
      entityType: 'assessment',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete assessment error:', err);
    res.status(500).json({ error: 'Gagal menghapus asesmen.' });
  }
});

// --- APPROVAL WORKFLOW (Wakasek Kurikulum / Super Admin) ---
router.post('/:id/approval', requireRole('super_admin', 'wakasek'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { decision, note } = z
      .object({
        decision: z.enum(['approve', 'publish', 'return']),
        note: z.string().trim().max(1000).optional().default(''),
      })
      .parse(req.body);

    const nextStatus =
      decision === 'publish' ? 'published' : decision === 'approve' ? 'approved' : 'returned';

    const [updated] = await db
      .update(assessments)
      .set({
        status: nextStatus,
        approvalNote: note,
        approvedBy: req.authUser!.id,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(assessments.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `${decision === 'return' ? 'Mengembalikan' : 'Menyetujui'} asesmen "${updated.title}"`,
      module: 'assessments',
      entityType: 'assessment',
      entityId: id,
      details: { decision, note },
      ipAddress: getClientIp(req),
    });

    res.json(updated);
  } catch (err) {
    console.error('Approval error:', err);
    res.status(400).json({ error: 'Gagal memproses persetujuan asesmen.' });
  }
});

// --- REGENERATE TOKEN ---
router.post('/:id/token', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!existing || !canManageAssessment(req.authUser, existing)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }
    const newToken = generateExamToken(6);
    const [updated] = await db
      .update(assessments)
      .set({ token: newToken, updatedAt: new Date() })
      .where(eq(assessments.id, id))
      .returning({ id: assessments.id, token: assessments.token });
    res.json(updated);
  } catch (err) {
    console.error('Regenerate token error:', err);
    res.status(500).json({ error: 'Gagal membuat token baru.' });
  }
});

// --- MANAGE ASSESSMENT QUESTIONS (Manual sync + reorder + weights) ---
router.put('/:id/questions', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!existing || !canManageAssessment(req.authUser, existing)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const items = z
      .array(
        z.object({
          questionId: z.number().int(),
          sortOrder: z.number().int().min(1),
          weight: z.number().min(0.1).max(1000).default(1),
        })
      )
      .parse(req.body.items);

    await db.transaction(async (tx) => {
      await tx.delete(assessmentQuestions).where(eq(assessmentQuestions.assessmentId, id));
      if (items.length > 0) {
        await tx.insert(assessmentQuestions).values(
          items.map((it, idx) => ({
            assessmentId: id,
            questionId: it.questionId,
            sortOrder: it.sortOrder || idx + 1,
            weight: it.weight,
            isRandomPool: false,
          }))
        );
      }
      await tx
        .update(assessments)
        .set({ questionCount: items.length, updatedAt: new Date() })
        .where(eq(assessments.id, id));
    });

    res.json({ count: items.length });
  } catch (err) {
    console.error('Sync assessment questions error:', err);
    res.status(400).json({ error: 'Gagal menyimpan daftar soal asesmen.' });
  }
});

// --- RANDOM PICK QUESTIONS BY CRITERIA ---
router.post('/:id/questions/random-pick', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!existing || !canManageAssessment(req.authUser, existing)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const schema = z.object({
      bankId: z.number().int().optional().nullable(),
      questionType: z.string().optional(),
      difficulty: z.string().optional(),
      chapter: z.string().optional(),
      count: z.number().int().min(1).max(200),
      replaceExisting: z.boolean().optional().default(false),
    });
    const criteria = schema.parse(req.body);
    const user = req.authUser!;

    const globalShared = await getSettingValue<boolean>('allow_shared_question_bank', true);
    const allowShared = globalShared && user.canUseSharedBank;

    const banks = await db
      .select({ id: questionBanks.id })
      .from(questionBanks)
      .where(
        user.role === 'super_admin' || user.role === 'wakasek'
          ? undefined
          : allowShared
            ? or(eq(questionBanks.ownerId, user.id), eq(questionBanks.visibility, 'shared'))
            : eq(questionBanks.ownerId, user.id)
      );
    const bankIds = banks.map((b) => b.id);
    if (bankIds.length === 0) {
      res.status(400).json({ error: 'Belum ada bank soal yang dapat diakses.' });
      return;
    }

    const pool = await db
      .select()
      .from(questions)
      .where(
        criteria.bankId && bankIds.includes(criteria.bankId)
          ? eq(questions.bankId, criteria.bankId)
          : and(inArray(questions.bankId, bankIds), eq(questions.subjectId, existing.subjectId))
      );

    const currentAq = criteria.replaceExisting
      ? []
      : await db
          .select()
          .from(assessmentQuestions)
          .where(eq(assessmentQuestions.assessmentId, id));
    const currentIds = new Set(currentAq.map((a) => a.questionId));

    const candidates = pool.filter((q) => {
      if (currentIds.has(q.id)) return false;
      if (criteria.questionType && criteria.questionType !== 'all' && q.questionType !== criteria.questionType)
        return false;
      if (criteria.difficulty && criteria.difficulty !== 'all' && q.difficulty !== criteria.difficulty)
        return false;
      if (criteria.chapter && !(q.chapter || '').toLowerCase().includes(criteria.chapter.toLowerCase()))
        return false;
      return true;
    });

    // Fisher-Yates shuffle using crypto.randomInt
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }

    const picked = candidates.slice(0, criteria.count);
    await db.transaction(async (tx) => {
      if (criteria.replaceExisting) {
        await tx.delete(assessmentQuestions).where(eq(assessmentQuestions.assessmentId, id));
      }
      const startOrd = criteria.replaceExisting ? 1 : currentAq.length + 1;
      if (picked.length > 0) {
        await tx.insert(assessmentQuestions).values(
          picked.map((q, idx) => ({
            assessmentId: id,
            questionId: q.id,
            sortOrder: startOrd + idx,
            weight: q.weight || 1,
            isRandomPool: true,
          }))
        );
      }
      const total = (criteria.replaceExisting ? 0 : currentAq.length) + picked.length;
      await tx
        .update(assessments)
        .set({ questionCount: total, updatedAt: new Date() })
        .where(eq(assessments.id, id));
    });

    res.json({ picked: picked.length, available: candidates.length });
  } catch (err) {
    console.error('Random pick error:', err);
    res.status(400).json({ error: 'Gagal mengambil soal secara acak.' });
  }
});

// --- SCHEDULES & SCHOOL ASSESSMENT CALENDAR ---
router.get('/schedules/all', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const rows = await db
      .select({
        id: assessmentSchedules.id,
        assessmentId: assessmentSchedules.assessmentId,
        assessmentTitle: assessments.title,
        assessmentCategory: assessments.category,
        assessmentSubType: assessments.subType,
        assessmentStatus: assessments.status,
        gradeLevel: assessments.gradeLevel,
        durationMinutes: assessments.durationMinutes,
        teacherId: assessments.teacherId,
        teacherName: users.fullName,
        subjectName: subjects.name,
        sessionName: assessmentSchedules.sessionName,
        roomName: assessmentSchedules.roomName,
        proctorName: assessmentSchedules.proctorName,
        scheduleDate: assessmentSchedules.scheduleDate,
        startTime: assessmentSchedules.startTime,
        endTime: assessmentSchedules.endTime,
        classIds: assessmentSchedules.classIds,
        notes: assessmentSchedules.notes,
        isJointExam: assessmentSchedules.isJointExam,
      })
      .from(assessmentSchedules)
      .innerJoin(assessments, eq(assessmentSchedules.assessmentId, assessments.id))
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .orderBy(asc(assessmentSchedules.scheduleDate), asc(assessmentSchedules.startTime));

    const allClasses = await db.select().from(classes);
    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));

    let visible = rows;
    if (user.role === 'peserta_didik') {
      const studentClassId = user.studentProfile?.classId;
      const studentId = user.studentProfile?.id;
      const myParts = studentId
        ? await db
            .select({ assessmentId: assessmentParticipants.assessmentId })
            .from(assessmentParticipants)
            .where(eq(assessmentParticipants.studentId, studentId))
        : [];
      const myIds = new Set(myParts.map((p) => p.assessmentId));
      visible = rows.filter(
        (r) =>
          ['published', 'ongoing', 'completed'].includes(r.assessmentStatus) &&
          (myIds.has(r.assessmentId) ||
            (studentClassId && (r.classIds || []).includes(studentClassId)))
      );
    } else if (user.role === 'guru' && !canAccessAllAssessments(user)) {
      visible = rows.filter((r) => r.teacherId === user.id || r.isJointExam);
    }

    res.json(
      visible.map((r) => ({
        ...r,
        classNames: (r.classIds || []).map((cid) => classMap.get(cid)).filter(Boolean),
      }))
    );
  } catch (err) {
    console.error('List schedules error:', err);
    res.status(500).json({ error: 'Gagal memuat jadwal asesmen.' });
  }
});

const scheduleSchema = z.object({
  assessmentId: z.number().int(),
  sessionName: z.string().trim().min(1).max(80).default('Sesi 1'),
  roomName: z.string().trim().min(1).max(80).default('Ruang CBT 1'),
  proctorName: z.string().trim().max(150).optional().default(''),
  scheduleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format jam HH:mm'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format jam HH:mm'),
  classIds: z.array(z.number().int()).optional().default([]),
  notes: z.string().trim().max(500).optional().default(''),
  isJointExam: z.boolean().optional().default(false),
});

router.post('/schedules', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const parsed = scheduleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data jadwal tidak valid.' });
      return;
    }
    const [a] = await db
      .select()
      .from(assessments)
      .where(eq(assessments.id, parsed.data.assessmentId))
      .limit(1);
    if (!a || !canManageAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Tidak memiliki izin menjadwalkan asesmen ini.' });
      return;
    }

    const isJoint =
      req.authUser!.role === 'guru' ? false : parsed.data.isJointExam;

    const [created] = await db
      .insert(assessmentSchedules)
      .values({
        ...parsed.data,
        isJointExam: isJoint,
        createdBy: req.authUser!.id,
      })
      .returning();

    // Update participant room/session if classIds selected
    if (parsed.data.classIds.length > 0) {
      const targetStudents = await db
        .select({ id: students.id })
        .from(students)
        .where(inArray(students.classId, parsed.data.classIds));
      if (targetStudents.length > 0) {
        await db
          .update(assessmentParticipants)
          .set({
            scheduleId: created.id,
            roomName: created.roomName,
            sessionName: created.sessionName,
          })
          .where(
            and(
              eq(assessmentParticipants.assessmentId, a.id),
              inArray(assessmentParticipants.studentId, targetStudents.map((s) => s.id))
            )
          );
      }
    }

    res.status(201).json(created);
  } catch (err) {
    console.error('Create schedule error:', err);
    res.status(500).json({ error: 'Gagal menyimpan jadwal.' });
  }
});

router.delete('/schedules/:scheduleId', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const scheduleId = Number(req.params.scheduleId);
    const [sched] = await db
      .select()
      .from(assessmentSchedules)
      .where(eq(assessmentSchedules.id, scheduleId))
      .limit(1);
    if (!sched) {
      res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
      return;
    }
    const [a] = await db
      .select()
      .from(assessments)
      .where(eq(assessments.id, sched.assessmentId))
      .limit(1);
    if (!a || !canManageAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }
    await db.delete(assessmentSchedules).where(eq(assessmentSchedules.id, scheduleId));
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete schedule error:', err);
    res.status(500).json({ error: 'Gagal menghapus jadwal.' });
  }
});

// --- LIVE MONITORING & PROCTORING ---
router.get('/:id/monitoring', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [a] = await db
      .select({
        id: assessments.id,
        title: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        gradeLevel: assessments.gradeLevel,
        teacherId: assessments.teacherId,
        durationMinutes: assessments.durationMinutes,
        token: assessments.token,
        requireToken: assessments.requireToken,
        maxAttempts: assessments.maxAttempts,
        status: assessments.status,
        questionCount: assessments.questionCount,
        startTime: assessments.startTime,
        endTime: assessments.endTime,
        subjectName: subjects.name,
      })
      .from(assessments)
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .where(eq(assessments.id, id))
      .limit(1);

    if (!a) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }
    if (!canViewAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const parts = await db
      .select({
        participantId: assessmentParticipants.id,
        studentId: assessmentParticipants.studentId,
        studentName: students.fullName,
        nis: students.nis,
        nisn: students.nisn,
        gender: students.gender,
        classId: students.classId,
        className: classes.name,
        username: users.username,
        status: assessmentParticipants.status,
        roomName: assessmentParticipants.roomName,
        sessionName: assessmentParticipants.sessionName,
        extraAttempts: assessmentParticipants.extraAttempts,
        attendanceStatus: assessmentParticipants.attendanceStatus,
      })
      .from(assessmentParticipants)
      .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(eq(assessmentParticipants.assessmentId, id))
      .orderBy(asc(classes.name), asc(students.fullName));

    const sessions = await db
      .select()
      .from(assessmentSessions)
      .where(eq(assessmentSessions.assessmentId, id))
      .orderBy(desc(assessmentSessions.attemptNumber));

    const latestSessionByStudent = new Map<number, (typeof sessions)[number]>();
    const attemptsCountByStudent = new Map<number, number>();
    for (const s of sessions) {
      attemptsCountByStudent.set(s.studentId, (attemptsCountByStudent.get(s.studentId) || 0) + 1);
      if (!latestSessionByStudent.has(s.studentId)) {
        latestSessionByStudent.set(s.studentId, s);
      }
    }

    const ansCounts = await db
      .select({
        sessionId: studentAnswers.sessionId,
        answered: sql<number>`count(*) filter (where ${studentAnswers.answerPayload} is not null and ${studentAnswers.answerPayload}::text not in ('""','[]','{}','null'))::int`,
      })
      .from(studentAnswers)
      .where(eq(studentAnswers.assessmentId, id))
      .groupBy(studentAnswers.sessionId);
    const ansMap = new Map(ansCounts.map((c) => [c.sessionId, c.answered]));

    const results = await db
      .select()
      .from(assessmentResults)
      .where(eq(assessmentResults.assessmentId, id));
    const resMap = new Map(results.map((r) => [r.sessionId, r]));

    const rows = parts.map((p) => {
      const sess = latestSessionByStudent.get(p.studentId);
      const resRow = sess ? resMap.get(sess.id) : undefined;
      return {
        ...p,
        sessionId: sess?.id || null,
        attemptNumber: sess?.attemptNumber || 0,
        totalAttemptsUsed: attemptsCountByStudent.get(p.studentId) || 0,
        sessionStatus: sess?.status || 'not_started',
        startedAt: sess?.startedAt || null,
        lastSavedAt: sess?.lastSavedAt || null,
        submittedAt: sess?.submittedAt || null,
        expiresAt: sess?.expiresAt || null,
        tabSwitchCount: sess?.tabSwitchCount || 0,
        answeredCount: sess ? ansMap.get(sess.id) || 0 : 0,
        finalScore: resRow?.finalScore ?? null,
        resultStatus: resRow?.status ?? null,
      };
    });

    res.json({
      assessment: a,
      summary: {
        total: rows.length,
        notStarted: rows.filter((r) => r.status === 'not_started' || r.status === 'reset').length,
        inProgress: rows.filter((r) => r.status === 'in_progress').length,
        submitted: rows.filter((r) => r.status === 'submitted').length,
      },
      participants: rows,
    });
  } catch (err) {
    console.error('Monitoring error:', err);
    res.status(500).json({ error: 'Gagal memuat data monitoring pelaksanaan.' });
  }
});

// Update attendance status
router.patch('/:id/participants/:studentId/attendance', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const studentId = Number(req.params.studentId);
    const [a] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!a || !canManageAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }
    const { attendanceStatus, roomName, sessionName } = z
      .object({
        attendanceStatus: z.enum(['belum_hadir', 'hadir', 'izin', 'sakit', 'alpa']).optional(),
        roomName: z.string().max(80).optional(),
        sessionName: z.string().max(80).optional(),
      })
      .parse(req.body);

    await db
      .update(assessmentParticipants)
      .set({
        ...(attendanceStatus ? { attendanceStatus } : {}),
        ...(roomName !== undefined ? { roomName } : {}),
        ...(sessionName !== undefined ? { sessionName } : {}),
      })
      .where(
        and(
          eq(assessmentParticipants.assessmentId, id),
          eq(assessmentParticipants.studentId, studentId)
        )
      );
    res.json({ ok: true });
  } catch (err) {
    console.error('Attendance update error:', err);
    res.status(400).json({ error: 'Gagal memperbarui kehadiran.' });
  }
});

// Grant re-access / reset session after disruption
router.post('/:id/participants/:studentId/reset', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const studentId = Number(req.params.studentId);
    const mode = req.body.mode === 'resume_extend' ? 'resume_extend' : 'new_attempt';
    const extraMinutes = Number(req.body.extraMinutes || 15);

    const [a] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!a || !canManageAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const [latestSess] = await db
      .select()
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.assessmentId, id),
          eq(assessmentSessions.studentId, studentId)
        )
      )
      .orderBy(desc(assessmentSessions.attemptNumber))
      .limit(1);

    if (mode === 'resume_extend' && latestSess) {
      const newExpiry = new Date(
        Math.max(Date.now(), latestSess.expiresAt.getTime()) + extraMinutes * 60 * 1000
      );
      await db
        .update(assessmentSessions)
        .set({
          status: 'in_progress',
          submittedAt: null,
          expiresAt: newExpiry,
        })
        .where(eq(assessmentSessions.id, latestSess.id));
      await db
        .update(assessmentParticipants)
        .set({ status: 'in_progress' })
        .where(
          and(
            eq(assessmentParticipants.assessmentId, id),
            eq(assessmentParticipants.studentId, studentId)
          )
        );
    } else {
      // Allow a brand-new attempt
      if (latestSess && latestSess.status === 'in_progress') {
        await db
          .update(assessmentSessions)
          .set({ status: 'reset' })
          .where(eq(assessmentSessions.id, latestSess.id));
      }
      await db
        .update(assessmentParticipants)
        .set({
          status: 'reset',
          extraAttempts: sql`${assessmentParticipants.extraAttempts} + 1`,
        })
        .where(
          and(
            eq(assessmentParticipants.assessmentId, id),
            eq(assessmentParticipants.studentId, studentId)
          )
        );
    }

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Memberikan akses ulang CBT (${mode}) untuk siswa #${studentId} pada "${a.title}"`,
      module: 'execution',
      entityType: 'assessment',
      entityId: id,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Reset session error:', err);
    res.status(500).json({ error: 'Gagal memberikan akses ulang.' });
  }
});

// Force submit an in-progress student session
router.post('/:id/participants/:studentId/force-submit', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const studentId = Number(req.params.studentId);
    const [a] = await db.select().from(assessments).where(eq(assessments.id, id)).limit(1);
    if (!a || !canManageAssessment(req.authUser, a)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const [sess] = await db
      .select()
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.assessmentId, id),
          eq(assessmentSessions.studentId, studentId),
          eq(assessmentSessions.status, 'in_progress')
        )
      )
      .orderBy(desc(assessmentSessions.attemptNumber))
      .limit(1);

    if (!sess) {
      res.status(404).json({ error: 'Tidak ada sesi aktif untuk peserta ini.' });
      return;
    }

    const now = new Date();
    await db
      .update(assessmentSessions)
      .set({
        status: 'auto_submitted',
        submittedAt: now,
        elapsedSeconds: Math.max(
          0,
          Math.floor((now.getTime() - sess.startedAt.getTime()) / 1000)
        ),
      })
      .where(eq(assessmentSessions.id, sess.id));

    await db
      .update(assessmentParticipants)
      .set({ status: 'submitted' })
      .where(
        and(
          eq(assessmentParticipants.assessmentId, id),
          eq(assessmentParticipants.studentId, studentId)
        )
      );

    const result = await gradeAndCalculateSession(sess.id);
    await recalculateItemAnalysis(id);

    res.json({ ok: true, result });
  } catch (err) {
    console.error('Force submit error:', err);
    res.status(500).json({ error: 'Gagal menyelesaikan sesi peserta.' });
  }
});

export default router;
