// ─── Worker Pipeline ────────────────────────────────────────────────────────
// Pure functions for question generation, validation with retry, and publishing.
// No loops, no state machine flow control. Called by scheduler cron or manual trigger.

import { SUBJECTS } from './config/subjects.js';
import { buildPrompt, calculateBatchDistribution } from './generator/promptBuilder.js';
import { callGemini, ALL_KEYS_QUOTA_EXHAUSTED } from './generator/geminiClient.js';
import { validateBatch } from './generator/validator.js';
import {
  createJob, updateJobStatus, insertStagedQuestions,
  publishStagedQuestions, getNextSetNumber,
  cleanupOldJobs, cleanupStagedQuestions, getStagedCountBySubject
} from './db/jobs.js';
import { invalidateSetCache, seedSetCache } from './cache/redis.js';
import { setState, calculateNextPublishAt } from './state.js';
import prisma, { warmConnection } from './db/prisma.js';
import { getTotalSets } from './config/runtime.js';
import {
  resetProgress, getResumePoint, updateSubjectProgress,
  markSubjectComplete, markSetComplete, markPipelineComplete
} from './progress.js';

const BATCH_SIZE = parseInt(process.env.QUESTIONS_PER_BATCH || '5', 10);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Calculate distribution for a deficit retry (scaled down from full subject)
 */
function calculateDeficitDistribution(subject, questionsNeeded) {
  if (questionsNeeded <= 0) return { questionsNeeded: 0, marksDistribution: { oneMark: 0, twoMark: 0 }, typeDistribution: { MCQ: 0, MSQ: 0, NAT: 0 } };

  const ratio = questionsNeeded / subject.questionsPerSet;
  const oneMark = Math.max(0, Math.round(subject.oneMarkCount * ratio));
  const twoMark = Math.max(0, questionsNeeded - oneMark);

  let mcq = Math.round((subject.questionTypes.MCQ || 0) * ratio);
  let msq = Math.round((subject.questionTypes.MSQ || 0) * ratio);
  let nat = questionsNeeded - mcq - msq;
  if (nat < 0) { mcq += nat; nat = 0; }

  return {
    questionsNeeded,
    marksDistribution: { oneMark, twoMark },
    typeDistribution: { MCQ: mcq, MSQ: msq, NAT: nat }
  };
}

// ─── Core Generation ────────────────────────────────────────────────────────

/**
 * Generate all questions for a single subject with validation retry.
 * Retry logic: original model first, then Flash-Lite for deficit gap-fill.
 */
