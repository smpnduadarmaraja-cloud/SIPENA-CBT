import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  activityLogs,
  applicationSettings,
  assessmentBlueprints,
  assessmentParticipants,
  assessmentQuestions,
  assessmentResults,
  assessments,
  assessmentSchedules,
  assessmentSessions,
  classes,
  itemAnalysis,
  learningObjectives,
  questionBanks,
  questionOptions,
  questions,
  schools,
  scoringRubrics,
  semesters,
  studentAnswers,
  students,
  subjects,
  teachers,
  users,
} from '../../db/schema.ts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  canAccessAllAssessments,
  getClientIp,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { gradeAndCalculateSession, recalculateItemAnalysis } from '../grading.ts';
import { logActivity } from '../security.ts';
import { createExcelBuffer } from '../excel.ts';

const router = Router();
router.use(requireAuth);

// --- 1. ROLE-BASED LIVE DASHBOARDS (STRICTLY FROM REAL DATABASE) ---
router.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;

    const [activeYear] = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isActive, true))
      .limit(1);
    const [activeSemester] = await db
      .select()
      .from(semesters)
      .where(eq(semesters.isActive, true))
      .limit(1);

    if (user.role === 'peserta_didik') {
      const studentId = user.studentProfile?.id;
      const myParts = studentId
        ? await db
            .select({
              participantStatus: assessmentParticipants.status,
              assessmentId: assessments.id,
              title: assessments.title,
              category: assessments.category,
              subType: assessments.subType,
              subjectName: subjects.name,
              durationMinutes: assessments.durationMinutes,
              startTime: assessments.startTime,
              endTime: assessments.endTime,
              status: assessments.status,
              showScoreToStudent: assessments.showScoreToStudent,
            })
            .from(assessmentParticipants)
            .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
            .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
            .where(
              and(
                eq(assessmentParticipants.studentId, studentId),
                inArray(assessments.status, ['published', 'ongoing', 'completed'])
              )
            )
            .orderBy(desc(assessments.startTime), desc(assessments.id))
        : [];

      const myPublishedResults = studentId
        ? await db
            .select({
              finalScore: assessmentResults.finalScore,
              isPassed: assessmentResults.isPassed,
              title: assessments.title,
              subjectName: subjects.name,
              calculatedAt: assessmentResults.calculatedAt,
            })
            .from(assessmentResults)
            .innerJoin(assessments, eq(assessmentResults.assessmentId, assessments.id))
            .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
            .where(
              and(
                eq(assessmentResults.studentId, studentId),
                eq(assessments.showScoreToStudent, true)
              )
            )
            .orderBy(desc(assessmentResults.calculatedAt))
            .limit(8)
        : [];

      const avgScore =
        myPublishedResults.length > 0
          ? Number(
              (
                myPublishedResults.reduce((s, r) => s + r.finalScore, 0) /
                myPublishedResults.length
              ).toFixed(1)
            )
          : null;

      res.json({
        role: 'peserta_didik',
        activeYear: activeYear?.name || null,
        activeSemester: activeSemester?.name || null,
        kpis: {
          available: myParts.filter(
            (p) => p.participantStatus !== 'submitted' && p.status !== 'completed'
          ).length,
          inProgress: myParts.filter((p) => p.participantStatus === 'in_progress').length,
          completed: myParts.filter((p) => p.participantStatus === 'submitted').length,
          averageScore: avgScore,
        },
        upcomingAssessments: myParts.slice(0, 6),
        recentResults: myPublishedResults,
      });
      return;
    }

    // Super Admin, Wakasek Kurikulum, and Guru live database counts
    const isSchoolWide = canAccessAllAssessments(user);

    const [
      teacherCountRow,
      studentCountRow,
      classCountRow,
      subjectCountRow,
      bankCountRow,
      questionCountRow,
      allAssessments,
      allClasses,
    ] = await Promise.all([
      db.select({ c: sql<number>`count(*)::int` }).from(teachers),
      db.select({ c: sql<number>`count(*)::int` }).from(students),
      db.select({ c: sql<number>`count(*)::int` }).from(classes),
      db.select({ c: sql<number>`count(*)::int` }).from(subjects),
      db
        .select({ c: sql<number>`count(*)::int` })
        .from(questionBanks)
        .where(isSchoolWide ? undefined : eq(questionBanks.ownerId, user.id)),
      db
        .select({ c: sql<number>`count(*)::int` })
        .from(questions)
        .where(isSchoolWide ? undefined : eq(questions.createdBy, user.id)),
      db
        .select({
          id: assessments.id,
          title: assessments.title,
          category: assessments.category,
          subType: assessments.subType,
          gradeLevel: assessments.gradeLevel,
          subjectId: assessments.subjectId,
          subjectName: subjects.name,
          teacherId: assessments.teacherId,
          teacherName: users.fullName,
          status: assessments.status,
          targetClassIds: assessments.targetClassIds,
          targetMode: assessments.targetMode,
          startTime: assessments.startTime,
          endTime: assessments.endTime,
          createdAt: assessments.createdAt,
        })
        .from(assessments)
        .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
        .innerJoin(users, eq(assessments.teacherId, users.id))
        .where(isSchoolWide ? undefined : eq(assessments.teacherId, user.id))
        .orderBy(desc(assessments.createdAt)),
      db.select().from(classes).orderBy(asc(classes.gradeLevel), asc(classes.name)),
    ]);

    const formatifCount = allAssessments.filter((a) => a.category === 'formatif').length;
    const sumatifCount = allAssessments.filter((a) => a.category === 'sumatif').length;
    const ongoingCount = allAssessments.filter(
      (a) => a.status === 'ongoing' || a.status === 'published'
    ).length;
    const completedCount = allAssessments.filter((a) => a.status === 'completed').length;
    const pendingApprovalCount = allAssessments.filter(
      (a) => a.status === 'pending_approval'
    ).length;
    const activeTeachersSet = new Set(allAssessments.map((a) => a.teacherId));

    // Pending essay grading count
    const aIds = allAssessments.map((a) => a.id);
    let pendingEssayCount = 0;
    let totalSubmittedParticipants = 0;
    if (aIds.length > 0) {
      const [gRow] = await db
        .select({
          pending: sql<number>`coalesce(sum(${assessmentResults.manualPendingCount}),0)::int`,
          submitted: sql<number>`count(*)::int`,
        })
        .from(assessmentResults)
        .where(inArray(assessmentResults.assessmentId, aIds));
      pendingEssayCount = gRow?.pending || 0;
      totalSubmittedParticipants = gRow?.submitted || 0;
    }

    // Recap per subject
    const bySubjectMap = new Map<
      string,
      { subjectName: string; total: number; formatif: number; sumatif: number; completed: number }
    >();
    for (const a of allAssessments) {
      const entry = bySubjectMap.get(a.subjectName) || {
        subjectName: a.subjectName,
        total: 0,
        formatif: 0,
        sumatif: 0,
        completed: 0,
      };
      entry.total++;
      if (a.category === 'formatif') entry.formatif++;
      else entry.sumatif++;
      if (a.status === 'completed') entry.completed++;
      bySubjectMap.set(a.subjectName, entry);
    }

    // Recap per class
    const byClass = allClasses.map((c) => {
      const matched = allAssessments.filter(
        (a) =>
          (a.targetMode === 'grade' && a.gradeLevel === c.gradeLevel) ||
          (a.targetClassIds || []).includes(c.id)
      );
      return {
        classId: c.id,
        className: c.name,
        gradeLevel: c.gradeLevel,
        total: matched.length,
        formatif: matched.filter((a) => a.category === 'formatif').length,
        sumatif: matched.filter((a) => a.category === 'sumatif').length,
      };
    });

    // Monthly trend of assessment creation/execution
    const monthMap = new Map<string, { month: string; formatif: number; sumatif: number; total: number }>();
    for (const a of allAssessments) {
      const d = a.startTime || a.createdAt;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
      const cur = monthMap.get(key) || { month: label, formatif: 0, sumatif: 0, total: 0 };
      cur.total++;
      if (a.category === 'formatif') cur.formatif++;
      else cur.sumatif++;
      monthMap.set(key, cur);
    }
    const trend = Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);

    const notYetExecuted = allAssessments
      .filter((a) => ['draft', 'pending_approval', 'approved', 'returned'].includes(a.status))
      .slice(0, 10);

    res.json({
      role: user.role,
      activeYear: activeYear?.name || null,
      activeSemester: activeSemester?.name || null,
      kpis: {
        teachers: teacherCountRow[0]?.c || 0,
        students: studentCountRow[0]?.c || 0,
        classes: classCountRow[0]?.c || 0,
        subjects: subjectCountRow[0]?.c || 0,
        questionBanks: bankCountRow[0]?.c || 0,
        questions: questionCountRow[0]?.c || 0,
        totalAssessments: allAssessments.length,
        formatifCount,
        sumatifCount,
        ongoingCount,
        completedCount,
        pendingApprovalCount,
        teachersWithAssessments: activeTeachersSet.size,
        pendingEssayCount,
        totalSubmittedParticipants,
      },
      bySubject: Array.from(bySubjectMap.values()).sort((a, b) => b.total - a.total),
      byClass,
      trend,
      recentAssessments: allAssessments.slice(0, 10),
      notYetExecuted,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Gagal memuat data dashboard.' });
  }
});

