import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { db } from '../../db/index.ts';
import {
  assessmentParticipants,
  assessmentQuestions,
  assessmentResults,
  assessments,
  assessmentSessions,
  questionMedia,
  questionOptions,
  questions,
  studentAnswers,
  subjects,
  users,
} from '../../db/schema.ts';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  getClientIp,
  requireAuth,
  requireRole,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { getSettingValue, logActivity } from '../security.ts';
import { gradeAndCalculateSession, recalculateItemAnalysis } from '../grading.ts';

const router = Router();
router.use(requireAuth, requireRole('peserta_didik'));

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Helper: verify student can access this assessment
async function verifyStudentEligibility(studentId: number, assessmentId: number) {
  const [participant] = await db
    .select()
    .from(assessmentParticipants)
    .where(
      and(
        eq(assessmentParticipants.assessmentId, assessmentId),
        eq(assessmentParticipants.studentId, studentId)
      )
    )
    .limit(1);
  if (!participant) return null;

  const [assessment] = await db
    .select({
      id: assessments.id,
      title: assessments.title,
      category: assessments.category,
      subType: assessments.subType,
      subjectId: assessments.subjectId,
      subjectName: subjects.name,
      gradeLevel: assessments.gradeLevel,
      teacherName: users.fullName,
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
      token: assessments.token,
      requireToken: assessments.requireToken,
      maxAttempts: assessments.maxAttempts,
      autoSubmitOnTimeout: assessments.autoSubmitOnTimeout,
      showScoreToStudent: assessments.showScoreToStudent,
      showAnswersToStudent: assessments.showAnswersToStudent,
      status: assessments.status,
    })
    .from(assessments)
    .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
    .innerJoin(users, eq(assessments.teacherId, users.id))
    .where(eq(assessments.id, assessmentId))
    .limit(1);

  if (!assessment) return null;
  if (!['published', 'ongoing', 'completed'].includes(assessment.status)) return null;
  return { participant, assessment };
}

// --- LIST STUDENT'S OWN ASSIGNED ASSESSMENTS ---
router.get('/assessments', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    if (!studentId) {
      res.json([]);
      return;
    }

    const parts = await db
      .select({
        participantId: assessmentParticipants.id,
        participantStatus: assessmentParticipants.status,
        extraAttempts: assessmentParticipants.extraAttempts,
        roomName: assessmentParticipants.roomName,
        sessionName: assessmentParticipants.sessionName,
        assessmentId: assessments.id,
        title: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        subjectName: subjects.name,
        gradeLevel: assessments.gradeLevel,
        teacherName: users.fullName,
        topics: assessments.topics,
        instructions: assessments.instructions,
        questionCount: assessments.questionCount,
        durationMinutes: assessments.durationMinutes,
        startTime: assessments.startTime,
        endTime: assessments.endTime,
        entryToleranceMinutes: assessments.entryToleranceMinutes,
        requireToken: assessments.requireToken,
        maxAttempts: assessments.maxAttempts,
        allowEarlyView: assessments.allowEarlyView,
        showScoreToStudent: assessments.showScoreToStudent,
        showAnswersToStudent: assessments.showAnswersToStudent,
        status: assessments.status,
      })
      .from(assessmentParticipants)
      .innerJoin(assessments, eq(assessmentParticipants.assessmentId, assessments.id))
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .where(
        and(
          eq(assessmentParticipants.studentId, studentId),
          inArray(assessments.status, ['published', 'ongoing', 'completed'])
        )
      )
      .orderBy(desc(assessments.startTime), desc(assessments.id));

    if (parts.length === 0) {
      res.json([]);
      return;
    }

    const aIds = parts.map((p) => p.assessmentId);
    const [sessions, results] = await Promise.all([
      db
        .select()
        .from(assessmentSessions)
        .where(
          and(
            eq(assessmentSessions.studentId, studentId),
            inArray(assessmentSessions.assessmentId, aIds)
          )
        )
        .orderBy(desc(assessmentSessions.attemptNumber)),
      db
        .select()
        .from(assessmentResults)
        .where(
          and(
            eq(assessmentResults.studentId, studentId),
            inArray(assessmentResults.assessmentId, aIds)
          )
        )
        .orderBy(desc(assessmentResults.calculatedAt)),
    ]);

    const now = Date.now();
    const list = parts
      .filter((p) => {
        if (!p.allowEarlyView && p.startTime && p.startTime.getTime() > now) return false;
        return true;
      })
      .map((p) => {
        const mySessions = sessions.filter((s) => s.assessmentId === p.assessmentId);
        const activeSession = mySessions.find((s) => s.status === 'in_progress');
        const usedAttempts = mySessions.filter((s) => s.status !== 'reset').length;
        const allowedAttempts = p.maxAttempts + p.extraAttempts;
        const latestResult = results.find((r) => r.assessmentId === p.assessmentId);

        const isBeforeStart = p.startTime ? now < p.startTime.getTime() : false;
        const isAfterEnd = p.endTime ? now > p.endTime.getTime() : false;
        const canStart =
          p.status !== 'completed' &&
          !isBeforeStart &&
          !isAfterEnd &&
          (Boolean(activeSession) || usedAttempts < allowedAttempts);

        // NEVER leak token or unpublished scores!
        return {
          ...p,
          activeSessionId: activeSession?.id || null,
          usedAttempts,
          allowedAttempts,
          canStart,
          isBeforeStart,
          isAfterEnd,
          latestSubmittedAt:
            mySessions.find((s) => s.submittedAt)?.submittedAt || null,
          publishedResult:
            p.showScoreToStudent && latestResult
              ? {
                  sessionId: latestResult.sessionId,
                  finalScore: latestResult.finalScore,
                  achievementPct: latestResult.achievementPct,
                  correctCount: latestResult.correctCount,
                  wrongCount: latestResult.wrongCount,
                  unansweredCount: latestResult.unansweredCount,
                  totalQuestions: latestResult.totalQuestions,
                  isPassed: latestResult.isPassed,
                  status: latestResult.status,
                }
              : null,
        };
      });

    res.json(list);
  } catch (err) {
    console.error('Student list assessments error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar asesmen Anda.' });
  }
});

