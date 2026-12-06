import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'super_admin' | 'wakasek' | 'guru' | 'peserta_didik'
  name: text('name').notNull(),
  description: text('description').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. schools
export const schools = pgTable('schools', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  npsn: text('npsn').default(''),
  address: text('address').notNull(),
  village: text('village').default(''),
  district: text('district').default(''),
  regency: text('regency').default(''),
  province: text('province').default(''),
  postalCode: text('postal_code').default(''),
  phone: text('phone').default(''),
  email: text('email').default(''),
  website: text('website').default(''),
  principalName: text('principal_name').default(''),
  principalNip: text('principal_nip').default(''),
  educationLevel: text('education_level').default('SMP').notNull(),
  logoData: text('logo_data'),
  logoMime: text('logo_mime'),
  kopLine1: text('kop_line1').default('PEMERINTAH KABUPATEN SUMEDANG'),
  kopLine2: text('kop_line2').default('DINAS PENDIDIKAN'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID (nullable for username/password-only school accounts)
    roleId: integer('role_id')
      .references(() => roles.id)
      .notNull(),
    username: text('username').notNull().unique(),
    email: text('email').unique(),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    canUseSharedBank: boolean('can_use_shared_bank').default(true).notNull(),
    extraPermissions: jsonb('extra_permissions').$type<string[]>().default([]).notNull(),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_role_id').on(table.roleId)]
);

// Supporting persistent sessions table for username/password Bearer auth
export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent').default(''),
    ipAddress: text('ip_address').default(''),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_user_sessions_user_id').on(table.userId)]
);

// 4. academic_years
export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // e.g. 2026/2027
  startDate: text('start_date').default(''),
  endDate: text('end_date').default(''),
  isActive: boolean('is_active').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. semesters