export async function generateSubjectBatches(subject, setNumber, resumeFromBatch = 0) {
  const numBatches = Math.ceil(subject.questionsPerSet / BATCH_SIZE);
  let subjectGenerated = 0;

  // If resuming, count already staged questions for this subject
  if (resumeFromBatch > 0) {
    subjectGenerated = await getStagedCountBySubject(setNumber, subject.code);
  }

  // Create job record
  const job = await createJob(setNumber, subject.code, subject.questionsPerSet);
  await updateJobStatus(job.id, { status: 'in_progress', modelUsed: subject.model });

  for (let batchIdx = resumeFromBatch; batchIdx < numBatches; batchIdx++) {
    const distribution = calculateBatchDistribution(subject, batchIdx, BATCH_SIZE);
    let remainingNeeded = distribution.questionsNeeded;

    // ── Attempt 1: Subject's assigned model ──────────────────────────────
    setState('GENERATING', {
      currentSubject: `${subject.code} batch ${batchIdx + 1}/${numBatches}`
    });

    const { systemInstruction, prompt } = buildPrompt({
      setNumber, subject, batchIndex: batchIdx,
      questionsNeeded: remainingNeeded,
      marksDistribution: distribution.marksDistribution,
      typeDistribution: distribution.typeDistribution,
      modelName: subject.model
    });

    const result = await callGemini(systemInstruction, prompt, subject.model, subject.code);

    if (!result.success) {
      if (result.error === ALL_KEYS_QUOTA_EXHAUSTED) {
        await updateJobStatus(job.id, { status: 'failed', errorLog: 'All API keys exhausted' });
        return { success: false, generated: subjectGenerated, reason: 'all_keys_quota_exhausted' };
      }
      console.error(`[Worker] ✗ ${subject.code} batch ${batchIdx + 1} failed:`, result.error);
    } else {
      setState('VALIDATING', { currentSubject: subject.code });
      const validation = validateBatch(result.data, {
        setNumber, subjectCode: subject.code, modelName: result.modelUsed
      });

      if (validation.data.length > 0) {
        await insertStagedQuestions(validation.data);
        subjectGenerated += validation.data.length;
        remainingNeeded -= validation.data.length;
        console.log(`[Worker] ✓ ${subject.code} batch ${batchIdx + 1}: ${validation.data.length} questions staged`);
      }

      if (validation.errors.length > 0) {
        console.warn(`[Worker] ⚠ ${subject.code} batch ${batchIdx + 1}: ${validation.errors.length} validation issues`);
      }
    }

    // ── Retry up to 2x with Flash-Lite for deficit ───────────────────────
    for (let retry = 0; retry < 2 && remainingNeeded > 0; retry++) {
      console.log(`[Worker] ↻ Retry ${retry + 1}/2 for ${subject.code} batch ${batchIdx + 1} — need ${remainingNeeded} more (flash-lite)`);
      await sleep(5000);

      const deficitDist = calculateDeficitDistribution(subject, remainingNeeded);
      const { systemInstruction: sysRetry, prompt: promptRetry } = buildPrompt({
        setNumber, subject, batchIndex: batchIdx,
        questionsNeeded: remainingNeeded,
        marksDistribution: deficitDist.marksDistribution,
        typeDistribution: deficitDist.typeDistribution,
        modelName: 'gemini-2.5-flash-lite'
      });

      setState('GENERATING', {
        currentSubject: `${subject.code} batch ${batchIdx + 1} retry ${retry + 1} (flash-lite)`
      });

      const retryResult = await callGemini(sysRetry, promptRetry, 'gemini-2.5-flash-lite', subject.code);

      if (!retryResult.success) {
        if (retryResult.error === ALL_KEYS_QUOTA_EXHAUSTED) {
          await updateJobStatus(job.id, { status: 'failed', errorLog: 'All API keys exhausted during retry' });
          return { success: false, generated: subjectGenerated, reason: 'all_keys_quota_exhausted' };
        }
        continue;
      }

      const retryValidation = validateBatch(retryResult.data, {
        setNumber, subjectCode: subject.code, modelName: retryResult.modelUsed
      });

      if (retryValidation.data.length > 0) {
        await insertStagedQuestions(retryValidation.data);
        subjectGenerated += retryValidation.data.length;
        remainingNeeded -= retryValidation.data.length;
        console.log(`[Worker] ✓ ${subject.code} retry: +${retryValidation.data.length} (need ${remainingNeeded} more)`);
      }
    }

    // Update progress in Upstash after each batch
    const subjectIdx = SUBJECTS.findIndex(s => s.code === subject.code);
    await updateSubjectProgress(setNumber, subjectIdx, batchIdx + 1, numBatches, subjectGenerated);
  }

  // ── Subject-level top-up with Flash-Lite ─────────────────────────────────
  let deficit = subject.questionsPerSet - subjectGenerated;
  if (deficit > 0) {
    console.log(`[Worker] ⚠ ${subject.code} short by ${deficit}. Top-up with flash-lite...`);
    for (let topup = 0; topup < 2 && deficit > 0; topup++) {
      await sleep(5000);

      const deficitDist = calculateDeficitDistribution(subject, deficit);
      const { systemInstruction, prompt } = buildPrompt({
        setNumber, subject, batchIndex: numBatches + topup,
        questionsNeeded: deficit,
        marksDistribution: deficitDist.marksDistribution,
        typeDistribution: deficitDist.typeDistribution,
        modelName: 'gemini-2.5-flash-lite'
      });

      const result = await callGemini(systemInstruction, prompt, 'gemini-2.5-flash-lite', subject.code);

      if (!result.success) {
        if (result.error === ALL_KEYS_QUOTA_EXHAUSTED) break;
        continue;
      }

      const validation = validateBatch(result.data, {
        setNumber, subjectCode: subject.code, modelName: result.modelUsed
      });

      if (validation.data.length > 0) {
        await insertStagedQuestions(validation.data);
        subjectGenerated += validation.data.length;
        deficit -= validation.data.length;
        console.log(`[Worker] ✓ ${subject.code} top-up: +${validation.data.length} (deficit: ${deficit})`);
      }
    }
  }

  // ── Mark subject complete ────────────────────────────────────────────────
  const subjectIdx = SUBJECTS.findIndex(s => s.code === subject.code);
  await markSubjectComplete(setNumber, subjectIdx, subjectGenerated);

  await updateJobStatus(job.id, {
    status: subjectGenerated > 0 ? 'done' : 'failed',
    questionsGenerated: subjectGenerated,
    errorLog: subjectGenerated < subject.questionsPerSet
      ? `Generated ${subjectGenerated}/${subject.questionsPerSet}`
      : null
  });

  console.log(`[Worker] ${subject.code}: ${subjectGenerated}/${subject.questionsPerSet} ✓`);
  return { success: true, generated: subjectGenerated, target: subject.questionsPerSet };
}

