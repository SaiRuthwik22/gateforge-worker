// ─── Generation Jobs DB Operations ──────────────────────────────────────────
// Checkpoint read/write, staging → live publish, set progression.
// All operations use withRetry for Neon free-tier cold start resilience.

import prisma, { withRetry } from './prisma.js';

/**
 * Create a pending generation job for a subject
 */
export async function createJob(setNumber, subject, questionsTarget) {
  return withRetry(() => prisma.generationJob.create({
    data: {
      set_number: setNumber,
      subject,
      status: 'pending',
      questions_target: questionsTarget,
      questions_generated: 0,
      attempts: 0
    }
  }));
}

/**
 * Update job status after generation attempt
 */
export async function updateJobStatus(jobId, { status, questionsGenerated, modelUsed, errorLog }) {
  const data = { status };
  if (questionsGenerated !== undefined) data.questions_generated = questionsGenerated;
  if (modelUsed) data.model_used = modelUsed;
  if (errorLog) data.error_log = errorLog;

  if (status === 'in_progress') {
    data.started_at = new Date();
  }
  if (status === 'done' || status === 'failed') {
    data.completed_at = new Date();
  }

  return withRetry(() => prisma.generationJob.update({
    where: { id: jobId },
    data
  }));
}

/**
 * Increment attempt counter for a job
 */
export async function incrementJobAttempts(jobId) {
  return withRetry(() => prisma.generationJob.update({
    where: { id: jobId },
    data: { attempts: { increment: 1 } }
  }));
}

/**
 * Insert questions into staging (is_staged = true)
 */
export async function insertStagedQuestions(questions) {
  return withRetry(() => prisma.question.createMany({
    data: questions.map(q => ({
      id: q.id,
      set_number: q.set_number,
      subject: q.subject,
      topic: q.topic || null,
      subtopic: q.subtopic || null,
      difficulty: q.difficulty,
      marks: q.marks,
      question_type: q.question_type,
      question_text: q.question_text,
      options: q.options || null,
      correct_answer: q.correct_answer,
      explanation: q.explanation,
      key_refs: q.key_refs || [],
      youtube_queries: q.youtube_queries || [],
      diagram: q.diagram || null,
      negative_marks: q.negative_marks,
      validated: q.validated || false,
      is_staged: true,
      generated_by: q.generated_by || null,
      generated_at: new Date(),
      is_active: true,
      used_count: 0
    })),
    skipDuplicates: true
  }));
}

/**
 * Publish: move staged questions to live for a given set
 */
export async function publishStagedQuestions(setNumber) {
  return withRetry(async () => {
    // 1. Delete old live questions for this set
    await prisma.question.deleteMany({
      where: { set_number: setNumber, is_staged: false }
    });

    // 2. Flip staged → live
    await prisma.question.updateMany({
      where: { set_number: setNumber, is_staged: true },
      data: { is_staged: false }
    });

    // 3. Count questions by subject for breakdown
    const questions = await prisma.question.findMany({
      where: { set_number: setNumber, is_staged: false, is_active: true },
      select: { subject: true }
    });

    const subjectBreakdown = {};
    for (const q of questions) {
      subjectBreakdown[q.subject] = (subjectBreakdown[q.subject] || 0) + 1;
    }

    // 4. Upsert mock_set as ready
    await prisma.mockSet.upsert({
      where: { set_number: setNumber },
      update: {
        is_ready: true,
        generated_date: new Date(),
        total_questions: questions.length,
        subject_breakdown: subjectBreakdown
      },
      create: {
        set_number: setNumber,
        title: `GATE CS Mock Test — Set ${setNumber}`,
        total_questions: questions.length,
        total_marks: 100,
        is_ready: true,
        generated_date: new Date(),
        subject_breakdown: subjectBreakdown
      }
    });

    return { published: questions.length, subjectBreakdown };
  });
}

/**
 * Get the next set number that needs regeneration.
 */
export async function getNextSetNumber(totalSets = 2) {
  return withRetry(async () => {
    const sets = await prisma.mockSet.findMany({
      orderBy: { generated_date: 'asc' }
    });

    const existingNumbers = new Set(sets.map(s => s.set_number));
    for (let i = 1; i <= totalSets; i++) {
      if (!existingNumbers.has(i)) return i;
    }
    return sets[0].set_number;
  });
}

/**
 * Get all jobs for a specific set number cycle
 */
export async function getJobsForCycle(setNumber) {
  return withRetry(() => prisma.generationJob.findMany({
    where: { set_number: setNumber },
    orderBy: { started_at: 'desc' }
  }));
}

/**
 * Get the count of staged questions for a set
 */
export async function getStagedCount(setNumber) {
  return withRetry(() => prisma.question.count({
    where: { set_number: setNumber, is_staged: true }
  }));
}

/**
 * Get the count of staged questions for a specific subject in a set
 */
export async function getStagedCountBySubject(setNumber, subjectCode) {
  return withRetry(() => prisma.question.count({
    where: { set_number: setNumber, subject: subjectCode, is_staged: true }
  }));
}

/**
 * Get live questions for a set
 */
export async function getLiveQuestions(setNumber) {
  return withRetry(() => prisma.question.findMany({
    where: { set_number: setNumber, is_staged: false, is_active: true },
    orderBy: [{ subject: 'asc' }, { marks: 'asc' }]
  }));
}

/**
 * Clean up old jobs for a set before a new generation cycle
 */
export async function cleanupOldJobs(setNumber) {
  return withRetry(() => prisma.generationJob.deleteMany({
    where: { set_number: setNumber }
  }));
}

/**
 * Clean up old staged questions for a set before a new generation cycle
 */
export async function cleanupStagedQuestions(setNumber) {
  return withRetry(() => prisma.question.deleteMany({
    where: { set_number: setNumber, is_staged: true }
  }));
}

/**
 * Purge ALL data from the database — called before each daily generation cycle
 * so old sets are fully replaced by fresh ones.
 */
export async function purgeAllData() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PURGE_IN_PRODUCTION !== 'true') {
    throw new Error(
      'purgeAllData blocked in production. Set ALLOW_PURGE_IN_PRODUCTION=true to confirm.'
    );
  }
  return withRetry(async () => {
    console.log('[DB] Purging all existing data...');
    const deletedAttempts = await prisma.browserAttempt.deleteMany({});
    const deletedQuestions = await prisma.question.deleteMany({});
    const deletedSets = await prisma.mockSet.deleteMany({});
    const deletedJobs = await prisma.generationJob.deleteMany({});
    console.log(`[DB] Purged: ${deletedQuestions.count} questions, ${deletedSets.count} sets, ${deletedJobs.count} jobs, ${deletedAttempts.count} attempts`);
    return {
      questions: deletedQuestions.count,
      sets: deletedSets.count,
      jobs: deletedJobs.count,
      attempts: deletedAttempts.count
    };
  });
}