export const semesters = pgTable(
  'semesters',
  {
    id: serial('id').primaryKey(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(), // 'Ganjil' | 'Genap'
    isActive: boolean('is_active').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_semesters_year_name').on(table.academicYearId, table.name),
  ]
);

// 6. classes (rombongan belajar)
export const classes = pgTable(
  'classes',
  {
    id: serial('id').primaryKey(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(), // e.g. VII A, VIII B, IX C
    gradeLevel: text('grade_level').notNull(), // 'VII' | 'VIII' | 'IX'
    homeroomTeacherName: text('homeroom_teacher_name').default(''),
    capacity: integer('capacity').default(32),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_classes_grade').on(table.gradeLevel)]
);

// 7. subjects (mata pelajaran)
export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  gradeLevels: jsonb('grade_levels').$type<string[]>().default(['VII', 'VIII', 'IX']).notNull(),
  kkm: doublePrecision('kkm').default(75).notNull(),
  description: text('description').default(''),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. teachers
export const teachers = pgTable('teachers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  nip: text('nip').default(''),
  fullName: text('full_name').notNull(),
  gender: text('gender').default('L'), // 'L' | 'P'
  phone: text('phone').default(''),
  subjectIds: jsonb('subject_ids').$type<number[]>().default([]).notNull(),
  status: text('status').default('aktif').notNull(), // 'aktif' | 'nonaktif'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. students
export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    nis: text('nis').default(''),
    nisn: text('nisn').default(''),
    fullName: text('full_name').notNull(),
    gender: text('gender').default('L').notNull(), // 'L' | 'P'
    classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
    status: text('status').default('aktif').notNull(), // 'aktif' | 'nonaktif' | 'lulus' | 'pindah'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_students_class_id').on(table.classId)]
);

// 10. learning_objectives (Tujuan Pembelajaran)
export const learningObjectives = pgTable(
  'learning_objectives',
  {
    id: serial('id').primaryKey(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    gradeLevel: text('grade_level').notNull(), // 'VII' | 'VIII' | 'IX'
    semesterName: text('semester_name').notNull(), // 'Ganjil' | 'Genap'
    code: text('code').notNull(),
    chapter: text('chapter').default(''),
    description: text('description').notNull(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_lo_subject').on(table.subjectId)]
);

// 11. question_banks
export const questionBanks = pgTable(
  'question_banks',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    gradeLevel: text('grade_level').notNull(), // 'VII' | 'VIII' | 'IX'
    semesterName: text('semester_name').notNull(), // 'Ganjil' | 'Genap'
    description: text('description').default(''),
    visibility: text('visibility').default('private').notNull(), // 'private' | 'shared'
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_qb_owner').on(table.ownerId),
    index('idx_qb_subject').on(table.subjectId),
  ]
);

// 12. questions
export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    bankId: integer('bank_id')
      .references(() => questionBanks.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    learningObjectiveId: integer('learning_objective_id').references(
      () => learningObjectives.id,
      { onDelete: 'set null' }
    ),
    gradeLevel: text('grade_level').notNull(),
    semesterName: text('semester_name').notNull(),
    chapter: text('chapter').default(''),
    indicator: text('indicator').default(''),
    cognitiveLevel: text('cognitive_level').default(''), // 'L1'|'L2'|'L3'|'C1'..'C6'
    questionType: text('question_type').notNull(), // 'pg'|'pg_kompleks'|'benar_salah'|'menjodohkan'|'isian_singkat'|'uraian'
    difficulty: text('difficulty').default('sedang').notNull(), // 'mudah'|'sedang'|'sulit'
    prompt: text('prompt').notNull(),
    tableData: jsonb('table_data').$type<{ headers: string[]; rows: string[][] } | null>(),
    correctAnswer: jsonb('correct_answer').$type<unknown>(),
    scoringMethod: text('scoring_method').default('exact').notNull(), // 'exact'|'partial'|'proportional'
    explanation: text('explanation').default(''),
    weight: doublePrecision('weight').default(1).notNull(),
    caseSensitive: boolean('case_sensitive').default(false).notNull(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_q_bank').on(table.bankId),
    index('idx_q_subject').on(table.subjectId),
    index('idx_q_type').on(table.questionType),
  ]
);

// 13. question_options
export const questionOptions = pgTable(
  'question_options',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(), // A, B, C, D, E or 1, 2, 3
    content: text('content').notNull(),
    matchTarget: text('match_target').default(''), // used for 'menjodohkan'
    isCorrect: boolean('is_correct').default(false).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
  },
  (table) => [index('idx_qo_question').on(table.questionId)]
);

// 14. question_media
export const questionMedia = pgTable(
  'question_media',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    mediaType: text('media_type').notNull(), // 'image' | 'audio'
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').default(0).notNull(),
    dataBase64: text('data_base64').notNull(),
    caption: text('caption').default(''),
    uploadedBy: integer('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_qm_question').on(table.questionId)]
);

// 15. scoring_rubrics
export const scoringRubrics = pgTable(
  'scoring_rubrics',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    criteria: text('criteria').notNull(),
    description: text('description').default(''),
    maxScore: doublePrecision('max_score').default(1).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
  },
  (table) => [index('idx_sr_question').on(table.questionId)]
);

// 16. assessment_blueprints (Kisi-Kisi Asesmen)
export interface BlueprintRow {
  id: string;
  questionNumber: string;
  learningObjectiveId?: number | null;
  learningObjectiveText: string;
  chapter: string;
  indicator: string;
  cognitiveLevel: string;
  questionType: string;
  difficulty: string;
  weight: number;
}

export const assessmentBlueprints = pgTable(
  'assessment_blueprints',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, {
      onDelete: 'set null',
    }),
    semesterId: integer('semester_id').references(() => semesters.id, {
      onDelete: 'set null',
    }),
    gradeLevel: text('grade_level').notNull(),
    assessmentCategory: text('assessment_category').default('formatif').notNull(),
    notes: text('notes').default(''),
    items: jsonb('items').$type<BlueprintRow[]>().default([]).notNull(),
    createdBy: integer('created_by')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_bp_creator').on(table.createdBy)]
);

// 17. assessments
export const assessments = pgTable(
  'assessments',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    category: text('category').notNull(), // 'formatif' | 'sumatif'
    subType: text('sub_type').notNull(), // 'Kuis', 'Latihan', 'Tes Harian', 'ATS', 'AAS', 'AAT', custom...
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, {
      onDelete: 'set null',
    }),
    semesterId: integer('semester_id').references(() => semesters.id, {
      onDelete: 'set null',
    }),
    gradeLevel: text('grade_level').notNull(), // 'VII' | 'VIII' | 'IX'
    teacherId: integer('teacher_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blueprintId: integer('blueprint_id').references(() => assessmentBlueprints.id, {
      onDelete: 'set null',
    }),
    topics: text('topics').default(''),
    instructions: text('instructions').default(
      'Bacalah setiap soal dengan teliti sebelum menjawab. Pastikan seluruh soal terjawab sebelum menekan tombol Selesai dan Kumpulkan.'
    ),
    questionCount: integer('question_count').default(0).notNull(),
    durationMinutes: integer('duration_minutes').default(60).notNull(),
    startTime: timestamp('start_time'),
    endTime: timestamp('end_time'),
    entryToleranceMinutes: integer('entry_tolerance_minutes').default(15).notNull(),
    submissionDeadline: timestamp('submission_deadline'),
    allowEarlyView: boolean('allow_early_view').default(true).notNull(),
    allowLateSubmit: boolean('allow_late_submit').default(false).notNull(),
    shuffleQuestions: boolean('shuffle_questions').default(false).notNull(),
    shuffleOptions: boolean('shuffle_options').default(false).notNull(),
    maxScore: doublePrecision('max_score').default(100).notNull(),
    passingScore: doublePrecision('passing_score').default(75).notNull(),
    scoringSystem: text('scoring_system').default('weighted_100').notNull(), // 'weighted_100' | 'raw_sum'
    pgKompleksMethod: text('pg_kompleks_method').default('partial').notNull(), // 'exact' | 'partial' | 'proportional'
    token: text('token').default(''),
    requireToken: boolean('require_token').default(false).notNull(),
    maxAttempts: integer('max_attempts').default(1).notNull(),
    singleDevice: boolean('single_device').default(true).notNull(),
    autoSubmitOnTimeout: boolean('auto_submit_on_timeout').default(true).notNull(),
    showScoreToStudent: boolean('show_score_to_student').default(false).notNull(),
    showAnswersToStudent: boolean('show_answers_to_student').default(false).notNull(),
    status: text('status').default('draft').notNull(), // 'draft'|'pending_approval'|'approved'|'returned'|'published'|'ongoing'|'completed'|'archived'
    approvalNote: text('approval_note').default(''),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at'),
    targetMode: text('target_mode').default('classes').notNull(), // 'classes' | 'grade' | 'students'
    targetClassIds: jsonb('target_class_ids').$type<number[]>().default([]).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_assess_teacher').on(table.teacherId),
    index('idx_assess_subject').on(table.subjectId),
    index('idx_assess_status').on(table.status),
  ]
);

