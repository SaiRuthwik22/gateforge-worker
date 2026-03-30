// ─── BullMQ Scheduler ───────────────────────────────────────────────────────
// Uses BullMQ with Redis for reliable job scheduling.
// Fires daily publish at 23:30 UTC (5:00 AM IST) and generation thereafter.

import { Queue, Worker as BullWorker } from 'bullmq';
import { getRedis } from './cache/redis.js';
import { publishQuestions, runGenerationCycle } from './worker.js';
import { getState, setState } from './state.js';
import cron from 'node-cron';
import prisma from './db/prisma.js';
import {
  getPublishHourUtc,
  getPublishMinuteUtc,
  utcScheduleToIstClockString,
  getDeferPublishToSchedule
} from './config/runtime.js';

let publishQueue = null;
let generateQueue = null;

/**
 * Initialize BullMQ queues and workers
 */
export function setupScheduler() {
  const connection = {
    host: new URL(process.env.REDIS_URL).hostname,
    port: parseInt(new URL(process.env.REDIS_URL).port || '6379', 10),
    password: new URL(process.env.REDIS_URL).password || undefined,
    tls: process.env.REDIS_URL?.startsWith('rediss://') ? {} : undefined
  };

  // ─── Publish Queue ──────────────────────────────────────────
  publishQueue = new Queue('gateforge-publish', { connection });

  const publishWorker = new BullWorker('gateforge-publish', async (job) => {
    console.log(`[Scheduler] Publish job triggered: ${job.id}`);
    const currentState = getState();

    if (currentState.current === 'HOLDING' && currentState.questionsStaged > 0) {
      const success = await publishQuestions();
      if (success) {
        console.log('[Scheduler] Publish complete. Worker is now idle.');
      }
    } else {
      console.log(`[Scheduler] Skipping publish — state is ${currentState.current}, staged: ${currentState.questionsStaged}`);
    }
  }, { connection, concurrency: 1 });

  publishWorker.on('failed', (job, err) => {
    console.error(`[Scheduler] Publish job failed:`, err.message);
  });

  // ─── Generate Queue ─────────────────────────────────────────
  generateQueue = new Queue('gateforge-generate', { connection });

  const generateWorker = new BullWorker('gateforge-generate', async (job) => {
    console.log(`[Scheduler] Generate job triggered: ${job.id}`);
    const currentState = getState();

    if (currentState.current === 'IDLE' || currentState.current === 'COMPLETED' || currentState.current === 'FAILED') {
      await runGenerationCycle();
    } else {
      console.log(`[Scheduler] Skipping generate — state is ${currentState.current}`);
    }
  }, { connection, concurrency: 1 });

  generateWorker.on('failed', (job, err) => {
    console.error(`[Scheduler] Generate job failed:`, err.message);
  });

  // ─── Cron Schedule ──────────────────────────────────────────
  // Wall clock in UTC (Render runs Node in UTC). Default 23:30 UTC = 05:00 IST.
  // For 17:00 IST → set PUBLISH_HOUR_UTC=11 PUBLISH_MINUTE_UTC=30 on Render.
  const publishHour = getPublishHourUtc();
  const publishMinute = getPublishMinuteUtc();
  const istClock = utcScheduleToIstClockString(publishHour, publishMinute);

  if (getDeferPublishToSchedule()) {
    console.log('[Scheduler] DEFER_PUBLISH_TO_SCHEDULE=true — staged sets publish on cron/manual only');
  } else {
    console.warn(
      '[Scheduler] DEFER_PUBLISH_TO_SCHEDULE is off — worker auto-publishes after generation; ' +
        'daily cron only runs if something is still in HOLDING (staged). ' +
        'For a fixed wall-clock publish, set DEFER_PUBLISH_TO_SCHEDULE=true.'
    );
  }

  cron.schedule(`${publishMinute} ${publishHour} * * *`, async () => {
    console.log('[Scheduler] Cron triggered: adding publish job to queue');
    await publishQueue.add('daily-publish', {
      triggeredAt: new Date().toISOString(),
      type: 'scheduled'
    }, {
      removeOnComplete: 10,
      removeOnFail: 50
    });
  }, {
    timezone: 'UTC'
  });

  // Keep Neon DB awake (runs every 4 minutes to beat 5min suspend)
  cron.schedule('*/4 * * * *', async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      console.log('[Scheduler] DB keep-alive ping successful');
    } catch (err) {
      console.error('[Scheduler] DB keep-alive ping failed:', err.message);
    }
  });

  console.log(
    `[Scheduler] Cron set: ${publishHour}:${String(publishMinute).padStart(2, '0')} UTC daily ` +
      `(≈ ${istClock} IST); service must stay running (Render: avoid spin-down or use Cron Job to hit /trigger)`
  );
  console.log('[Scheduler] BullMQ queues initialized');

  return { publishQueue, generateQueue };
}

/**
 * Manually trigger a publish or regenerate via POST /trigger
 */
export async function manualTrigger(action) {
  if (action === 'publish') {
    await publishQueue.add('manual-publish', {
      triggeredAt: new Date().toISOString(),
      type: 'manual'
    }, {
      removeOnComplete: 10,
      removeOnFail: 50
    });
    return { queued: true, action: 'publish' };
  }

  if (action === 'regenerate') {
    await generateQueue.add('manual-generate', {
      triggeredAt: new Date().toISOString(),
      type: 'manual'
    }, {
      removeOnComplete: 10,
      removeOnFail: 50
    });
    return { queued: true, action: 'regenerate' };
  }

  return { queued: false, error: `Unknown action: ${action}` };
}