// ─── Publish ────────────────────────────────────────────────────────────────

/**
 * Publish a set: staging → live, adjust marks, seed Redis cache
 */
export async function publishSet(setNumber) {
  try {
    setState('PUBLISHING', { currentSubject: null });
    console.log(`\n[Worker] Publishing Set ${setNumber}...`);

    // 1. Move staged → live in DB
    const { published, subjectBreakdown } = await publishStagedQuestions(setNumber);
    console.log(`[Worker] Published ${published} questions to live`);

    // 2. Invalidate old Redis cache
    await invalidateSetCache(setNumber);

    // 3. Fetch fresh live questions
    const liveQuestions = await prisma.question.findMany({
      where: { set_number: setNumber, is_staged: false, is_active: true }
    });

    // 4. Proportional scoring if <65 questions
    const expectedQuestions = 65;
    const actualQuestions = liveQuestions.length;
    const adjustedMarks = actualQuestions < expectedQuestions
      ? Math.round(100 * actualQuestions / expectedQuestions)
      : 100;

    const meta = {
      set_number: setNumber,
      title: `GATE CS Mock Test — Set ${setNumber}`,
      total_questions: actualQuestions,
      total_marks: adjustedMarks,
      is_ready: true,
      generated_date: new Date().toISOString(),
      subject_breakdown: subjectBreakdown,
      is_partial: actualQuestions < expectedQuestions,
    };

    if (actualQuestions < expectedQuestions) {
      meta.note = `${actualQuestions}/${expectedQuestions} questions. Marks scaled to ${adjustedMarks}/100.`;
      console.log(`[Worker] ⚠ Partial set: ${actualQuestions}/${expectedQuestions} questions. Marks adjusted to ${adjustedMarks}.`);
    }

    // 5. Seed Redis cache
    await seedSetCache(setNumber, liveQuestions, meta);

    // 6. Mark set complete in progress tracker
    await markSetComplete(setNumber);

    setState('COMPLETED', {
      lastPublishedAt: new Date().toISOString(),
      questionsStaged: 0
    });

    console.log(`[Worker] ✓ Set ${setNumber} published and cached\n`);
    return true;
  } catch (err) {
    console.error('[Worker] Publish failed:', err);
    setState('FAILED', { error: err.message });
    return false;
  }
}