// --- START OR RESUME EXAM SESSION ---
router.post('/assessments/:assessmentId/start', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    if (!studentId) {
      res.status(403).json({ error: 'Profil peserta didik tidak ditemukan.' });
      return;
    }
    const assessmentId = Number(req.params.assessmentId);
    const eligible = await verifyStudentEligibility(studentId, assessmentId);
    if (!eligible) {
      res.status(404).json({ error: 'Asesmen tidak tersedia untuk akun Anda.' });
      return;
    }

    const { participant, assessment } = eligible;
    const now = new Date();

    if (assessment.status === 'completed') {
      res.status(403).json({ error: 'Asesmen ini telah berakhir.' });
      return;
    }

    // Check existing in_progress session (session recovery if disconnected!)
    const [activeSession] = await db
      .select()
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.assessmentId, assessmentId),
          eq(assessmentSessions.studentId, studentId),
          eq(assessmentSessions.status, 'in_progress')
        )
      )
      .orderBy(desc(assessmentSessions.attemptNumber))
      .limit(1);

    if (activeSession) {
      // Check if expired while offline
      if (now.getTime() >= activeSession.expiresAt.getTime() && !assessment.allowLateSubmit) {
        await db
          .update(assessmentSessions)
          .set({
            status: 'auto_submitted',
            submittedAt: activeSession.expiresAt,
          })
          .where(eq(assessmentSessions.id, activeSession.id));
        await db
          .update(assessmentParticipants)
          .set({ status: 'submitted' })
          .where(eq(assessmentParticipants.id, participant.id));
        await gradeAndCalculateSession(activeSession.id);
        await recalculateItemAnalysis(assessmentId);
        res.status(409).json({
          error: 'Waktu pengerjaan Anda telah habis. Jawaban tersimpan telah dikumpulkan otomatis.',
          autoSubmitted: true,
        });
        return;
      }

      res.json({ sessionId: activeSession.id, resumed: true });
      return;
    }

    // Schedule window checks for starting a new session
    if (assessment.startTime && now < assessment.startTime) {
      res.status(403).json({ error: 'Asesmen belum dimulai sesuai jadwal.' });
      return;
    }
    if (assessment.endTime && now > assessment.endTime) {
      res.status(403).json({ error: 'Jadwal pelaksanaan asesmen sudah berakhir.' });
      return;
    }

    // Token check (server-side!)
    if (assessment.requireToken) {
      const provided = String(req.body.token || '').trim().toUpperCase();
      const expected = String(assessment.token || '').trim().toUpperCase();
      if (!provided || provided !== expected) {
        res.status(403).json({ error: 'Token asesmen tidak valid. Periksa kembali token dari guru/pengawas.' });
        return;
      }
    }

    // Check attempt quota
    const pastSessions = await db
      .select({
        id: assessmentSessions.id,
        attemptNumber: assessmentSessions.attemptNumber,
        status: assessmentSessions.status,
      })
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.assessmentId, assessmentId),
          eq(assessmentSessions.studentId, studentId)
        )
      );

    const usedAttempts = pastSessions.filter((s) => s.status !== 'reset').length;
    const allowedAttempts = assessment.maxAttempts + participant.extraAttempts;
    if (usedAttempts >= allowedAttempts) {
      res.status(403).json({
        error: 'Anda telah mencapai batas jumlah percobaan untuk asesmen ini.',
      });
      return;
    }

    const aqRows = await db
      .select({ questionId: assessmentQuestions.questionId, sortOrder: assessmentQuestions.sortOrder })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.assessmentId, assessmentId))
      .orderBy(asc(assessmentQuestions.sortOrder), asc(assessmentQuestions.id));

    if (aqRows.length === 0) {
      res.status(400).json({ error: 'Asesmen ini belum memiliki butir soal. Hubungi guru pengampu.' });
      return;
    }

    const baseOrder = aqRows.map((r) => r.questionId);
    const questionOrder = assessment.shuffleQuestions ? shuffleArray(baseOrder) : baseOrder;

    // Option shuffle orders (never leak correctness)
    const optionOrders: Record<string, number[]> = {};
    if (assessment.shuffleOptions) {
      const allOpts = await db
        .select({ id: questionOptions.id, questionId: questionOptions.questionId })
        .from(questionOptions)
        .where(inArray(questionOptions.questionId, questionOrder));
      const grouped = new Map<number, number[]>();
      for (const o of allOpts) {
        const arr = grouped.get(o.questionId) || [];
        arr.push(o.id);
        grouped.set(o.questionId, arr);
      }
      for (const [qid, oids] of grouped.entries()) {
        optionOrders[String(qid)] = shuffleArray(oids);
      }
    }

    const maxAttemptNum = pastSessions.reduce((m, s) => Math.max(m, s.attemptNumber), 0);
    const durationExpiry = new Date(now.getTime() + assessment.durationMinutes * 60 * 1000);
    const expiresAt =
      assessment.submissionDeadline && assessment.submissionDeadline < durationExpiry
        ? assessment.submissionDeadline
        : assessment.endTime && assessment.endTime < durationExpiry && !assessment.allowLateSubmit
          ? assessment.endTime
          : durationExpiry;

    const [created] = await db
      .insert(assessmentSessions)
      .values({
        assessmentId,
        studentId,
        attemptNumber: maxAttemptNum + 1,
        questionOrder,
        optionOrders,
        startedAt: now,
        lastSavedAt: now,
        expiresAt,
        status: 'in_progress',
        deviceInfo: String(req.headers['user-agent'] || '').slice(0, 240),
        ipAddress: getClientIp(req),
        activityEvents: [{ time: now.toISOString(), type: 'start', detail: 'Memulai asesmen' }],
      })
      .returning();

    await db
      .update(assessmentParticipants)
      .set({ status: 'in_progress', attendanceStatus: 'hadir' })
      .where(eq(assessmentParticipants.id, participant.id));

    await logActivity({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'peserta_didik',
      action: `Memulai asesmen "${assessment.title}" (Percobaan #${created.attemptNumber})`,
      module: 'cbt',
      entityType: 'assessment_session',
      entityId: created.id,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ sessionId: created.id, resumed: false });
  } catch (err) {
    console.error('Start CBT session error:', err);
    res.status(500).json({ error: 'Gagal memulai sesi asesmen.' });
  }
});