// 18. assessment_questions
export const assessmentQuestions = pgTable(
  'assessment_questions',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    sortOrder: integer('sort_order').default(1).notNull(),
    weight: doublePrecision('weight').default(1).notNull(),
    isRandomPool: boolean('is_random_pool').default(false).notNull(),
  },
  (table) => [
    uniqueIndex('uq_aq_assessment_question').on(table.assessmentId, table.questionId),
    index('idx_aq_assessment').on(table.assessmentId),
  ]
);

// 19. assessment_schedules
export const assessmentSchedules = pgTable(
  'assessment_schedules',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    sessionName: text('session_name').default('Sesi 1').notNull(),
    roomName: text('room_name').default('Ruang CBT 1').notNull(),
    proctorName: text('proctor_name').default(''),
    scheduleDate: text('schedule_date').notNull(), // YYYY-MM-DD
    startTime: text('start_time').notNull(), // HH:mm
    endTime: text('end_time').notNull(), // HH:mm
    classIds: jsonb('class_ids').$type<number[]>().default([]).notNull(),
    notes: text('notes').default(''),
    isJointExam: boolean('is_joint_exam').default(false).notNull(),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_sched_assessment').on(table.assessmentId)]
);

// 20. assessment_participants
export const assessmentParticipants = pgTable(
  'assessment_participants',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    scheduleId: integer('schedule_id').references(() => assessmentSchedules.id, {
      onDelete: 'set null',
    }),
    roomName: text('room_name').default(''),
    sessionName: text('session_name').default(''),
    status: text('status').default('not_started').notNull(), // 'not_started'|'in_progress'|'submitted'|'reset'
    extraAttempts: integer('extra_attempts').default(0).notNull(),
    attendanceStatus: text('attendance_status').default('belum_hadir').notNull(), // 'belum_hadir'|'hadir'|'izin'|'sakit'|'alpa'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_ap_assessment_student').on(table.assessmentId, table.studentId),
    index('idx_ap_student').on(table.studentId),
  ]
);