// --- 2. MANUAL & AUTO GRADING (PEMERIKSAAN JAWABAN) ---
router.get('/grading/:assessmentId/sessions', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const assessmentId = Number(req.params.assessmentId);
    const [a] = await db.select().from(assessments).where(eq(assessments.id, assessmentId)).limit(1);
    if (!a) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }
    if (!canAccessAllAssessments(req.authUser!) && a.teacherId !== req.authUser!.id) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const rows = await db
      .select({
        sessionId: assessmentSessions.id,
        attemptNumber: assessmentSessions.attemptNumber,
        submittedAt: assessmentSessions.submittedAt,
        sessionStatus: assessmentSessions.status,
        studentId: students.id,
        studentName: students.fullName,
        nis: students.nis,
        className: classes.name,
        resultId: assessmentResults.id,
        totalQuestions: assessmentResults.totalQuestions,
        answeredCount: assessmentResults.answeredCount,
        correctCount: assessmentResults.correctCount,
        wrongCount: assessmentResults.wrongCount,
        manualPendingCount: assessmentResults.manualPendingCount,
        finalScore: assessmentResults.finalScore,
        achievementPct: assessmentResults.achievementPct,
        isPassed: assessmentResults.isPassed,
        resultStatus: assessmentResults.status,
      })
      .from(assessmentSessions)
      .innerJoin(students, eq(assessmentSessions.studentId, students.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .leftJoin(assessmentResults, eq(assessmentResults.sessionId, assessmentSessions.id))
      .where(
        and(
          eq(assessmentSessions.assessmentId, assessmentId),
          inArray(assessmentSessions.status, ['submitted', 'auto_submitted'])
        )
      )
      .orderBy(asc(classes.name), asc(students.fullName), desc(assessmentSessions.attemptNumber));

    res.json({ assessment: a, sessions: rows });
  } catch (err) {
    console.error('Grading sessions error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar lembar jawaban.' });
  }
});

router.get('/grading/session/:sessionId', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const [sess] = await db
      .select()
      .from(assessmentSessions)
      .where(eq(assessmentSessions.id, sessionId))
      .limit(1);
    if (!sess) {
      res.status(404).json({ error: 'Sesi tidak ditemukan.' });
      return;
    }
    const [a] = await db.select().from(assessments).where(eq(assessments.id, sess.assessmentId)).limit(1);
    if (!a || (!canAccessAllAssessments(req.authUser!) && a.teacherId !== req.authUser!.id)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const [student] = await db
      .select({
        id: students.id,
        fullName: students.fullName,
        nis: students.nis,
        nisn: students.nisn,
        className: classes.name,
      })
      .from(students)
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(eq(students.id, sess.studentId))
      .limit(1);

    const qIds = sess.questionOrder;
    const [qRows, optRows, rubricRows, ansRows, aqRows, resRow] = await Promise.all([
      qIds.length ? db.select().from(questions).where(inArray(questions.id, qIds)) : [],
      qIds.length
        ? db
            .select()
            .from(questionOptions)
            .where(inArray(questionOptions.questionId, qIds))
            .orderBy(asc(questionOptions.sortOrder))
        : [],
      qIds.length
        ? db
            .select()
            .from(scoringRubrics)
            .where(inArray(scoringRubrics.questionId, qIds))
            .orderBy(asc(scoringRubrics.sortOrder))
        : [],
      db.select().from(studentAnswers).where(eq(studentAnswers.sessionId, sessionId)),
      db.select().from(assessmentQuestions).where(eq(assessmentQuestions.assessmentId, a.id)),
      db.select().from(assessmentResults).where(eq(assessmentResults.sessionId, sessionId)).limit(1),
    ]);

    const qMap = new Map(qRows.map((q) => [q.id, q]));
    const ansMap = new Map(ansRows.map((x) => [x.questionId, x]));
    const wMap = new Map(aqRows.map((x) => [x.questionId, x.weight]));

    const items = qIds
      .map((qid, idx) => {
        const q = qMap.get(qid);
        if (!q) return null;
        const ans = ansMap.get(qid);
        return {
          number: idx + 1,
          questionId: q.id,
          questionType: q.questionType,
          prompt: q.prompt,
          chapter: q.chapter,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          maxScore: wMap.get(q.id) ?? q.weight ?? 1,
          options: optRows.filter((o) => o.questionId === q.id),
          rubrics: rubricRows.filter((r) => r.questionId === q.id),
          answerId: ans?.id || null,
          answerPayload: ans?.answerPayload ?? null,
          isCorrect: ans?.isCorrect ?? null,
          autoScore: ans?.autoScore ?? null,
          manualScore: ans?.manualScore ?? null,
          finalScore: ans?.finalScore ?? null,
          graderNote: ans?.graderNote || '',
          gradedAt: ans?.gradedAt || null,
        };
      })
      .filter(Boolean);

    res.json({
      assessment: a,
      session: sess,
      student,
      result: resRow[0] || null,
      items,
    });
  } catch (err) {
    console.error('Grading detail error:', err);
    res.status(500).json({ error: 'Gagal memuat detail lembar jawaban.' });
  }
});