// --- LOAD ACTIVE CBT SESSION (STRICTLY WITHOUT ANSWER KEYS!) ---
router.get('/sessions/:sessionId', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    const sessionId = Number(req.params.sessionId);
    const [session] = await db
      .select()
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.id, sessionId),
          eq(assessmentSessions.studentId, studentId || -1)
        )
      )
      .limit(1);

    if (!session) {
      res.status(404).json({ error: 'Sesi asesmen tidak ditemukan.' });
      return;
    }

    const [assessment] = await db
      .select({
        id: assessments.id,
        title: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        subjectName: subjects.name,
        teacherName: users.fullName,
        durationMinutes: assessments.durationMinutes,
        instructions: assessments.instructions,
        autoSubmitOnTimeout: assessments.autoSubmitOnTimeout,
        allowLateSubmit: assessments.allowLateSubmit,
        showScoreToStudent: assessments.showScoreToStudent,
      })
      .from(assessments)
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(users, eq(assessments.teacherId, users.id))
      .where(eq(assessments.id, session.assessmentId))
      .limit(1);

    if (!assessment) {
      res.status(404).json({ error: 'Asesmen tidak ditemukan.' });
      return;
    }

    const qIds = session.questionOrder;
    const [qRows, optRows, mediaRows, savedAnswers, aqRows, autosaveSec, warningMin] =
      await Promise.all([
        qIds.length > 0
          ? db
              .select({
                id: questions.id,
                questionType: questions.questionType,
                prompt: questions.prompt,
                tableData: questions.tableData,
                chapter: questions.chapter,
                scoringMethod: questions.scoringMethod,
              })
              .from(questions)
              .where(inArray(questions.id, qIds))
          : [],
        qIds.length > 0
          ? db
              .select({
                id: questionOptions.id,
                questionId: questionOptions.questionId,
                label: questionOptions.label,
                content: questionOptions.content,
                matchTarget: questionOptions.matchTarget,
                sortOrder: questionOptions.sortOrder,
                // NOTICE: isCorrect is INTENTIONALLY OMITTED!
              })
              .from(questionOptions)
              .where(inArray(questionOptions.questionId, qIds))
              .orderBy(asc(questionOptions.sortOrder), asc(questionOptions.id))
          : [],
        qIds.length > 0
          ? db
              .select({
                id: questionMedia.id,
                questionId: questionMedia.questionId,
                mediaType: questionMedia.mediaType,
                fileName: questionMedia.fileName,
                mimeType: questionMedia.mimeType,
                caption: questionMedia.caption,
              })
              .from(questionMedia)
              .where(inArray(questionMedia.questionId, qIds))
          : [],
        db
          .select({
            questionId: studentAnswers.questionId,
            answerPayload: studentAnswers.answerPayload,
            isFlagged: studentAnswers.isFlagged,
            savedAt: studentAnswers.savedAt,
          })
          .from(studentAnswers)
          .where(eq(studentAnswers.sessionId, session.id)),
        db
          .select({ questionId: assessmentQuestions.questionId, weight: assessmentQuestions.weight })
          .from(assessmentQuestions)
          .where(eq(assessmentQuestions.assessmentId, assessment.id)),
        getSettingValue<number>('autosave_interval_seconds', 15),
        getSettingValue<number>('warning_time_minutes', 5),
      ]);

    const qMap = new Map(qRows.map((q) => [q.id, q]));
    const wMap = new Map(aqRows.map((a) => [a.questionId, a.weight]));
    const optByQ = new Map<number, typeof optRows>();
    for (const o of optRows) {
      const arr = optByQ.get(o.questionId) || [];
      arr.push(o);
      optByQ.set(o.questionId, arr);
    }
    const mediaByQ = new Map<number, typeof mediaRows>();
    for (const m of mediaRows) {
      const arr = mediaByQ.get(m.questionId) || [];
      arr.push(m);
      mediaByQ.set(m.questionId, arr);
    }

    const orderedQuestions = qIds
      .map((qid, index) => {
        const q = qMap.get(qid);
        if (!q) return null;
        let opts = optByQ.get(qid) || [];
        const customOrder = session.optionOrders?.[String(qid)];
        if (customOrder && customOrder.length === opts.length && q.questionType !== 'benar_salah') {
          const mapById = new Map(opts.map((o) => [o.id, o]));
          opts = customOrder
            .map((oid) => mapById.get(oid))
            .filter((x): x is (typeof opts)[number] => Boolean(x));
        }

        // For menjodohkan, provide shuffled pool of right-side targets WITHOUT revealing mapping!
        let matchPool: string[] = [];
        if (q.questionType === 'menjodohkan') {
          const targets = opts
            .map((o) => (o.matchTarget || '').trim())
            .filter(Boolean);
          // Deterministic shuffle seeded by sessionId + qid so targets stay stable on reload
          const seedArr = [...targets].sort((a, b) => {
            const ha = crypto
              .createHash('md5')
              .update(`${session.id}-${qid}-${a}`)
              .digest('hex');
            const hb = crypto
              .createHash('md5')
              .update(`${session.id}-${qid}-${b}`)
              .digest('hex');
            return ha.localeCompare(hb);
          });
          matchPool = seedArr;
        }

        return {
          number: index + 1,
          id: q.id,
          questionType: q.questionType,
          prompt: q.prompt,
          tableData: q.tableData,
          weight: wMap.get(q.id) ?? 1,
          isMultiStatementBS:
            q.questionType === 'benar_salah' &&
            opts.length >= 2 &&
            opts.some((o) => o.label !== 'B' && o.label !== 'S'),
          options: opts.map((o, oIdx) => ({
            id: o.id,
            displayLabel:
              q.questionType === 'pg' || q.questionType === 'pg_kompleks'
                ? String.fromCharCode(65 + oIdx)
                : o.label,
            content: o.content,
            // matchTarget is stripped for menjodohkan!
          })),
          matchPool,
          media: mediaByQ.get(qid) || [],
        };
      })
      .filter(Boolean);

    const answersMap: Record<string, { answerPayload: unknown; isFlagged: boolean }> = {};
    for (const a of savedAnswers) {
      answersMap[String(a.questionId)] = {
        answerPayload: a.answerPayload,
        isFlagged: a.isFlagged,
      };
    }

    const serverNow = new Date();
    const remainingSeconds = Math.max(
      0,
      Math.floor((session.expiresAt.getTime() - serverNow.getTime()) / 1000)
    );

    res.json({
      session: {
        id: session.id,
        attemptNumber: session.attemptNumber,
        status: session.status,
        startedAt: session.startedAt,
        expiresAt: session.expiresAt,
        lastSavedAt: session.lastSavedAt,
        submittedAt: session.submittedAt,
        tabSwitchCount: session.tabSwitchCount,
      },
      serverTime: serverNow.toISOString(),
      remainingSeconds,
      autosaveIntervalSeconds: autosaveSec,
      warningTimeMinutes: warningMin,
      assessment,
      questions: orderedQuestions,
      answers: answersMap,
    });
  } catch (err) {
    console.error('Get CBT session error:', err);
    res.status(500).json({ error: 'Gagal memuat lembar asesmen.' });
  }
});

