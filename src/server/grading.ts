import { db } from '../db/index.ts';
import {
  assessmentQuestions,
  assessmentResults,
  assessments,
  assessmentSessions,
  itemAnalysis,
  questionOptions,
  questions,
  studentAnswers,
  students,
} from '../db/schema.ts';
import { and, eq, inArray } from 'drizzle-orm';

interface OptionRow {
  id: number;
  questionId: number;
  label: string;
  content: string;
  matchTarget: string | null;
  isCorrect: boolean;
  sortOrder: number;
}

export interface AutoGradeOutcome {
  isAnswered: boolean;
  isCorrect: boolean | null;
  score: number | null; // null for uraian (manual grading)
  requiresManual: boolean;
}

function normalizeText(val: unknown, caseSensitive: boolean): string {
  const s = String(val ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return caseSensitive ? s : s.toLowerCase();
}

export function evaluateObjectiveAnswer(
  question: {
    questionType: string;
    correctAnswer: unknown;
    scoringMethod: string;
    caseSensitive: boolean;
  },
  options: OptionRow[],
  answerPayload: unknown,
  weight: number,
  assessmentPgKompleksMethod?: string
): AutoGradeOutcome {
  const qType = question.questionType;

  // Check if unanswered
  if (answerPayload === null || answerPayload === undefined) {
    return {
      isAnswered: false,
      isCorrect: qType === 'uraian' ? null : false,
      score: qType === 'uraian' ? 0 : 0,
      requiresManual: qType === 'uraian',
    };
  }

  if (qType === 'uraian') {
    const text =
      typeof answerPayload === 'string'
        ? answerPayload.trim()
        : typeof answerPayload === 'object' && answerPayload !== null && 'text' in answerPayload
          ? String((answerPayload as { text?: string }).text ?? '').trim()
          : '';
    return {
      isAnswered: text.length > 0,
      isCorrect: null,
      score: null,
      requiresManual: true,
    };
  }

  // 1. Pilihan Ganda (single selection)
  if (qType === 'pg') {
    const selected =
      typeof answerPayload === 'object' && answerPayload !== null && 'optionId' in answerPayload
        ? Number((answerPayload as { optionId: number }).optionId)
        : typeof answerPayload === 'number'
          ? answerPayload
          : typeof answerPayload === 'string'
            ? answerPayload.trim()
            : '';

    if (selected === '' || (typeof selected === 'number' && Number.isNaN(selected))) {
      return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
    }

    const correctOpt = options.find((o) => o.isCorrect);
    if (!correctOpt) {
      return { isAnswered: true, isCorrect: false, score: 0, requiresManual: false };
    }

    const matched =
      typeof selected === 'number'
        ? selected === correctOpt.id
        : selected.toUpperCase() === correctOpt.label.toUpperCase() ||
          selected === String(correctOpt.id);

    return {
      isAnswered: true,
      isCorrect: matched,
      score: matched ? weight : 0,
      requiresManual: false,
    };
  }

  // 2. Pilihan Ganda Kompleks (multiple selection)
  if (qType === 'pg_kompleks') {
    const rawArr = Array.isArray(answerPayload)
      ? answerPayload
      : typeof answerPayload === 'object' && answerPayload !== null && 'optionIds' in answerPayload
        ? (answerPayload as { optionIds?: unknown[] }).optionIds || []
        : [];
    const selectedIds = new Set(rawArr.map((x) => Number(x)).filter((n) => !Number.isNaN(n)));
    if (selectedIds.size === 0) {
      return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
    }

    const correctIds = new Set(options.filter((o) => o.isCorrect).map((o) => o.id));
    if (correctIds.size === 0) {
      return { isAnswered: true, isCorrect: false, score: 0, requiresManual: false };
    }

    let truePos = 0;
    let falsePos = 0;
    for (const sid of selectedIds) {
      if (correctIds.has(sid)) truePos++;
      else falsePos++;
    }

    const isExact = truePos === correctIds.size && falsePos === 0;
    const method = assessmentPgKompleksMethod || question.scoringMethod || 'partial';

    let score = 0;
    if (method === 'exact') {
      score = isExact ? weight : 0;
    } else if (method === 'proportional') {
      // Score proportional to correct picks without going below 0 (penalizes wrong picks gently)
      const ratio = Math.max(0, (truePos - falsePos * 0.5) / correctIds.size);
      score = Number((ratio * weight).toFixed(2));
    } else {
      // 'partial': (truePos - falsePos) / totalCorrect, clamped 0..1
      const ratio = Math.max(0, (truePos - falsePos) / correctIds.size);
      score = Number((ratio * weight).toFixed(2));
    }

    return {
      isAnswered: true,
      isCorrect: isExact,
      score,
      requiresManual: false,
    };
  }

  // 3. Benar-Salah (supports single boolean OR multi-statement map)
  if (qType === 'benar_salah') {
    if (options.length >= 2 && options.some((o) => o.label !== 'B' && o.label !== 'S')) {
      // Multi-statement Benar/Salah: payload = { [optionId]: 'benar' | 'salah' | boolean }
      const map =
        typeof answerPayload === 'object' && answerPayload !== null
          ? (answerPayload as Record<string, unknown>)
          : {};
      const entries = Object.entries(map).filter(
        ([, v]) => v !== '' && v !== null && v !== undefined
      );
      if (entries.length === 0) {
        return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
      }
      let correctCount = 0;
      for (const opt of options) {
        const val = map[String(opt.id)];
        const boolVal =
          val === true || val === 'benar' || val === 'Benar' || val === 'B' || val === 'true';
        const isSet = val !== undefined && val !== null && val !== '';
        if (isSet && boolVal === opt.isCorrect) {
          correctCount++;
        }
      }
      const allCorrect = correctCount === options.length;
      const ratio =
        question.scoringMethod === 'exact'
          ? allCorrect
            ? 1
            : 0
          : correctCount / options.length;
      return {
        isAnswered: true,
        isCorrect: allCorrect,
        score: Number((ratio * weight).toFixed(2)),
        requiresManual: false,
      };
    } else {
      // Single Benar/Salah statement
      const rawVal =
        typeof answerPayload === 'object' && answerPayload !== null && 'value' in answerPayload
          ? (answerPayload as { value: unknown }).value
          : answerPayload;
      if (rawVal === '' || rawVal === null || rawVal === undefined) {
        return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
      }
      const selectedBool =
        rawVal === true ||
        String(rawVal).toLowerCase() === 'benar' ||
        String(rawVal).toLowerCase() === 'true' ||
        String(rawVal).toUpperCase() === 'B';

      let expectedBool = true;
      if (typeof question.correctAnswer === 'boolean') {
        expectedBool = question.correctAnswer;
      } else if (typeof question.correctAnswer === 'string') {
        expectedBool =
          question.correctAnswer.toLowerCase() === 'benar' ||
          question.correctAnswer.toLowerCase() === 'true' ||
          question.correctAnswer.toUpperCase() === 'B';
      } else {
        const benarOpt = options.find(
          (o) => o.label.toUpperCase() === 'B' || o.content.toLowerCase() === 'benar'
        );
        if (benarOpt) expectedBool = benarOpt.isCorrect;
      }

      const matched = selectedBool === expectedBool;
      return {
        isAnswered: true,
        isCorrect: matched,
        score: matched ? weight : 0,
        requiresManual: false,
      };
    }
  }

  // 4. Menjodohkan: payload = { pairs: { [optionId]: chosenMatchTarget } } or { [optionId]: chosenMatchTarget }
  if (qType === 'menjodohkan') {
    const rawMap =
      typeof answerPayload === 'object' && answerPayload !== null && 'pairs' in answerPayload
        ? (answerPayload as { pairs?: Record<string, string> }).pairs || {}
        : typeof answerPayload === 'object' && answerPayload !== null
          ? (answerPayload as Record<string, string>)
          : {};

    const answeredKeys = Object.entries(rawMap).filter(([, v]) => String(v ?? '').trim() !== '');
    if (answeredKeys.length === 0) {
      return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
    }

    const totalPairs = options.filter((o) => (o.matchTarget || '').trim() !== '').length;
    if (totalPairs === 0) {
      return { isAnswered: true, isCorrect: false, score: 0, requiresManual: false };
    }

    let matchedCount = 0;
    for (const opt of options) {
      const expected = (opt.matchTarget || '').trim();
      if (!expected) continue;
      const chosen = String(rawMap[String(opt.id)] ?? '').trim();
      if (chosen.toLowerCase() === expected.toLowerCase()) {
        matchedCount++;
      }
    }

    const allCorrect = matchedCount === totalPairs;
    const ratio =
      question.scoringMethod === 'exact'
        ? allCorrect
          ? 1
          : 0
        : matchedCount / totalPairs;

    return {
      isAnswered: true,
      isCorrect: allCorrect,
      score: Number((ratio * weight).toFixed(2)),
      requiresManual: false,
    };
  }

  // 5. Isian Singkat: supports multiple alternative correct answers
  if (qType === 'isian_singkat') {
    const rawText =
      typeof answerPayload === 'string'
        ? answerPayload
        : typeof answerPayload === 'object' && answerPayload !== null && 'text' in answerPayload
          ? String((answerPayload as { text?: string }).text ?? '')
          : '';
    if (!rawText.trim()) {
      return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
    }

    const studentNorm = normalizeText(rawText, question.caseSensitive);
    let acceptedList: string[] = [];
    if (Array.isArray(question.correctAnswer)) {
      acceptedList = question.correctAnswer.map(String);
    } else if (typeof question.correctAnswer === 'string') {
      acceptedList = question.correctAnswer.split(/[|;]/).map((s) => s.trim());
    } else if (
      typeof question.correctAnswer === 'object' &&
      question.correctAnswer !== null &&
      'answers' in question.correctAnswer
    ) {
      acceptedList = ((question.correctAnswer as { answers?: string[] }).answers || []).map(String);
    }

    const matched = acceptedList
      .filter((a) => a.trim().length > 0)
      .some((a) => normalizeText(a, question.caseSensitive) === studentNorm);

    return {
      isAnswered: true,
      isCorrect: matched,
      score: matched ? weight : 0,
      requiresManual: false,
    };
  }

  return { isAnswered: false, isCorrect: false, score: 0, requiresManual: false };
}

export async function gradeAndCalculateSession(sessionId: number) {
  const [session] = await db
    .select()
    .from(assessmentSessions)
    .where(eq(assessmentSessions.id, sessionId))
    .limit(1);

  if (!session) {
    throw new Error('Sesi asesmen tidak ditemukan.');
  }

  const [assessment] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.id, session.assessmentId))
    .limit(1);

  if (!assessment) {
    throw new Error('Asesmen tidak ditemukan.');
  }

  const [student] = await db
    .select()
    .from(students)
    .where(eq(students.id, session.studentId))
    .limit(1);

  const aqRows = await db
    .select({
      questionId: assessmentQuestions.questionId,
      weight: assessmentQuestions.weight,
      sortOrder: assessmentQuestions.sortOrder,
    })
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, assessment.id));

  const qIds =
    session.questionOrder.length > 0
      ? session.questionOrder
      : aqRows.map((r) => r.questionId);

  if (qIds.length === 0) {
    const [emptyRes] = await db
      .insert(assessmentResults)
      .values({
        assessmentId: assessment.id,
        sessionId: session.id,
        studentId: session.studentId,
        classId: student?.classId ?? null,
        totalQuestions: 0,
        answeredCount: 0,
        unansweredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        manualPendingCount: 0,
        rawScore: 0,
        maxPossibleScore: 0,
        finalScore: 0,
        achievementPct: 0,
        isPassed: false,
        status: assessment.showScoreToStudent ? 'published' : 'graded',
        calculatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: assessmentResults.sessionId,
        set: { calculatedAt: new Date() },
      })
      .returning();
    return emptyRes;
  }

  const weightMap = new Map<number, number>();
  for (const r of aqRows) {
    weightMap.set(r.questionId, r.weight);
  }

  const qRows = await db
    .select()
    .from(questions)
    .where(inArray(questions.id, qIds));

  const optRows = await db
    .select()
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, qIds));

  const optionsByQ = new Map<number, OptionRow[]>();
  for (const opt of optRows) {
    const list = optionsByQ.get(opt.questionId) || [];
    list.push(opt);
    optionsByQ.set(opt.questionId, list);
  }

  const ansRows = await db
    .select()
    .from(studentAnswers)
    .where(eq(studentAnswers.sessionId, session.id));

  const ansByQ = new Map<number, (typeof ansRows)[number]>();
  for (const a of ansRows) {
    ansByQ.set(a.questionId, a);
  }

  let answeredCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let manualPendingCount = 0;
  let rawScore = 0;
  let maxPossibleScore = 0;

  for (const q of qRows) {
    const weight = weightMap.get(q.id) ?? q.weight ?? 1;
    maxPossibleScore += weight;

    const existingAns = ansByQ.get(q.id);
    const opts = optionsByQ.get(q.id) || [];

    const outcome = evaluateObjectiveAnswer(
      q,
      opts,
      existingAns?.answerPayload ?? null,
      weight,
      assessment.pgKompleksMethod
    );

    if (outcome.isAnswered) answeredCount++;

    if (q.questionType === 'uraian') {
      const hasManual = existingAns?.manualScore !== null && existingAns?.manualScore !== undefined;
      if (hasManual) {
        const mScore = Math.max(0, Math.min(weight, existingAns!.manualScore!));
        rawScore += mScore;
        const isCorrectEssay = mScore >= weight * 0.7;
        if (isCorrectEssay) correctCount++;
        else if (outcome.isAnswered) wrongCount++;

        await db
          .update(studentAnswers)
          .set({
            finalScore: mScore,
            maxScore: weight,
            isCorrect: isCorrectEssay,
          })
          .where(eq(studentAnswers.id, existingAns!.id));
      } else {
        manualPendingCount++;
        if (existingAns) {
          await db
            .update(studentAnswers)
            .set({
              autoScore: null,
              finalScore: outcome.isAnswered ? null : 0,
              maxScore: weight,
              isCorrect: null,
            })
            .where(eq(studentAnswers.id, existingAns.id));
        } else {
          await db
            .insert(studentAnswers)
            .values({
              sessionId: session.id,
              assessmentId: assessment.id,
              studentId: session.studentId,
              questionId: q.id,
              answerPayload: null,
              isFlagged: false,
              isCorrect: null,
              autoScore: null,
              manualScore: null,
              finalScore: 0,
              maxScore: weight,
            })
            .onConflictDoNothing();
        }
      }
    } else {
      // Objective question
      const autoScore = outcome.score ?? 0;
      const finalScore =
        existingAns?.manualScore !== null && existingAns?.manualScore !== undefined
          ? existingAns.manualScore
          : autoScore;
      rawScore += finalScore;

      if (outcome.isAnswered) {
        if (outcome.isCorrect) correctCount++;
        else wrongCount++;
      }

      if (existingAns) {
        await db
          .update(studentAnswers)
          .set({
            isCorrect: outcome.isCorrect,
            autoScore,
            finalScore,
            maxScore: weight,
          })
          .where(eq(studentAnswers.id, existingAns.id));
      } else {
        await db
          .insert(studentAnswers)
          .values({
            sessionId: session.id,
            assessmentId: assessment.id,
            studentId: session.studentId,
            questionId: q.id,
            answerPayload: null,
            isFlagged: false,
            isCorrect: false,
            autoScore: 0,
            finalScore: 0,
            maxScore: weight,
          })
          .onConflictDoNothing();
      }
    }
  }

  const totalQuestions = qRows.length;
  const unansweredCount = Math.max(0, totalQuestions - answeredCount);
  const ratio = maxPossibleScore > 0 ? rawScore / maxPossibleScore : 0;
  const finalScore =
    assessment.scoringSystem === 'raw_sum'
      ? Number(rawScore.toFixed(2))
      : Number((ratio * assessment.maxScore).toFixed(2));
  const achievementPct = Number((ratio * 100).toFixed(2));
  const isPassed = finalScore >= assessment.passingScore;
  const resultStatus =
    manualPendingCount > 0
      ? 'pending_grading'
      : assessment.showScoreToStudent
        ? 'published'
        : 'graded';

  const [savedResult] = await db
    .insert(assessmentResults)
    .values({
      assessmentId: assessment.id,
      sessionId: session.id,
      studentId: session.studentId,
      classId: student?.classId ?? null,
      totalQuestions,
      answeredCount,
      unansweredCount,
      correctCount,
      wrongCount,
      manualPendingCount,
      rawScore: Number(rawScore.toFixed(2)),
      maxPossibleScore: Number(maxPossibleScore.toFixed(2)),
      finalScore,
      achievementPct,
      isPassed,
      status: resultStatus,
      calculatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: assessmentResults.sessionId,
      set: {
        classId: student?.classId ?? null,
        totalQuestions,
        answeredCount,
        unansweredCount,
        correctCount,
        wrongCount,
        manualPendingCount,
        rawScore: Number(rawScore.toFixed(2)),
        maxPossibleScore: Number(maxPossibleScore.toFixed(2)),
        finalScore,
        achievementPct,
        isPassed,
        status: resultStatus,
        calculatedAt: new Date(),
      },
    })
    .returning();

  return savedResult;
}