// ─── Daily Pipeline ─────────────────────────────────────────────────────────

/**
 * Full daily pipeline: purge → generate all sets → publish each set
 * Called by cron scheduler or manual trigger. Supports resume after crash.
 */
export async function runDailyPipeline(isResume = false) {
  const totalSets = getTotalSets();

  try {
    // Pre-warm Neon connection
    await warmConnection();

    if (!isResume) {
      console.log('\n' + '═'.repeat(60));
      console.log('[Pipeline] Starting fresh daily pipeline');
      console.log('═'.repeat(60) + '\n');

      // Reset progress tracker for fresh run
      await resetProgress(totalSets);
      setState('GENERATING', { questionsStaged: 0, error: null });
    } else {
      console.log('\n' + '═'.repeat(60));
      console.log('[Pipeline] Resuming interrupted pipeline');
      console.log('═'.repeat(60) + '\n');
    }

    const resumePoint = isResume ? await getResumePoint() : null;

    for (let setIdx = 1; setIdx <= totalSets; setIdx++) {
      // Skip completed sets on resume
      if (resumePoint && resumePoint.setNumber > setIdx) {
        console.log(`[Pipeline] Set ${setIdx} already complete. Skipping.`);
        continue;
      }

      const setNumber = setIdx;
      setState('GENERATING', { setNumber, questionsStaged: 0, error: null });

      // For fresh run: clean up old data for this set
      if (!isResume || (resumePoint && resumePoint.setNumber !== setIdx)) {
        await cleanupOldJobs(setNumber);
        await cleanupStagedQuestions(setNumber);
      }

      let totalGenerated = 0;
      let allKeysExhausted = false;

      for (let i = 0; i < SUBJECTS.length; i++) {
        // Skip completed subjects on resume
        if (resumePoint && resumePoint.setNumber === setIdx && i < resumePoint.subjectIdx) {
          const existing = await getStagedCountBySubject(setNumber, SUBJECTS[i].code);
          totalGenerated += existing;
          console.log(`[Pipeline] ${SUBJECTS[i].code} already done (${existing} Qs). Skipping.`);
          continue;
        }

        const resumeBatch = (resumePoint && resumePoint.setNumber === setIdx && i === resumePoint.subjectIdx)
          ? resumePoint.batchesDone
          : 0;

        console.log(`\n[Pipeline] ── ${SUBJECTS[i].name} (${SUBJECTS[i].code}) ──`);
        const result = await generateSubjectBatches(SUBJECTS[i], setNumber, resumeBatch);
        totalGenerated += result.generated;
        setState('GENERATING', { questionsStaged: totalGenerated });

        if (!result.success && result.reason === 'all_keys_quota_exhausted') {
          console.log('[Pipeline] ✗ All API keys exhausted. Stopping generation.');
          allKeysExhausted = true;
          break;
        }

        // Small delay between subjects for rate limiting
        await sleep(2000);
      }

      if (allKeysExhausted) {
        setState('FAILED', {
          error: 'All API keys quota-exhausted. Resume or retry next trigger.',
          questionsStaged: totalGenerated
        });
        return;
      }

      console.log(`\n[Pipeline] Set ${setNumber}: ${totalGenerated} questions staged. Publishing...`);
      await publishSet(setNumber);

      // Delay between sets
      if (setIdx < totalSets) {
        console.log('[Pipeline] Waiting before next set...');
        await sleep(5000);
      }
    }

    // All done
    await markPipelineComplete();
    setState('COMPLETED', { questionsStaged: 0 });
    calculateNextPublishAt();
    console.log('\n[Pipeline] ✓ Daily pipeline complete!\n');

  } catch (err) {
    console.error('[Pipeline] Fatal error:', err);
    setState('FAILED', { error: err.message });
  }
}