// --- AUTOSAVE SINGLE OR BATCH ANSWERS ---
const saveAnswerSchema = z.object({
  answers: z.array(
    z.object({
      questionId: z.number().int(),
      answerPayload: z.unknown(),
      isFlagged: z.boolean().optional().default(false),
    })
  ),
});

router.post('/sessions/:sessionId/save', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    const sessionId = Number(req.params.sessionId);

    const [session] = await db
      .select()
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.id, sessionId),
          eq(assessmentSessions.studentId, studentId || -1)
        )
      )
      .limit(1);

    if (!session) {
      res.status(404).json({ error: 'Sesi tidak ditemukan.' });
      return;
    }

    if (session.status !== 'in_progress') {
      res.status(409).json({ error: 'Asesmen sudah dikumpulkan dan jawaban terkunci.' });
      return;
    }

    const parsed = saveAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Format jawaban tidak valid.' });
      return;
    }

    const validQSet = new Set(session.questionOrder);
    const now = new Date();

    for (const item of parsed.data.answers) {
      if (!validQSet.has(item.questionId)) continue;
      await db
        .insert(studentAnswers)
        .values({
          sessionId: session.id,
          assessmentId: session.assessmentId,
          studentId: session.studentId,
          questionId: item.questionId,
          answerPayload: item.answerPayload ?? null,
          isFlagged: item.isFlagged ?? false,
          savedAt: now,
        })
        .onConflictDoUpdate({
          target: [studentAnswers.sessionId, studentAnswers.questionId],
          set: {
            answerPayload: item.answerPayload ?? null,
            isFlagged: item.isFlagged ?? false,
            savedAt: now,
          },
        });
    }

    await db
      .update(assessmentSessions)
      .set({
        lastSavedAt: now,
        elapsedSeconds: Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000)),
      })
      .where(eq(assessmentSessions.id, session.id));

    res.json({ ok: true, savedAt: now.toISOString(), count: parsed.data.answers.length });
  } catch (err) {
    console.error('Autosave error:', err);
    res.status(500).json({ error: 'Gagal menyimpan jawaban.' });
  }
});

