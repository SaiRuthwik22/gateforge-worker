// ─── Main Worker Loop ───────────────────────────────────────────────────────
// Perpetual loop: generate → hold → publish → repeat.
// Uses BullMQ for job scheduling and Gemini API for question generation.

import { SUBJECTS } from './config/subjects.js';
import { buildPrompt, calculateBatchDistribution } from './generator/promptBuilder.js';
import { callGemini, ALL_KEYS_QUOTA_EXHAUSTED } from './generator/geminiClient.js';
import { validateBatch } from './generator/validator.js';
import {
  createJob, updateJobStatus, insertStagedQuestions,
  publishStagedQuestions, getNextSetNumber,
  cleanupOldJobs, cleanupStagedQuestions, getStagedCount
} from './db/jobs.js';
import { invalidateSetCache, seedSetCache } from './cache/redis.js';
import { getState, setState, calculateNextPublishAt } from './state.js';
import prisma from './db/prisma.js';
import { getTotalSets, getDeferPublishToSchedule } from './config/runtime.js';

const BATCH_SIZE = parseInt(process.env.QUESTIONS_PER_BATCH || '5', 10);

/**
 * Run the full generation cycle for one set
 */
export async function runGenerationCycle() {
  try {
    // Determine which set to generate
    const totalSets = getTotalSets();
    const setNumber = await getNextSetNumber(totalSets);

    console.log(`\n${'═'.repeat(60)}`);
    console.log(`[Worker] Starting generation cycle for Set ${setNumber}`);
    console.log(`${'═'.repeat(60)}\n`);

    setState('GENERATING', { setNumber, questionsStaged: 0, error: null });

    // Clean up previous staging data for this set
    await cleanupOldJobs(setNumber);
    await cleanupStagedQuestions(setNumber);

    let totalGenerated = 0;

    // Sequential generation across all 12 subjects in fixed order
    for (const subject of SUBJECTS) {
      setState('GENERATING', { currentSubject: subject.code });

      console.log(`\n[Worker] Generating ${subject.questionsPerSet} questions for ${subject.name} (${subject.model})`);

      // Create job record
      const job = await createJob(setNumber, subject.code, subject.questionsPerSet);
      await updateJobStatus(job.id, { status: 'in_progress', modelUsed: subject.model });

      let subjectGenerated = 0;
      const numBatches = Math.ceil(subject.questionsPerSet / BATCH_SIZE);

      for (let batchIdx = 0; batchIdx < numBatches; batchIdx++) {
        let batchSuccess = false;
        const MAX_BATCH_RETRIES = 2; // Total 3 attempts (1 original + 2 retries)

        for (let attempt = 0; attempt <= MAX_BATCH_RETRIES; attempt++) {
          if (attempt > 0) {
            console.log(`[Worker] Retrying ${subject.code} batch ${batchIdx + 1} (Retry ${attempt}/${MAX_BATCH_RETRIES})...`);
            await new Promise(resolve => setTimeout(resolve, 5000)); // 5s delay
          }

          // Calculate what this batch needs
          const distribution = calculateBatchDistribution(subject, batchIdx, BATCH_SIZE);

          // Build the prompt
          const { systemInstruction, prompt } = buildPrompt({
            setNumber,
            subject,
            batchIndex: batchIdx,
            questionsNeeded: distribution.questionsNeeded,
            marksDistribution: distribution.marksDistribution,
            typeDistribution: distribution.typeDistribution,
            modelName: subject.model
          });

          // Call Gemini
          setState('GENERATING', { 
            currentSubject: `${subject.code} batch ${batchIdx + 1}/${numBatches}${attempt > 0 ? ` (Retry ${attempt})` : ''}` 
          });

          const result = await callGemini(systemInstruction, prompt, subject.model, subject.code);

          if (!result.success) {
            console.error(`[Worker] Gemini call failed for ${subject.code} batch ${batchIdx + 1}:`, result.error);

            // If ALL 3 API keys are quota-exhausted → stop everything (no retries)
            if (result.error === ALL_KEYS_QUOTA_EXHAUSTED) {
              console.log('[Worker] ✗ All 3 API keys quota-exhausted. Stopping all API calls.');
              setState('HOLDING', {
                error: 'All API keys quota-exhausted. Will retry next day.',
                questionsStaged: totalGenerated
              });
              calculateNextPublishAt();
              return { success: false, totalGenerated, reason: 'all_keys_quota_exhausted' };
            }
            
            // For other errors, continue to next retry attempt
            continue; 
          }

          // Validate the response
          setState('VALIDATING', { currentSubject: subject.code });

          const validation = validateBatch(result.data, {
            setNumber,
            subjectCode: subject.code,
            modelName: result.modelUsed
          });

          if (!validation.valid) {
            console.error(`[Worker] Validation failed for ${subject.code} batch ${batchIdx + 1} (Attempt ${attempt + 1}):`, validation.errors);
            continue; // Continue to next retry attempt
          }

          if (validation.errors.length > 0) {
            console.warn(`[Worker] Partial validation issues:`, validation.errors);
          }

          // Insert validated questions to staging
          await insertStagedQuestions(validation.data);
          subjectGenerated += validation.data.length;
          totalGenerated += validation.data.length;

          setState('GENERATING', { questionsStaged: totalGenerated });

          console.log(`[Worker] ✓ ${subject.code} batch ${batchIdx + 1}: ${validation.data.length} questions staged (total: ${totalGenerated})`);
          batchSuccess = true;
          break; // Exit retry loop
        }

        if (!batchSuccess) {
          console.error(`[Worker] ✗ Failed to generate ${subject.code} batch ${batchIdx + 1} after ${MAX_BATCH_RETRIES + 1} attempts.`);
        }
      }

      // Checkpoint: mark subject job as done or failed
      const jobStatus = subjectGenerated >= subject.questionsPerSet ? 'done' : (subjectGenerated > 0 ? 'done' : 'failed');
      await updateJobStatus(job.id, {
        status: jobStatus,
        questionsGenerated: subjectGenerated,
        errorLog: subjectGenerated < subject.questionsPerSet
          ? `Generated ${subjectGenerated}/${subject.questionsPerSet} questions`
          : null
      });

      console.log(`[Worker] ${subject.code}: ${subjectGenerated}/${subject.questionsPerSet} questions ✓`);
    }

    console.log(`\n[Worker] Generation complete: ${totalGenerated} questions staged for Set ${setNumber}`);

    // Enter HOLDING state — questions staged, waiting for publish
    setState('HOLDING', {
      questionsStaged: totalGenerated,
      currentSubject: null
    });
    calculateNextPublishAt();

    return { success: true, totalGenerated, setNumber };

  } catch (err) {
    console.error('[Worker] Generation cycle failed:', err);
    setState('FAILED', { error: err.message });
    return { success: false, totalGenerated: 0, reason: err.message };
  }
}