router.post('/grading/session/:sessionId/score', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const [sess] = await db
      .select()
      .from(assessmentSessions)
      .where(eq(assessmentSessions.id, sessionId))
      .limit(1);
    if (!sess) {
      res.status(404).json({ error: 'Sesi tidak ditemukan.' });
      return;
    }
    const [a] = await db.select().from(assessments).where(eq(assessments.id, sess.assessmentId)).limit(1);
    if (!a || (!canAccessAllAssessments(req.authUser!) && a.teacherId !== req.authUser!.id)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const scores = z
      .array(
        z.object({
          questionId: z.number().int(),
          manualScore: z.number().min(0).max(1000),
          graderNote: z.string().max(2000).optional().default(''),
        })
      )
      .parse(req.body.scores);

    const now = new Date();
    for (const s of scores) {
      await db
        .insert(studentAnswers)
        .values({
          sessionId,
          assessmentId: a.id,
          studentId: sess.studentId,
          questionId: s.questionId,
          answerPayload: null,
          manualScore: s.manualScore,
          finalScore: s.manualScore,
          graderNote: s.graderNote,
          gradedBy: req.authUser!.id,
          gradedAt: now,
        })
        .onConflictDoUpdate({
          target: [studentAnswers.sessionId, studentAnswers.questionId],
          set: {
            manualScore: s.manualScore,
            finalScore: s.manualScore,
            graderNote: s.graderNote,
            gradedBy: req.authUser!.id,
            gradedAt: now,
          },
        });
    }

    const updatedResult = await gradeAndCalculateSession(sessionId);
    await recalculateItemAnalysis(a.id);

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: `Menyimpan hasil koreksi manual sesi #${sessionId} (${a.title})`,
      module: 'grading',
      entityType: 'assessment_session',
      entityId: sessionId,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, result: updatedResult });
  } catch (err) {
    console.error('Save manual score error:', err);
    res.status(400).json({ error: 'Gagal menyimpan skor pemeriksaan.' });
  }
});

router.post('/grading/:assessmentId/recalculate', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const assessmentId = Number(req.params.assessmentId);
    const [a] = await db.select().from(assessments).where(eq(assessments.id, assessmentId)).limit(1);
    if (!a || (!canAccessAllAssessments(req.authUser!) && a.teacherId !== req.authUser!.id)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const sessRows = await db
      .select({ id: assessmentSessions.id })
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.assessmentId, assessmentId),
          inArray(assessmentSessions.status, ['submitted', 'auto_submitted'])
        )
      );

    for (const s of sessRows) {
      await gradeAndCalculateSession(s.id);
    }
    await recalculateItemAnalysis(assessmentId);

    res.json({ ok: true, recalculated: sessRows.length });
  } catch (err) {
    console.error('Recalculate error:', err);
    res.status(500).json({ error: 'Gagal menghitung ulang nilai.' });
  }
});

// --- 3. RESULTS EXPLORER (HASIL ASESMEN) ---
router.get('/results', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const assessmentId = req.query.assessmentId ? Number(req.query.assessmentId) : null;
    const classId = req.query.classId ? Number(req.query.classId) : null;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const category = typeof req.query.category === 'string' ? req.query.category : null;
    const academicYearId = req.query.academicYearId ? Number(req.query.academicYearId) : null;
    const semesterId = req.query.semesterId ? Number(req.query.semesterId) : null;

    const rows = await db
      .select({
        id: assessmentResults.id,
        sessionId: assessmentResults.sessionId,
        assessmentId: assessmentResults.assessmentId,
        assessmentTitle: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        gradeLevel: assessments.gradeLevel,
        teacherId: assessments.teacherId,
        teacherName: users.fullName,
        subjectId: assessments.subjectId,
        subjectName: subjects.name,
        academicYearId: assessments.academicYearId,
        academicYearName: academicYears.name,
        semesterId: assessments.semesterId,
        semesterName: semesters.name,
        passingScore: assessments.passingScore,
        showScoreToStudent: assessments.showScoreToStudent,
        studentId: students.id,
        studentName: students.fullName,
        nis: students.nis,
        nisn: students.nisn,
        classId: assessmentResults.classId,
        className: classes.name,
        totalQuestions: assessmentResults.totalQuestions,
        answeredCount: assessmentResults.answeredCount,
        unansweredCount: assessmentResults.unansweredCount,
        correctCount: assessmentResults.correctCount,
        wrongCount: assessmentResults.wrongCount,
        manualPendingCount: assessmentResults.manualPendingCount,
        rawScore: assessmentResults.rawScore,
        maxPossibleScore: assessmentResults.maxPossibleScore,
        finalScore: assessmentResults.finalScore,
        achievementPct: assessmentResults.achievementPct,
        isPassed: assessmentResults.isPassed,
        status: assessmentResults.status,
        calculatedAt: assessmentResults.calculatedAt,
        submittedAt: assessmentSessions.submittedAt,
        attemptNumber: assessmentSessions.attemptNumber,
      })
      .from(assessmentResults)
      .innerJoin(assessments, eq(assessmentResults.assessmentId, assessments.id))
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .innerJoin(students, eq(assessmentResults.studentId, students.id))
      .innerJoin(assessmentSessions, eq(assessmentResults.sessionId, assessmentSessions.id))
      .leftJoin(classes, eq(assessmentResults.classId, classes.id))
      .leftJoin(academicYears, eq(assessments.academicYearId, academicYears.id))
      .leftJoin(semesters, eq(assessments.semesterId, semesters.id))
      .where(canAccessAllAssessments(user) ? undefined : eq(assessments.teacherId, user.id))
      .orderBy(desc(assessmentSessions.submittedAt));

    const filtered = rows.filter((r) => {
      if (assessmentId && r.assessmentId !== assessmentId) return false;
      if (classId && r.classId !== classId) return false;
      if (subjectId && r.subjectId !== subjectId) return false;
      if (category && category !== 'all' && r.category !== category) return false;
      if (academicYearId && r.academicYearId !== academicYearId) return false;
      if (semesterId && r.semesterId !== semesterId) return false;
      return true;
    });

    res.json(filtered);
  } catch (err) {
    console.error('Results explorer error:', err);
    res.status(500).json({ error: 'Gagal memuat hasil asesmen.' });
  }
});

