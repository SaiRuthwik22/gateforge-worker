// ─── Cron Scheduler ─────────────────────────────────────────────────────────
// Simple cron-triggered daily pipeline. No BullMQ — uses a for-loop with Redis
// progress tracking for ordered batch processing and crash recovery.

import cron from 'node-cron';
import { runDailyPipeline } from './worker.js';
import { getProgress } from './progress.js';
import {
  getPublishHourUtc,
  getPublishMinuteUtc,
  utcScheduleToIstClockString
} from './config/runtime.js';

// ─── In-memory pipeline lock ─────────────────────────────────────────────────
let pipelineRunning = false;
let pipelineStartedAt = null;
const PIPELINE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour max

/**
 * Check if pipeline is currently running (with 1-hour timeout safety)
 */
export function isPipelineRunning() {
  if (pipelineRunning && Date.now() - pipelineStartedAt > PIPELINE_TIMEOUT_MS) {
    console.warn('[Scheduler] Pipeline lock expired after 1 hour. Releasing.');
    pipelineRunning = false;
    pipelineStartedAt = null;
  }
  return pipelineRunning;
}

export function setPipelineRunning(val) {
  pipelineRunning = val;
  pipelineStartedAt = val ? Date.now() : null;
}

/**
 * Check for interrupted pipelines from previous session on boot
 */
export async function checkAndCleanOrphans() {
  try {
    const progress = await getProgress();
    if (progress && progress.status === 'running') {
      console.log(`[Scheduler] ⚠ Found interrupted pipeline from ${progress.started_at}`);
      console.log(`[Scheduler] Set ${progress.current_set}/${progress.total_sets} was in progress`);
      console.log('[Scheduler] Resume with: POST /trigger/resume { "code": "manualtrigger" }');
    } else {
      console.log('[Scheduler] No orphaned pipeline found.');
    }
  } catch (err) {
    console.warn('[Scheduler] Could not check for orphans:', err.message);
  }
}

/**
 * Setup the daily cron job and run orphan check
 */
export async function setupScheduler() {
  // Check for orphaned pipeline from previous crash
  await checkAndCleanOrphans();

  // Register daily cron
  const publishHour = getPublishHourUtc();
  const publishMinute = getPublishMinuteUtc();
  const istClock = utcScheduleToIstClockString(publishHour, publishMinute);

  cron.schedule(`${publishMinute} ${publishHour} * * *`, async () => {
    console.log('\n[Scheduler] ⏰ Cron triggered: starting daily pipeline');

    if (isPipelineRunning()) {
      console.log('[Scheduler] Pipeline already running. Skipping cron trigger.');
      return;
    }

    try {
      setPipelineRunning(true);
      await runDailyPipeline(false);
    } catch (err) {
      console.error('[Scheduler] Pipeline error:', err);
    } finally {
      setPipelineRunning(false);
    }
  }, { timezone: 'UTC' });

  console.log(
    `[Scheduler] Cron set: ${publishHour}:${String(publishMinute).padStart(2, '0')} UTC daily ` +
    `(≈ ${istClock} IST)`
  );
}