// --- LOG STUDENT ACTIVITY EVENT (e.g., tab switch / reconnect) ---
router.post('/sessions/:sessionId/event', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    const sessionId = Number(req.params.sessionId);
    const { type, detail } = z
      .object({
        type: z.string().max(40),
        detail: z.string().max(200).optional(),
      })
      .parse(req.body);

    const [session] = await db
      .select()
      .from(assessmentSessions)
      .where(
        and(
          eq(assessmentSessions.id, sessionId),
          eq(assessmentSessions.studentId, studentId || -1),
          eq(assessmentSessions.status, 'in_progress')
        )
      )
      .limit(1);

    if (!session) {
      res.json({ ok: false });
      return;
    }

    const events = [...(session.activityEvents || [])].slice(-49);
    events.push({ time: new Date().toISOString(), type, detail });

    await db
      .update(assessmentSessions)
      .set({
        activityEvents: events,
        tabSwitchCount:
          type === 'tab_switch' || type === 'window_blur'
            ? sql`${assessmentSessions.tabSwitchCount} + 1`
            : session.tabSwitchCount,
      })
      .where(eq(assessmentSessions.id, session.id));

    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

// --- SUBMIT EXAM SESSION (IDEMPOTENT — PREVENTS DOUBLE SUBMISSION!) ---
router.post('/sessions/:sessionId/submit', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    const sessionId = Number(req.params.sessionId);
    const idempotencyKey =
      typeof req.body.idempotencyKey === 'string'
        ? req.body.idempotencyKey.slice(0, 100)
        : `sub_${sessionId}_${Date.now()}`;
    const isAutoTimeout = Boolean(req.body.autoTimeout);
    const pendingAnswers = Array.isArray(req.body.answers) ? req.body.answers : [];

    // Atomic state transition using transaction + advisory lock on sessionId
    const transition = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${sessionId + 500000})`);
      const [session] = await tx
        .select()
        .from(assessmentSessions)
        .where(
          and(
            eq(assessmentSessions.id, sessionId),
            eq(assessmentSessions.studentId, studentId || -1)
          )
        )
        .limit(1);

      if (!session) return { error: 'not_found' as const };
      if (session.status !== 'in_progress') {
        return { alreadySubmitted: true as const, session };
      }

      // Flush any unsaved answers sent with submit payload
      const validQSet = new Set(session.questionOrder);
      const now = new Date();
      for (const item of pendingAnswers) {
        const qid = Number(item?.questionId);
        if (!validQSet.has(qid)) continue;
        await tx
          .insert(studentAnswers)
          .values({
            sessionId: session.id,
            assessmentId: session.assessmentId,
            studentId: session.studentId,
            questionId: qid,
            answerPayload: item.answerPayload ?? null,
            isFlagged: Boolean(item.isFlagged),
            savedAt: now,
          })
          .onConflictDoUpdate({
            target: [studentAnswers.sessionId, studentAnswers.questionId],
            set: {
              answerPayload: item.answerPayload ?? null,
              isFlagged: Boolean(item.isFlagged),
              savedAt: now,
            },
          });
      }

      const events = [...(session.activityEvents || [])].slice(-49);
      events.push({
        time: now.toISOString(),
        type: isAutoTimeout ? 'auto_submit' : 'submit',
        detail: isAutoTimeout ? 'Dikumpulkan otomatis karena waktu habis' : 'Dikumpulkan oleh peserta',
      });

      const [updated] = await tx
        .update(assessmentSessions)
        .set({
          status: isAutoTimeout ? 'auto_submitted' : 'submitted',
          submittedAt: now,
          lastSavedAt: now,
          elapsedSeconds: Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000)),
          submissionIdempotencyKey: idempotencyKey,
          activityEvents: events,
        })
        .where(eq(assessmentSessions.id, session.id))
        .returning();

      await tx
        .update(assessmentParticipants)
        .set({ status: 'submitted' })
        .where(
          and(
            eq(assessmentParticipants.assessmentId, session.assessmentId),
            eq(assessmentParticipants.studentId, session.studentId)
          )
        );

      return { alreadySubmitted: false as const, session: updated };
    });

    if ('error' in transition) {
      res.status(404).json({ error: 'Sesi asesmen tidak ditemukan.' });
      return;
    }

    const result = await gradeAndCalculateSession(sessionId);
    if (!transition.alreadySubmitted) {
      await recalculateItemAnalysis(transition.session.assessmentId);
      await logActivity({
        userId: req.authUser!.id,
        userName: req.authUser!.fullName,
        userRole: 'peserta_didik',
        action: isAutoTimeout
          ? `Pengumpulan otomatis sesi #${sessionId}`
          : `Mengumpulkan asesmen sesi #${sessionId}`,
        module: 'cbt',
        entityType: 'assessment_session',
        entityId: sessionId,
        ipAddress: getClientIp(req),
      });
    }

    const [a] = await db
      .select({
        title: assessments.title,
        showScoreToStudent: assessments.showScoreToStudent,
        showAnswersToStudent: assessments.showAnswersToStudent,
      })
      .from(assessments)
      .where(eq(assessments.id, transition.session.assessmentId))
      .limit(1);

    res.json({
      ok: true,
      alreadySubmitted: transition.alreadySubmitted,
      submittedAt: transition.session.submittedAt,
      status: transition.session.status,
      showScore: Boolean(a?.showScoreToStudent),
      result: a?.showScoreToStudent
        ? {
            finalScore: result.finalScore,
            achievementPct: result.achievementPct,
            totalQuestions: result.totalQuestions,
            answeredCount: result.answeredCount,
            correctCount: result.correctCount,
            wrongCount: result.wrongCount,
            unansweredCount: result.unansweredCount,
            manualPendingCount: result.manualPendingCount,
            isPassed: result.isPassed,
            status: result.status,
          }
        : {
            totalQuestions: result.totalQuestions,
            answeredCount: result.answeredCount,
            unansweredCount: result.unansweredCount,
            status: 'submitted',
          },
    });
  } catch (err) {
    console.error('Submit CBT error:', err);
    res.status(500).json({ error: 'Gagal mengumpulkan jawaban asesmen.' });
  }
});