// --- 4. DEEP ASSESSMENT ANALYTICS (Individu, Kelas, Butir Soal, Ketercapaian TP) ---
router.get('/analysis/:assessmentId', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const assessmentId = Number(req.params.assessmentId);
    const classIdFilter = req.query.classId ? Number(req.query.classId) : null;
    const customKkm = req.query.kkm ? Number(req.query.kkm) : null;

    const [a] = await db
      .select({
        id: assessments.id,
        title: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        gradeLevel: assessments.gradeLevel,
        teacherId: assessments.teacherId,
        teacherName: users.fullName,
        subjectName: subjects.name,
        passingScore: assessments.passingScore,
        maxScore: assessments.maxScore,
        academicYearName: academicYears.name,
        semesterName: semesters.name,
      })
      .from(assessments)
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .leftJoin(academicYears, eq(assessments.academicYearId, academicYears.id))
      .leftJoin(semesters, eq(assessments.semesterId, semesters.id))
      .where(eq(assessments.id, assessmentId))
      .limit(1);

    if (!a) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }
    if (!canAccessAllAssessments(req.authUser!) && a.teacherId !== req.authUser!.id) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const kkm = customKkm !== null && !Number.isNaN(customKkm) ? customKkm : a.passingScore;

    const allResults = await db
      .select({
        sessionId: assessmentResults.sessionId,
        studentId: assessmentResults.studentId,
        studentName: students.fullName,
        nis: students.nis,
        classId: assessmentResults.classId,
        className: classes.name,
        totalQuestions: assessmentResults.totalQuestions,
        answeredCount: assessmentResults.answeredCount,
        unansweredCount: assessmentResults.unansweredCount,
        correctCount: assessmentResults.correctCount,
        wrongCount: assessmentResults.wrongCount,
        finalScore: assessmentResults.finalScore,
        achievementPct: assessmentResults.achievementPct,
        calculatedAt: assessmentResults.calculatedAt,
      })
      .from(assessmentResults)
      .innerJoin(students, eq(assessmentResults.studentId, students.id))
      .leftJoin(classes, eq(assessmentResults.classId, classes.id))
      .where(eq(assessmentResults.assessmentId, assessmentId));

    // Latest result per student
    const latestMap = new Map<number, (typeof allResults)[number]>();
    for (const r of allResults) {
      if (classIdFilter && r.classId !== classIdFilter) continue;
      const prev = latestMap.get(r.studentId);
      if (!prev || r.calculatedAt > prev.calculatedAt) {
        latestMap.set(r.studentId, r);
      }
    }
    const studentResults = Array.from(latestMap.values()).sort(
      (x, y) => y.finalScore - x.finalScore
    );

    const scores = studentResults.map((r) => r.finalScore).sort((x, y) => x - y);
    const n = scores.length;
    const highest = n > 0 ? scores[n - 1] : 0;
    const lowest = n > 0 ? scores[0] : 0;
    const average = n > 0 ? Number((scores.reduce((s, v) => s + v, 0) / n).toFixed(2)) : 0;
    const median =
      n === 0
        ? 0
        : n % 2 === 1
          ? scores[Math.floor(n / 2)]
          : Number(((scores[n / 2 - 1] + scores[n / 2]) / 2).toFixed(2));
    const passedCount = studentResults.filter((r) => r.finalScore >= kkm).length;
    const passPct = n > 0 ? Number(((passedCount / n) * 100).toFixed(1)) : 0;

    // Score distribution buckets
    const buckets = [
      { range: '0-20', min: 0, max: 20, count: 0 },
      { range: '21-40', min: 21, max: 40, count: 0 },
      { range: '41-60', min: 41, max: 60, count: 0 },
      { range: '61-74', min: 61, max: 74, count: 0 },
      { range: '75-85', min: 75, max: 85, count: 0 },
      { range: '86-100', min: 86, max: 1000, count: 0 },
    ];
    for (const s of scores) {
      const b = buckets.find((x) => s >= x.min && s <= x.max) || buckets[buckets.length - 1];
      b.count++;
    }

    // Class breakdown
    const classGroups = new Map<string, number[]>();
    for (const r of studentResults) {
      const label = r.className || 'Tanpa Kelas';
      const arr = classGroups.get(label) || [];
      arr.push(r.finalScore);
      classGroups.set(label, arr);
    }
    const perClass = Array.from(classGroups.entries()).map(([className, arr]) => ({
      className,
      count: arr.length,
      avg: Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2)),
      max: Math.max(...arr),
      min: Math.min(...arr),
      passed: arr.filter((v) => v >= kkm).length,
      passPct: Number(((arr.filter((v) => v >= kkm).length / arr.length) * 100).toFixed(1)),
    }));

    // Refresh item analysis table and join questions
    await recalculateItemAnalysis(assessmentId);
    const items = await db
      .select({
        questionId: itemAnalysis.questionId,
        sortOrder: assessmentQuestions.sortOrder,
        weight: assessmentQuestions.weight,
        prompt: questions.prompt,
        questionType: questions.questionType,
        chapter: questions.chapter,
        cognitiveLevel: questions.cognitiveLevel,
        declaredDifficulty: questions.difficulty,
        learningObjectiveId: questions.learningObjectiveId,
        loCode: learningObjectives.code,
        loDescription: learningObjectives.description,
        totalResponses: itemAnalysis.totalResponses,
        correctCount: itemAnalysis.correctCount,
        wrongCount: itemAnalysis.wrongCount,
        unansweredCount: itemAnalysis.unansweredCount,
        correctPct: itemAnalysis.correctPct,
        wrongPct: itemAnalysis.wrongPct,
        difficultyIndex: itemAnalysis.difficultyIndex,
        difficultyCategory: itemAnalysis.difficultyCategory,
        discriminationIndex: itemAnalysis.discriminationIndex,
        discriminationCategory: itemAnalysis.discriminationCategory,
        optionDistribution: itemAnalysis.optionDistribution,
        recommendation: itemAnalysis.recommendation,
      })
      .from(itemAnalysis)
      .innerJoin(questions, eq(itemAnalysis.questionId, questions.id))
      .innerJoin(
        assessmentQuestions,
        and(
          eq(assessmentQuestions.assessmentId, assessmentId),
          eq(assessmentQuestions.questionId, itemAnalysis.questionId)
        )
      )
      .leftJoin(learningObjectives, eq(questions.learningObjectiveId, learningObjectives.id))
      .where(eq(itemAnalysis.assessmentId, assessmentId))
      .orderBy(asc(assessmentQuestions.sortOrder));

    // Fetch answers for TP & Individual chapter mastery
    const sessIds = studentResults.map((r) => r.sessionId);
    const answers =
      sessIds.length > 0
        ? await db
            .select()
            .from(studentAnswers)
            .where(inArray(studentAnswers.sessionId, sessIds))
        : [];

    const itemByQ = new Map(items.map((it) => [it.questionId, it]));

    // Learning Objectives (TP) attainment
    const tpMap = new Map<
      string,
      {
        code: string;
        description: string;
        chapter: string;
        questionCount: number;
        totalScoreEarned: number;
        totalScoreMax: number;
        studentPassCount: number;
      }
    >();

    for (const it of items) {
      if (!it.learningObjectiveId || !it.loCode) continue;
      const key = String(it.learningObjectiveId);
      const cur = tpMap.get(key) || {
        code: it.loCode,
        description: it.loDescription || '',
        chapter: it.chapter || '',
        questionCount: 0,
        totalScoreEarned: 0,
        totalScoreMax: 0,
        studentPassCount: 0,
      };
      cur.questionCount++;
      tpMap.set(key, cur);
    }

    for (const [loKey, entry] of tpMap.entries()) {
      const loId = Number(loKey);
      const loQIds = items.filter((i) => i.learningObjectiveId === loId).map((i) => i.questionId);
      for (const sr of studentResults) {
        let sEarned = 0;
        let sMax = 0;
        for (const qid of loQIds) {
          const aRow = answers.find((x) => x.sessionId === sr.sessionId && x.questionId === qid);
          const qMax = itemByQ.get(qid)?.weight || 1;
          sMax += qMax;
          sEarned += aRow?.finalScore ?? 0;
        }
        entry.totalScoreEarned += sEarned;
        entry.totalScoreMax += sMax;
        if (sMax > 0 && (sEarned / sMax) * 100 >= kkm) {
          entry.studentPassCount++;
        }
      }
    }

    const learningObjectiveAnalysis = Array.from(tpMap.values()).map((tp) => {
      const avgPct =
        tp.totalScoreMax > 0
          ? Number(((tp.totalScoreEarned / tp.totalScoreMax) * 100).toFixed(1))
          : 0;
      const masteryPct =
        n > 0 ? Number(((tp.studentPassCount / n) * 100).toFixed(1)) : 0;
      return {
        ...tp,
        avgPct,
        masteryPct,
        status:
          n === 0
            ? 'Belum ada data'
            : avgPct >= kkm
              ? 'Tercapai'
              : avgPct >= kkm - 15
                ? 'Perlu Penguatan'
                : 'Perlu Remedial Klasikal',
      };
    });

    // Individual analysis with chapter mastery & follow-up recommendation
    const individuals = studentResults.map((sr) => {
      const sAnswers = answers.filter((x) => x.sessionId === sr.sessionId);
      const chapMap = new Map<string, { earned: number; max: number; correct: number; total: number }>();
      for (const it of items) {
        const ch = it.chapter || 'Umum';
        const c = chapMap.get(ch) || { earned: 0, max: 0, correct: 0, total: 0 };
        const aRow = sAnswers.find((x) => x.questionId === it.questionId);
        c.total++;
        c.max += it.weight || 1;
        c.earned += aRow?.finalScore ?? 0;
        if (aRow?.isCorrect) c.correct++;
        chapMap.set(ch, c);
      }
      const chapters = Array.from(chapMap.entries()).map(([chapter, val]) => ({
        chapter,
        pct: val.max > 0 ? Number(((val.earned / val.max) * 100).toFixed(1)) : 0,
        correct: val.correct,
        total: val.total,
      }));
      const weakChapters = chapters.filter((c) => c.pct < kkm).map((c) => c.chapter);
      let followUp = 'Pengayaan materi lanjutan dan soal HOTS.';
      if (sr.finalScore < kkm - 20) {
        followUp =
          weakChapters.length > 0
            ? `Bimbingan remedial intensif pada materi: ${weakChapters.join(', ')}.`
            : 'Bimbingan remedial intensif dan mengulang konsep dasar.';
      } else if (sr.finalScore < kkm) {
        followUp =
          weakChapters.length > 0
            ? `Latihan terarah dan penguatan pada materi: ${weakChapters.join(', ')}.`
            : 'Latihan penguatan dan evaluasi ulang singkat.';
      } else if (weakChapters.length > 0) {
        followUp = `Sudah tuntas keseluruhan; lakukan penguatan ringan pada: ${weakChapters.join(', ')}.`;
      }

      return {
        ...sr,
        isPassed: sr.finalScore >= kkm,
        chapters,
        weakChapters,
        followUp,
      };
    });

    res.json({
      assessment: a,
      kkm,
      classSummary: {
        participantCount: n,
        highest,
        lowest,
        average,
        median,
        passedCount,
        failedCount: n - passedCount,
        passPct,
        distribution: buckets,
        perClass,
      },
      itemAnalysis: items,
      learningObjectiveAnalysis,
      individuals,
    });
  } catch (err) {
    console.error('Analysis error:', err);
    res.status(500).json({ error: 'Gagal menyusun analisis asesmen.' });
  }
});