// 21. assessment_sessions
export const assessmentSessions = pgTable(
  'assessment_sessions',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    attemptNumber: integer('attempt_number').default(1).notNull(),
    questionOrder: jsonb('question_order').$type<number[]>().default([]).notNull(),
    optionOrders: jsonb('option_orders').$type<Record<string, number[]>>().default({}).notNull(),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    lastSavedAt: timestamp('last_saved_at').defaultNow().notNull(),
    submittedAt: timestamp('submitted_at'),
    expiresAt: timestamp('expires_at').notNull(),
    elapsedSeconds: integer('elapsed_seconds').default(0).notNull(),
    status: text('status').default('in_progress').notNull(), // 'in_progress'|'submitted'|'auto_submitted'|'expired'|'reset'
    tabSwitchCount: integer('tab_switch_count').default(0).notNull(),
    activityEvents: jsonb('activity_events')
      .$type<Array<{ time: string; type: string; detail?: string }>>()
      .default([])
      .notNull(),
    deviceInfo: text('device_info').default(''),
    ipAddress: text('ip_address').default(''),
    submissionIdempotencyKey: text('submission_idempotency_key'),
  },
  (table) => [
    index('idx_as_assessment_student').on(table.assessmentId, table.studentId),
    uniqueIndex('uq_as_attempt').on(table.assessmentId, table.studentId, table.attemptNumber),
  ]
);

// 22. student_answers
export const studentAnswers = pgTable(
  'student_answers',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => assessmentSessions.id, { onDelete: 'cascade' })
      .notNull(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    answerPayload: jsonb('answer_payload').$type<unknown>(),
    isFlagged: boolean('is_flagged').default(false).notNull(),
    isCorrect: boolean('is_correct'),
    autoScore: doublePrecision('auto_score'),
    manualScore: doublePrecision('manual_score'),
    finalScore: doublePrecision('final_score'),
    maxScore: doublePrecision('max_score').default(1).notNull(),
    graderNote: text('grader_note').default(''),
    gradedBy: integer('graded_by').references(() => users.id, { onDelete: 'set null' }),
    gradedAt: timestamp('graded_at'),
    savedAt: timestamp('saved_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_sa_session_question').on(table.sessionId, table.questionId),
    index('idx_sa_assessment_student').on(table.assessmentId, table.studentId),
  ]
);

// 23. assessment_results
export const assessmentResults = pgTable(
  'assessment_results',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    sessionId: integer('session_id')
      .references(() => assessmentSessions.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
    totalQuestions: integer('total_questions').default(0).notNull(),
    answeredCount: integer('answered_count').default(0).notNull(),
    unansweredCount: integer('unanswered_count').default(0).notNull(),
    correctCount: integer('correct_count').default(0).notNull(),
    wrongCount: integer('wrong_count').default(0).notNull(),
    manualPendingCount: integer('manual_pending_count').default(0).notNull(),
    rawScore: doublePrecision('raw_score').default(0).notNull(),
    maxPossibleScore: doublePrecision('max_possible_score').default(0).notNull(),
    finalScore: doublePrecision('final_score').default(0).notNull(),
    achievementPct: doublePrecision('achievement_pct').default(0).notNull(),
    isPassed: boolean('is_passed').default(false).notNull(),
    status: text('status').default('graded').notNull(), // 'pending_grading'|'graded'|'published'
    calculatedAt: timestamp('calculated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_ar_assessment').on(table.assessmentId),
    index('idx_ar_student').on(table.studentId),
    index('idx_ar_class').on(table.classId),
  ]
);

// 24. item_analysis
export const itemAnalysis = pgTable(
  'item_analysis',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    totalResponses: integer('total_responses').default(0).notNull(),
    correctCount: integer('correct_count').default(0).notNull(),
    wrongCount: integer('wrong_count').default(0).notNull(),
    unansweredCount: integer('unanswered_count').default(0).notNull(),
    correctPct: doublePrecision('correct_pct').default(0).notNull(),
    wrongPct: doublePrecision('wrong_pct').default(0).notNull(),
    difficultyIndex: doublePrecision('difficulty_index').default(0).notNull(),
    difficultyCategory: text('difficulty_category').default('Belum cukup data').notNull(),
    discriminationIndex: doublePrecision('discrimination_index'),
    discriminationCategory: text('discrimination_category').default('Belum cukup data').notNull(),
    optionDistribution: jsonb('option_distribution')
      .$type<Record<string, number>>()
      .default({})
      .notNull(),
    recommendation: text('recommendation').default('').notNull(),
    calculatedAt: timestamp('calculated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_ia_assessment_question').on(table.assessmentId, table.questionId)]
);

// 25. activity_logs
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    userName: text('user_name').default('Sistem').notNull(),
    userRole: text('user_role').default('system').notNull(),
    action: text('action').notNull(),
    module: text('module').notNull(),
    entityType: text('entity_type').default(''),
    entityId: text('entity_id').default(''),
    details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
    ipAddress: text('ip_address').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_logs_created_at').on(table.createdAt)]
);

// 26. application_settings
export const applicationSettings = pgTable('application_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: jsonb('setting_value').$type<unknown>().notNull(),
  description: text('description').default(''),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