// --- STUDENT OWN PUBLISHED RESULTS ---
router.get('/results', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    if (!studentId) {
      res.json([]);
      return;
    }

    const rows = await db
      .select({
        id: assessmentResults.id,
        sessionId: assessmentResults.sessionId,
        assessmentId: assessmentResults.assessmentId,
        assessmentTitle: assessments.title,
        category: assessments.category,
        subType: assessments.subType,
        subjectName: subjects.name,
        passingScore: assessments.passingScore,
        showScoreToStudent: assessments.showScoreToStudent,
        showAnswersToStudent: assessments.showAnswersToStudent,
        totalQuestions: assessmentResults.totalQuestions,
        answeredCount: assessmentResults.answeredCount,
        unansweredCount: assessmentResults.unansweredCount,
        correctCount: assessmentResults.correctCount,
        wrongCount: assessmentResults.wrongCount,
        manualPendingCount: assessmentResults.manualPendingCount,
        finalScore: assessmentResults.finalScore,
        achievementPct: assessmentResults.achievementPct,
        isPassed: assessmentResults.isPassed,
        status: assessmentResults.status,
        submittedAt: assessmentSessions.submittedAt,
      })
      .from(assessmentResults)
      .innerJoin(assessments, eq(assessmentResults.assessmentId, assessments.id))
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .innerJoin(assessmentSessions, eq(assessmentResults.sessionId, assessmentSessions.id))
      .where(eq(assessmentResults.studentId, studentId))
      .orderBy(desc(assessmentSessions.submittedAt));

    res.json(
      rows.map((r) =>
        r.showScoreToStudent
          ? r
          : {
              id: r.id,
              sessionId: r.sessionId,
              assessmentId: r.assessmentId,
              assessmentTitle: r.assessmentTitle,
              category: r.category,
              subType: r.subType,
              subjectName: r.subjectName,
              showScoreToStudent: false,
              showAnswersToStudent: false,
              totalQuestions: r.totalQuestions,
              answeredCount: r.answeredCount,
              unansweredCount: r.unansweredCount,
              submittedAt: r.submittedAt,
              status: 'hidden',
              finalScore: null,
              achievementPct: null,
              correctCount: null,
              wrongCount: null,
              isPassed: null,
            }
      )
    );
  } catch (err) {
    console.error('Student results error:', err);
    res.status(500).json({ error: 'Gagal memuat hasil asesmen.' });
  }
});