// --- 5. ALL 11 OFFICIAL REPORTS (JSON PREVIEW + STYLED EXCEL DOWNLOAD) ---
async function buildReportData(
  reportType: string,
  user: NonNullable<AuthRequest['authUser']>,
  query: Record<string, string | undefined>
) {
  const isAll = canAccessAllAssessments(user);
  const assessmentId = query.assessmentId ? Number(query.assessmentId) : null;
  const classId = query.classId ? Number(query.classId) : null;
  const subjectId = query.subjectId ? Number(query.subjectId) : null;
  const teacherId = query.teacherId ? Number(query.teacherId) : null;
  const academicYearId = query.academicYearId ? Number(query.academicYearId) : null;
  const semesterId = query.semesterId ? Number(query.semesterId) : null;
  const category = query.category && query.category !== 'all' ? query.category : null;

  const [school] = await db.select().from(schools).limit(1);

  const loadAssessments = async (forcedCategory?: string) => {
    const rows = await db
      .select({
        id: assessments.id,
        title: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        gradeLevel: assessments.gradeLevel,
        subjectId: assessments.subjectId,
        subjectName: subjects.name,
        teacherId: assessments.teacherId,
        teacherName: users.fullName,
        academicYearId: assessments.academicYearId,
        academicYearName: academicYears.name,
        semesterId: assessments.semesterId,
        semesterName: semesters.name,
        questionCount: assessments.questionCount,
        durationMinutes: assessments.durationMinutes,
        passingScore: assessments.passingScore,
        startTime: assessments.startTime,
        status: assessments.status,
      })
      .from(assessments)
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .leftJoin(academicYears, eq(assessments.academicYearId, academicYears.id))
      .leftJoin(semesters, eq(assessments.semesterId, semesters.id))
      .where(isAll ? undefined : eq(assessments.teacherId, user.id))
      .orderBy(desc(assessments.createdAt));

    return rows.filter((r) => {
      if (assessmentId && r.id !== assessmentId) return false;
      if (subjectId && r.subjectId !== subjectId) return false;
      if (teacherId && r.teacherId !== teacherId) return false;
      if (academicYearId && r.academicYearId !== academicYearId) return false;
      if (semesterId && r.semesterId !== semesterId) return false;
      const cat = forcedCategory || category;
      if (cat && r.category !== cat) return false;
      return true;
    });
  };

  if (
    reportType === 'daftar_asesmen_guru' ||
    reportType === 'rekap_formatif' ||
    reportType === 'rekap_sumatif' ||
    reportType === 'laporan_pelaksanaan_sekolah'
  ) {
    const forcedCat =
      reportType === 'rekap_formatif'
        ? 'formatif'
        : reportType === 'rekap_sumatif'
          ? 'sumatif'
          : undefined;
    const list = await loadAssessments(forcedCat);
    const ids = list.map((a) => a.id);
    const stats =
      ids.length > 0
        ? await db
            .select({
              assessmentId: assessmentParticipants.assessmentId,
              total: sql<number>`count(*)::int`,
              done: sql<number>`count(*) filter (where ${assessmentParticipants.status} = 'submitted')::int`,
            })
            .from(assessmentParticipants)
            .where(inArray(assessmentParticipants.assessmentId, ids))
            .groupBy(assessmentParticipants.assessmentId)
        : [];
    const avgRows =
      ids.length > 0
        ? await db
            .select({
              assessmentId: assessmentResults.assessmentId,
              avg: sql<number>`round(avg(${assessmentResults.finalScore})::numeric, 2)::float`,
            })
            .from(assessmentResults)
            .where(inArray(assessmentResults.assessmentId, ids))
            .groupBy(assessmentResults.assessmentId)
        : [];
    const stMap = new Map(stats.map((s) => [s.assessmentId, s]));
    const avgMap = new Map(avgRows.map((a) => [a.assessmentId, a.avg]));

    const titleMap: Record<string, string> = {
      daftar_asesmen_guru: 'LAPORAN DAFTAR ASESMEN GURU',
      rekap_formatif: 'REKAPITULASI ASESMEN FORMATIF',
      rekap_sumatif: 'REKAPITULASI ASESMEN SUMATIF',
      laporan_pelaksanaan_sekolah: 'LAPORAN PELAKSANAAN ASESMEN SEKOLAH',
    };

    return {
      school,
      title: titleMap[reportType],
      headers: [
        'No',
        'Nama Asesmen',
        'Kategori',
        'Jenis',
        'Mata Pelajaran',
        'Tingkat',
        'Guru Pembuat',
        'Soal',
        'Durasi (m)',
        'Peserta',
        'Selesai',
        'Rata-Rata',
        'Status',
      ],
      rows: list.map((a, i) => [
        i + 1,
        a.title,
        a.category === 'formatif' ? 'Formatif' : 'Sumatif',
        a.subType,
        a.subjectName,
        a.gradeLevel,
        a.teacherName,
        a.questionCount,
        a.durationMinutes,
        stMap.get(a.id)?.total || 0,
        stMap.get(a.id)?.done || 0,
        avgMap.get(a.id) ?? '-',
        a.status,
      ]),
    };
  }

  if (reportType === 'daftar_peserta' || reportType === 'daftar_hadir') {
    const aList = await loadAssessments();
    const ids = aList.map((a) => a.id);
    const parts =
      ids.length > 0
        ? await db
            .select({
              assessmentTitle: assessments.title,
              subjectName: subjects.name,
              nis: students.nis,
              nisn: students.nisn,
              studentName: students.fullName,
              gender: students.gender,
              classId: students.classId,
              className: classes.name,
              username: users.username,
              roomName: assessmentParticipants.roomName,
              sessionName: assessmentParticipants.sessionName,
              status: assessmentParticipants.status,
              attendance: assessmentParticipants.attendanceStatus,
            })
            .from(assessmentParticipants)
            .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
            .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
            .innerJoin(students, eq(assessmentParticipants.studentId, students.id))
            .innerJoin(users, eq(students.userId, users.id))
            .leftJoin(classes, eq(students.classId, classes.id))
            .where(inArray(assessmentParticipants.assessmentId, ids))
            .orderBy(asc(classes.name), asc(students.fullName))
        : [];
    const filtered = parts.filter((p) => (!classId ? true : p.classId === classId));

    if (reportType === 'daftar_hadir') {
      return {
        school,
        title: 'DAFTAR HADIR PESERTA ASESMEN',
        headers: ['No', 'NIS', 'NISN', 'Nama Peserta Didik', 'L/P', 'Kelas', 'Asesmen', 'Ruang / Sesi', 'Kehadiran', 'Tanda Tangan'],
        rows: filtered.map((p, i) => [
          i + 1,
          p.nis || '-',
          p.nisn || '-',
          p.studentName,
          p.gender,
          p.className || '-',
          p.assessmentTitle,
          `${p.roomName || '-'} / ${p.sessionName || '-'}`,
          p.attendance,
          `${i + 1}. ..............`,
        ]),
      };
    }

    return {
      school,
      title: 'DAFTAR PESERTA ASESMEN',
      headers: ['No', 'NIS', 'NISN', 'Nama Peserta Didik', 'L/P', 'Kelas', 'Username', 'Asesmen', 'Ruang', 'Sesi', 'Status'],
      rows: filtered.map((p, i) => [
        i + 1,
        p.nis || '-',
        p.nisn || '-',
        p.studentName,
        p.gender,
        p.className || '-',
        p.username,
        p.assessmentTitle,
        p.roomName || '-',
        p.sessionName || '-',
        p.status,
      ]),
    };
  }

  if (
    reportType === 'rekap_nilai_kelas' ||
    reportType === 'rekap_nilai_mapel' ||
    reportType === 'hasil_individu'
  ) {
    const aList = await loadAssessments();
    const ids = aList.map((a) => a.id);
    const resRows =
      ids.length > 0
        ? await db
            .select({
              assessmentTitle: assessments.title,
              category: assessments.category,
              subType: assessments.subType,
              subjectName: subjects.name,
              passingScore: assessments.passingScore,
              nis: students.nis,
              studentName: students.fullName,
              classId: assessmentResults.classId,
              className: classes.name,
              totalQuestions: assessmentResults.totalQuestions,
              correctCount: assessmentResults.correctCount,
              wrongCount: assessmentResults.wrongCount,
              unansweredCount: assessmentResults.unansweredCount,
              finalScore: assessmentResults.finalScore,
              achievementPct: assessmentResults.achievementPct,
              isPassed: assessmentResults.isPassed,
              status: assessmentResults.status,
            })
            .from(assessmentResults)
            .innerJoin(assessments, eq(assessmentResults.assessmentId, assessments.id))
            .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
            .innerJoin(students, eq(assessmentResults.studentId, students.id))
            .leftJoin(classes, eq(assessmentResults.classId, classes.id))
            .where(inArray(assessmentResults.assessmentId, ids))
            .orderBy(asc(classes.name), asc(students.fullName))
        : [];
    const filtered = resRows.filter((r) => (!classId ? true : r.classId === classId));
    const titles: Record<string, string> = {
      rekap_nilai_kelas: 'REKAPITULASI NILAI ASESMEN PER KELAS',
      rekap_nilai_mapel: 'REKAPITULASI NILAI ASESMEN PER MATA PELAJARAN',
      hasil_individu: 'LAPORAN HASIL ASESMEN INDIVIDU PESERTA DIDIK',
    };
    return {
      school,
      title: titles[reportType],
      headers: [
        'No',
        'NIS',
        'Nama Peserta Didik',
        'Kelas',
        'Mata Pelajaran',
        'Nama Asesmen',
        'Jenis',
        'Benar',
        'Salah',
        'Kosong',
        'Nilai Akhir',
        'Capaian (%)',
        'KKM',
        'Keterangan',
      ],
      rows: filtered.map((r, i) => [
        i + 1,
        r.nis || '-',
        r.studentName,
        r.className || '-',
        r.subjectName,
        r.assessmentTitle,
        r.subType,
        r.correctCount,
        r.wrongCount,
        r.unansweredCount,
        r.finalScore,
        `${r.achievementPct}%`,
        r.passingScore,
        r.isPassed ? 'Tuntas' : 'Belum Tuntas',
      ]),
    };
  }

  if (reportType === 'analisis_butir_soal') {
    const aList = await loadAssessments();
    const targetId = assessmentId || aList[0]?.id;
    if (!targetId) {
      return {
        school,
        title: 'LAPORAN ANALISIS BUTIR SOAL',
        headers: ['No', 'Materi', 'Bentuk', 'Responden', 'Benar', 'Salah', 'Kosong', '% Benar', 'Indeks Kesulitan (P)', 'Kategori', 'Daya Pembeda (D)', 'Rekomendasi'],
        rows: [],
      };
    }
    await recalculateItemAnalysis(targetId);
    const items = await db
      .select({
        sortOrder: assessmentQuestions.sortOrder,
        chapter: questions.chapter,
        questionType: questions.questionType,
        totalResponses: itemAnalysis.totalResponses,
        correctCount: itemAnalysis.correctCount,
        wrongCount: itemAnalysis.wrongCount,
        unansweredCount: itemAnalysis.unansweredCount,
        correctPct: itemAnalysis.correctPct,
        difficultyIndex: itemAnalysis.difficultyIndex,
        difficultyCategory: itemAnalysis.difficultyCategory,
        discriminationIndex: itemAnalysis.discriminationIndex,
        recommendation: itemAnalysis.recommendation,
      })
      .from(itemAnalysis)
      .innerJoin(questions, eq(itemAnalysis.questionId, questions.id))
      .innerJoin(
        assessmentQuestions,
        and(
          eq(assessmentQuestions.assessmentId, targetId),
          eq(assessmentQuestions.questionId, itemAnalysis.questionId)
        )
      )
      .where(eq(itemAnalysis.assessmentId, targetId))
      .orderBy(asc(assessmentQuestions.sortOrder));

    return {
      school,
      title: `LAPORAN ANALISIS BUTIR SOAL — ${aList.find((x) => x.id === targetId)?.title || ''}`,
      headers: ['No Soal', 'Materi', 'Bentuk', 'Responden', 'Benar', 'Salah', 'Kosong', '% Benar', 'Indeks P', 'Kesulitan', 'Daya Pembeda D', 'Rekomendasi'],
      rows: items.map((it) => [
        it.sortOrder,
        it.chapter || '-',
        it.questionType,
        it.totalResponses,
        it.correctCount,
        it.wrongCount,
        it.unansweredCount,
        `${it.correctPct}%`,
        it.difficultyIndex,
        it.difficultyCategory,
        it.discriminationIndex ?? '-',
        it.recommendation,
      ]),
    };
  }

  if (reportType === 'analisis_tp') {
    const aList = await loadAssessments();
    const ids = aList.map((a) => a.id);
    if (ids.length === 0) {
      return {
        school,
        title: 'LAPORAN ANALISIS KETERCAPAIAN TUJUAN PEMBELAJARAN',
        headers: ['No', 'Kode TP', 'Mata Pelajaran', 'Deskripsi Tujuan Pembelajaran', 'Jumlah Soal', 'Rata-Rata Capaian (%)', 'Status'],
        rows: [],
      };
    }
    const qLo = await db
      .select({
        questionId: questions.id,
        loId: learningObjectives.id,
        loCode: learningObjectives.code,
        loDesc: learningObjectives.description,
        subjectName: subjects.name,
        weight: assessmentQuestions.weight,
      })
      .from(assessmentQuestions)
      .innerJoin(questions, eq(assessmentQuestions.questionId, questions.id))
      .innerJoin(learningObjectives, eq(questions.learningObjectiveId, learningObjectives.id))
      .innerJoin(subjects, eq(learningObjectives.subjectId, subjects.id))
      .where(inArray(assessmentQuestions.assessmentId, ids));

    const ans = await db
      .select()
      .from(studentAnswers)
      .where(inArray(studentAnswers.assessmentId, ids));

    const map = new Map<number, { code: string; subject: string; desc: string; qSet: Set<number>; earned: number; max: number }>();
    for (const row of qLo) {
      const cur = map.get(row.loId) || {
        code: row.loCode,
        subject: row.subjectName,
        desc: row.loDesc,
        qSet: new Set<number>(),
        earned: 0,
        max: 0,
      };
      cur.qSet.add(row.questionId);
      const qAns = ans.filter((a) => a.questionId === row.questionId);
      for (const a of qAns) {
        cur.earned += a.finalScore ?? 0;
        cur.max += a.maxScore || row.weight || 1;
      }
      map.set(row.loId, cur);
    }

    return {
      school,
      title: 'LAPORAN ANALISIS KETERCAPAIAN TUJUAN PEMBELAJARAN',
      headers: ['No', 'Kode TP', 'Mata Pelajaran', 'Deskripsi Tujuan Pembelajaran', 'Jumlah Soal', 'Rata-Rata Capaian (%)', 'Keterangan'],
      rows: Array.from(map.values()).map((v, i) => {
        const pct = v.max > 0 ? Number(((v.earned / v.max) * 100).toFixed(1)) : 0;
        return [
          i + 1,
          v.code,
          v.subject,
          v.desc,
          v.qSet.size,
          `${pct}%`,
          v.max === 0 ? 'Belum ada respons' : pct >= 75 ? 'Tercapai' : 'Perlu Penguatan',
        ];
      }),
    };
  }

  return {
    school,
    title: 'LAPORAN SIPENA CBT',
    headers: [],
    rows: [],
  };
}