/**
 * Publish staged questions: staging → live, invalidate + seed Redis cache
 */
export async function publishQuestions() {
  const state = getState();
  const setNumber = state.currentSetNumber;

  if (!setNumber) {
    console.error('[Worker] No set number to publish');
    return false;
  }

  try {
    setState('PUBLISHING', { currentSubject: null });

    console.log(`\n[Worker] Publishing Set ${setNumber}...`);

    // 1. Move staging → live in DB
    const { published, subjectBreakdown } = await publishStagedQuestions(setNumber);
    console.log(`[Worker] Published ${published} questions to live`);

    // 2. Invalidate old Redis cache
    await invalidateSetCache(setNumber);

    // 3. Fetch fresh live questions
    const liveQuestions = await prisma.question.findMany({
      where: { set_number: setNumber, is_staged: false, is_active: true }
    });

    // 4. Seed Redis with fresh data
    const meta = {
      set_number: setNumber,
      title: `GATE CS Mock Test — Set ${setNumber}`,
      total_questions: liveQuestions.length,
      total_marks: 100,
      is_ready: true,
      generated_date: new Date().toISOString(),
      subject_breakdown: subjectBreakdown
    };

    await seedSetCache(setNumber, liveQuestions, meta);

    // 5. Mark as completed
    setState('COMPLETED', {
      lastPublishedAt: new Date().toISOString(),
      questionsStaged: 0
    });

    console.log(`[Worker] ✓ Set ${setNumber} published and cached successfully\n`);
    return true;

  } catch (err) {
    console.error('[Worker] Publish failed:', err);
    setState('FAILED', { error: err.message });
    return false;
  }
}

/**
 * Full worker cycle: generate all sets → publish each → done
 */
export async function startWorkerLoop() {
  let totalSets = getTotalSets();
  const deferPublish = getDeferPublishToSchedule();
  if (deferPublish && totalSets > 1) {
    console.warn(
      '[Worker] DEFER_PUBLISH_TO_SCHEDULE with TOTAL_SETS>1 would overwrite in-memory state before earlier sets publish. Using TOTAL_SETS=1 for this run.'
    );
    totalSets = 1;
  }
  console.log(
    `[Worker] Starting worker — ${totalSets} set(s); defer scheduled publish=${deferPublish}`
  );
  setState('IDLE');


  for (let setIdx = 0; setIdx < totalSets; setIdx++) {
    // Generate one set
    const result = await runGenerationCycle();

    if (!result.success) {
      // ALL keys exhausted → stop the entire loop, no more sets today
      if (result.reason === 'all_keys_quota_exhausted') {
        console.log('[Worker] ✗ All API keys exhausted. Stopping worker loop. Will retry next day.');
        break;
      }
      console.log(`[Worker] Set generation failed: ${result.reason}. Continuing to next set...`);
      continue;
    }

    if (deferPublish) {
      console.log(
        `[Worker] Set ${result.setNumber} staged — waiting for cron/manual publish (DEFER_PUBLISH_TO_SCHEDULE)`
      );
    } else {
      console.log(`[Worker] Auto-publishing Set ${result.setNumber}...`);
      const published = await publishQuestions();
      if (published) {
        console.log(`[Worker] ✓ Set ${result.setNumber} published. Moving to next set.`);
      } else {
        console.log(`[Worker] Set ${result.setNumber} publish failed. Continuing...`);
      }
    }

    // Small delay between sets to avoid rate limits
    await new Promise(resolve => setTimeout(resolve, 5000));
  }

  const final = getState();
  if (deferPublish && final.current === 'HOLDING' && final.questionsStaged > 0) {
    console.log(
      `\n[Worker] ✓ Generation finished; ${final.questionsStaged} question(s) staged for set ${final.currentSetNumber} — awaiting cron/manual publish\n`
    );
    calculateNextPublishAt();
    return;
  }

  console.log(`\n[Worker] ✓ All ${totalSets} sets generated and published!`);
  setState('COMPLETED', { questionsStaged: 0 });
  calculateNextPublishAt();
}