// Student detail review if teacher allowed showAnswersToStudent
router.get('/results/:sessionId/review', async (req: AuthRequest, res) => {
  try {
    const studentId = req.authUser!.studentProfile?.id;
    const sessionId = Number(req.params.sessionId);

    const [resRow] = await db
      .select({
        result: assessmentResults,
        showScore: assessments.showScoreToStudent,
        showAnswers: assessments.showAnswersToStudent,
        title: assessments.title,
        subjectName: subjects.name,
      })
      .from(assessmentResults)
      .innerJoin(assessments, eq(assessmentResults.assessmentId, assessments.id))
      .innerJoin(subjects, eq(assessments.subjectId, subjects.id))
      .where(
        and(
          eq(assessmentResults.sessionId, sessionId),
          eq(assessmentResults.studentId, studentId || -1)
        )
      )
      .limit(1);

    if (!resRow || !resRow.showScore || !resRow.showAnswers) {
      res.status(403).json({ error: 'Pembahasan soal belum dipublikasikan oleh guru.' });
      return;
    }

    const ansRows = await db
      .select({
        questionId: studentAnswers.questionId,
        answerPayload: studentAnswers.answerPayload,
        isCorrect: studentAnswers.isCorrect,
        finalScore: studentAnswers.finalScore,
        maxScore: studentAnswers.maxScore,
        graderNote: studentAnswers.graderNote,
        prompt: questions.prompt,
        questionType: questions.questionType,
        explanation: questions.explanation,
        correctAnswer: questions.correctAnswer,
      })
      .from(studentAnswers)
      .innerJoin(questions, eq(studentAnswers.questionId, questions.id))
      .where(eq(studentAnswers.sessionId, sessionId));

    const qIds = ansRows.map((a) => a.questionId);
    const opts =
      qIds.length > 0
        ? await db
            .select()
            .from(questionOptions)
            .where(inArray(questionOptions.questionId, qIds))
            .orderBy(asc(questionOptions.sortOrder))
        : [];

    res.json({
      title: resRow.title,
      subjectName: resRow.subjectName,
      result: resRow.result,
      items: ansRows.map((a) => ({
        ...a,
        options: opts.filter((o) => o.questionId === a.questionId),
      })),
    });
  } catch (err) {
    console.error('Review error:', err);
    res.status(500).json({ error: 'Gagal memuat pembahasan.' });
  }
});

export default router;