export async function recalculateItemAnalysis(assessmentId: number) {
  const results = await db
    .select()
    .from(assessmentResults)
    .where(eq(assessmentResults.assessmentId, assessmentId));

  // Keep latest result per student
  const latestByStudent = new Map<number, (typeof results)[number]>();
  for (const r of results) {
    const prev = latestByStudent.get(r.studentId);
    if (!prev || r.calculatedAt > prev.calculatedAt) {
      latestByStudent.set(r.studentId, r);
    }
  }
  const uniqueResults = Array.from(latestByStudent.values()).sort(
    (a, b) => b.finalScore - a.finalScore
  );

  const aqRows = await db
    .select()
    .from(assessmentQuestions)
    .where(eq(assessmentQuestions.assessmentId, assessmentId));

  if (aqRows.length === 0) return [];

  const sessionIds = uniqueResults.map((r) => r.sessionId);
  const allAnswers =
    sessionIds.length > 0
      ? await db
          .select()
          .from(studentAnswers)
          .where(
            and(
              eq(studentAnswers.assessmentId, assessmentId),
              inArray(studentAnswers.sessionId, sessionIds)
            )
          )
      : [];

  const qIds = aqRows.map((a) => a.questionId);
  const optRows = await db
    .select()
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, qIds));
  const optLabelById = new Map<number, string>();
  for (const o of optRows) {
    optLabelById.set(o.id, o.label);
  }

  const totalN = uniqueResults.length;
  const groupSize = totalN >= 4 ? Math.max(1, Math.round(totalN * 0.27)) : 0;
  const upperSessions = new Set(uniqueResults.slice(0, groupSize).map((r) => r.sessionId));
  const lowerSessions = new Set(
    uniqueResults.slice(Math.max(0, totalN - groupSize)).map((r) => r.sessionId)
  );

  const output = [];
  for (const aq of aqRows) {
    const qAnswers = allAnswers.filter((a) => a.questionId === aq.questionId);
    let correct = 0;
    let wrong = 0;
    let unanswered = 0;
    let upperRatioSum = 0;
    let lowerRatioSum = 0;
    const dist: Record<string, number> = {};

    for (const sess of uniqueResults) {
      const a = qAnswers.find((x) => x.sessionId === sess.sessionId);
      const hasPayload =
        a &&
        a.answerPayload !== null &&
        a.answerPayload !== undefined &&
        JSON.stringify(a.answerPayload) !== '""' &&
        JSON.stringify(a.answerPayload) !== '[]' &&
        JSON.stringify(a.answerPayload) !== '{}';

      if (!hasPayload) {
        unanswered++;
        dist['Kosong'] = (dist['Kosong'] || 0) + 1;
      } else if (a.isCorrect) {
        correct++;
      } else if (a.isCorrect === false) {
        wrong++;
      } else {
        // Essay pending grading
        const pct = a.maxScore > 0 && a.finalScore !== null ? a.finalScore / a.maxScore : 0;
        if (pct >= 0.7) correct++;
        else wrong++;
      }

      // Distribution for PG / PG Kompleks
      if (hasPayload && a) {
        const p = a.answerPayload;
        if (typeof p === 'object' && p !== null && 'optionId' in p) {
          const lbl = optLabelById.get(Number((p as { optionId: number }).optionId)) || '?';
          dist[lbl] = (dist[lbl] || 0) + 1;
        } else if (typeof p === 'object' && p !== null && 'optionIds' in p) {
          for (const oid of (p as { optionIds?: number[] }).optionIds || []) {
            const lbl = optLabelById.get(Number(oid)) || '?';
            dist[lbl] = (dist[lbl] || 0) + 1;
          }
        }
      }

      const itemRatio =
        a && a.maxScore > 0 && a.finalScore !== null
          ? Math.max(0, Math.min(1, a.finalScore / a.maxScore))
          : 0;
      if (upperSessions.has(sess.sessionId)) upperRatioSum += itemRatio;
      if (lowerSessions.has(sess.sessionId)) lowerRatioSum += itemRatio;
    }

    const correctPct = totalN > 0 ? Number(((correct / totalN) * 100).toFixed(2)) : 0;
    const wrongPct = totalN > 0 ? Number(((wrong / totalN) * 100).toFixed(2)) : 0;
    const pVal = totalN > 0 ? Number((correct / totalN).toFixed(3)) : 0;

    let diffCat = 'Belum cukup data';
    if (totalN > 0) {
      if (pVal > 0.7) diffCat = 'Mudah';
      else if (pVal >= 0.3) diffCat = 'Sedang';
      else diffCat = 'Sulit';
    }

    let dVal: number | null = null;
    let dCat = 'Minimal 4 peserta';
    if (groupSize > 0) {
      dVal = Number(((upperRatioSum - lowerRatioSum) / groupSize).toFixed(3));
      if (dVal >= 0.4) dCat = 'Sangat Baik';
      else if (dVal >= 0.3) dCat = 'Baik';
      else if (dVal >= 0.2) dCat = 'Cukup';
      else if (dVal >= 0) dCat = 'Kurang';
      else dCat = 'Negatif (Perlu Ganti)';
    }

    let recommendation = 'Belum ada respons peserta.';
    if (totalN > 0 && totalN < 4) {
      recommendation =
        pVal < 0.3
          ? 'Banyak peserta belum tepat; pantau kembali setelah jumlah peserta mencukupi.'
          : 'Data masih terbatas (< 4 peserta) untuk menghitung daya pembeda.';
    } else if (dVal !== null) {
      if (dVal >= 0.3 && pVal >= 0.25 && pVal <= 0.85) {
        recommendation = 'Pertahankan — soal layak masuk bank soal unggulan.';
      } else if (dVal < 0) {
        recommendation = 'Tinjau ulang kunci jawaban atau ganti soal (daya pembeda negatif).';
      } else if (dVal < 0.2) {
        recommendation = 'Revisi redaksi soal dan pengecoh untuk meningkatkan daya pembeda.';
      } else if (pVal > 0.85) {
        recommendation = 'Soal terlalu mudah; tingkatkan kompleksitas stimulus bila diperlukan.';
      } else if (pVal < 0.25) {
        recommendation = 'Soal sangat sulit; periksa kesesuaian dengan materi dan tujuan pembelajaran.';
      } else {
        recommendation = 'Cukup baik; pertimbangkan penyempurnaan minor pada pengecoh.';
      }
    }

    const [row] = await db
      .insert(itemAnalysis)
      .values({
        assessmentId,
        questionId: aq.questionId,
        totalResponses: totalN,
        correctCount: correct,
        wrongCount: wrong,
        unansweredCount: unanswered,
        correctPct,
        wrongPct,
        difficultyIndex: pVal,
        difficultyCategory: diffCat,
        discriminationIndex: dVal,
        discriminationCategory: dCat,
        optionDistribution: dist,
        recommendation,
        calculatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [itemAnalysis.assessmentId, itemAnalysis.questionId],
        set: {
          totalResponses: totalN,
          correctCount: correct,
          wrongCount: wrong,
          unansweredCount: unanswered,
          correctPct,
          wrongPct,
          difficultyIndex: pVal,
          difficultyCategory: diffCat,
          discriminationIndex: dVal,
          discriminationCategory: dCat,
          optionDistribution: dist,
          recommendation,
          calculatedAt: new Date(),
        },
      })
      .returning();

    output.push(row);
  }

  return output;
}