router.get('/reports/:type', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const data = await buildReportData(
      String(req.params.type),
      req.authUser!,
      req.query as Record<string, string | undefined>
    );
    res.json(data);
  } catch (err) {
    console.error('Report preview error:', err);
    res.status(500).json({ error: 'Gagal menyusun laporan.' });
  }
});

router.get('/reports/:type/excel', requireRole('super_admin', 'wakasek', 'guru'), async (req: AuthRequest, res) => {
  try {
    const rType = String(req.params.type);
    const data = await buildReportData(
      rType,
      req.authUser!,
      req.query as Record<string, string | undefined>
    );
    const buf = await createExcelBuffer({
      sheetName: rType.slice(0, 28),
      title: `${data.title} — ${data.school?.name || 'SMP NEGERI 2 DARMARAJA'}`,
      subtitle: `${data.school?.address || ''} · Dicetak ${new Date().toLocaleDateString('id-ID')}`,
      headers: data.headers,
      rows: data.rows,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="laporan_${rType}_sipena.xlsx"`);
    res.send(buf);
  } catch (err) {
    console.error('Report excel error:', err);
    res.status(500).json({ error: 'Gagal mengunduh laporan Excel.' });
  }
});

// --- 6. APPLICATION SETTINGS, ACTIVITY LOGS & BACKUP/RESTORE ---
router.get('/settings', async (_req, res) => {
  try {
    const rows = await db.select().from(applicationSettings).orderBy(asc(applicationSettings.id));
    const map: Record<string, unknown> = {};
    for (const r of rows) map[r.settingKey] = r.settingValue;
    res.json({ list: rows, map });
  } catch (err) {
    console.error('Get settings error:', err);
    res.status(500).json({ error: 'Gagal memuat pengaturan aplikasi.' });
  }
});

router.put('/settings', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const updates = z.record(z.string(), z.unknown()).parse(req.body.settings);
    for (const [key, val] of Object.entries(updates)) {
      await db
        .insert(applicationSettings)
        .values({
          settingKey: key,
          settingValue: val,
          updatedBy: req.authUser!.id,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: applicationSettings.settingKey,
          set: {
            settingValue: val,
            updatedBy: req.authUser!.id,
            updatedAt: new Date(),
          },
        });
    }

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: req.authUser!.role,
      action: 'Memperbarui konfigurasi aplikasi',
      module: 'settings',
      details: { keys: Object.keys(updates) },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(400).json({ error: 'Gagal menyimpan pengaturan.' });
  }
});

router.get('/activity-logs', requireRole('super_admin', 'wakasek'), async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 100)));
    const rows = await db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt))
      .limit(limit);
    res.json(rows);
  } catch (err) {
    console.error('Activity logs error:', err);
    res.status(500).json({ error: 'Gagal memuat riwayat aktivitas.' });
  }
});

// Backup entire school database as downloadable JSON (excluding session tokens and password hashes unless needed? Wait: exclude password hashes to stay safe, or export structured metadata & restore master/banks/settings safely!)
router.get('/backup/export', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const [
      schoolData,
      yearData,
      semData,
      classData,
      subjectData,
      loData,
      bankData,
      qData,
      optData,
      rubricData,
      bpData,
      assessData,
      aqData,
      schedData,
      settingsData,
    ] = await Promise.all([
      db.select().from(schools),
      db.select().from(academicYears),
      db.select().from(semesters),
      db.select().from(classes),
      db.select().from(subjects),
      db.select().from(learningObjectives),
      db.select().from(questionBanks),
      db.select().from(questions),
      db.select().from(questionOptions),
      db.select().from(scoringRubrics),
      db.select().from(assessmentBlueprints),
      db.select().from(assessments),
      db.select().from(assessmentQuestions),
      db.select().from(assessmentSchedules),
      db.select().from(applicationSettings),
    ]);

    const payload = {
      app: 'SIPENA CBT',
      schoolName: schoolData[0]?.name || 'SMP NEGERI 2 DARMARAJA',
      exportedAt: new Date().toISOString(),
      exportedBy: req.authUser!.fullName,
      version: '1.0',
      data: {
        schools: schoolData,
        academicYears: yearData,
        semesters: semData,
        classes: classData,
        subjects: subjectData,
        learningObjectives: loData,
        questionBanks: bankData,
        questions: qData,
        questionOptions: optData,
        scoringRubrics: rubricData,
        assessmentBlueprints: bpData,
        assessments: assessData,
        assessmentQuestions: aqData,
        assessmentSchedules: schedData,
        applicationSettings: settingsData,
      },
    };

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'super_admin',
      action: 'Mengunduh backup database JSON',
      module: 'settings',
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="backup_sipena_${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('Backup export error:', err);
    res.status(500).json({ error: 'Gagal membuat berkas backup.' });
  }
});

// Safe additive restore for reference/master/settings data from SIPENA JSON backup
router.post('/backup/restore', requireRole('super_admin'), async (req: AuthRequest, res) => {
  try {
    const backup = req.body as {
      app?: string;
      data?: {
        subjects?: Array<{ code: string; name: string; gradeLevels?: string[]; kkm?: number; description?: string }>;
        academicYears?: Array<{ name: string; startDate?: string; endDate?: string; isActive?: boolean }>;
        classes?: Array<{ name: string; gradeLevel: string; homeroomTeacherName?: string; capacity?: number }>;
        applicationSettings?: Array<{ settingKey: string; settingValue: unknown; description?: string }>;
      };
    };

    if (!backup || backup.app !== 'SIPENA CBT' || !backup.data) {
      res.status(400).json({ error: 'Format berkas backup SIPENA CBT tidak valid.' });
      return;
    }

    const counts = { subjects: 0, academicYears: 0, classes: 0, settings: 0 };

    if (Array.isArray(backup.data.subjects)) {
      for (const s of backup.data.subjects) {
        if (!s.code || !s.name) continue;
        await db
          .insert(subjects)
          .values({
            code: String(s.code).toUpperCase(),
            name: String(s.name),
            gradeLevels: Array.isArray(s.gradeLevels) ? s.gradeLevels : ['VII', 'VIII', 'IX'],
            kkm: Number(s.kkm) || 75,
            description: String(s.description || ''),
          })
          .onConflictDoNothing({ target: subjects.code });
        counts.subjects++;
      }
    }

    if (Array.isArray(backup.data.academicYears)) {
      for (const y of backup.data.academicYears) {
        if (!y.name) continue;
        const [ex] = await db
          .select()
          .from(academicYears)
          .where(eq(academicYears.name, y.name))
          .limit(1);
        if (!ex) {
          const [yr] = await db
            .insert(academicYears)
            .values({
              name: String(y.name),
              startDate: String(y.startDate || ''),
              endDate: String(y.endDate || ''),
              isActive: false,
            })
            .returning();
          await db.insert(semesters).values([
            { academicYearId: yr.id, name: 'Ganjil', isActive: false },
            { academicYearId: yr.id, name: 'Genap', isActive: false },
          ]);
          counts.academicYears++;
        }
      }
    }

    if (Array.isArray(backup.data.classes)) {
      const existingClasses = await db.select().from(classes);
      const existingNames = new Set(existingClasses.map((c) => c.name.toLowerCase()));
      for (const c of backup.data.classes) {
        if (!c.name || !['VII', 'VIII', 'IX'].includes(c.gradeLevel)) continue;
        if (existingNames.has(c.name.toLowerCase())) continue;
        await db.insert(classes).values({
          name: String(c.name),
          gradeLevel: c.gradeLevel,
          homeroomTeacherName: String(c.homeroomTeacherName || ''),
          capacity: Number(c.capacity) || 32,
        });
        existingNames.add(c.name.toLowerCase());
        counts.classes++;
      }
    }

    if (Array.isArray(backup.data.applicationSettings)) {
      for (const st of backup.data.applicationSettings) {
        if (!st.settingKey) continue;
        await db
          .insert(applicationSettings)
          .values({
            settingKey: String(st.settingKey),
            settingValue: st.settingValue,
            description: String(st.description || ''),
            updatedBy: req.authUser!.id,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: applicationSettings.settingKey,
            set: { settingValue: st.settingValue, updatedBy: req.authUser!.id, updatedAt: new Date() },
          });
        counts.settings++;
      }
    }

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'super_admin',
      action: 'Memulihkan data dari berkas backup JSON',
      module: 'settings',
      details: counts,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, restored: counts });
  } catch (err) {
    console.error('Restore error:', err);
    res.status(400).json({ error: 'Gagal memulihkan berkas backup.' });
  }
});

export default router;
