// ─── Worker HTTP Server ─────────────────────────────────────────────────────
// Lightweight Fastify server for health/status/trigger endpoints.

import Fastify from 'fastify';
import { getState } from './state.js';
import { getJobsForCycle } from './db/jobs.js';
import { isPipelineRunning, setPipelineRunning } from './scheduler.js';
import { runDailyPipeline } from './worker.js';
import { getProgress } from './progress.js';
import { getRpdStats } from './generator/geminiClient.js';

/**
 * Create and configure the Fastify server
 */
export function createServer() {
  const app = Fastify({
    logger: true
  });

  // ─── GET /health ───────────────────────────────────────────
  app.get('/health', async () => {
    return { status: 'ok', service: 'gateforge-worker', timestamp: new Date().toISOString() };
  });

  // ─── GET /status ───────────────────────────────────────────
  app.get('/status', async () => {
    const state = getState();
    const progress = await getProgress();
    return {
      state: state.current,
      currentSetNumber: state.currentSetNumber,
      questionsStaged: state.questionsStaged,
      currentSubject: state.currentSubject,
      lastPublishedAt: state.lastPublishedAt,
      nextPublishAt: state.nextPublishAt,
      cycleStartedAt: state.cycleStartedAt,
      error: state.error,
      pipelineRunning: isPipelineRunning(),
      progress: progress || null,
      rpdStats: getRpdStats()
    };
  });

  // ─── GET /jobs ─────────────────────────────────────────────
  app.get('/jobs', async () => {
    const state = getState();
    if (!state.currentSetNumber) {
      return { jobs: [], message: 'No active generation cycle' };
    }
    const jobs = await getJobsForCycle(state.currentSetNumber);
    return { setNumber: state.currentSetNumber, jobs };
  });

  // ─── GET /manual/trigger ────────────────────────────────────
  // Browser-friendly manual trigger for testing
  app.get('/manual/trigger', async (request, reply) => {
    if (isPipelineRunning()) {
      return reply.status(409).send({ error: 'Pipeline already running' });
    }

    // Fire and forget — return immediately
    setPipelineRunning(true);
    runDailyPipeline(false).catch(err => {
      console.error('[Trigger] Pipeline error:', err);
    }).finally(() => {
      setPipelineRunning(false);
    });

    return { triggered: true, message: 'Pipeline started' };
  });

  // ─── GET /manual/resume ────────────────────────────────────
  // Resume interrupted pipeline
  app.get('/manual/resume', async (request, reply) => {
    if (isPipelineRunning()) {
      return reply.status(409).send({ error: 'Pipeline already running' });
    }

    setPipelineRunning(true);
    runDailyPipeline(true).catch(err => {
      console.error('[Resume] Pipeline error:', err);
    }).finally(() => {
      setPipelineRunning(false);
    });

    return { triggered: true, message: 'Pipeline resuming from last checkpoint' };
  });

  // ─── GET /history ──────────────────────────────────────────
  app.get('/history', async () => {
    const state = getState();
    return { transitions: state.history.slice(-20) };
  });

  return app;
}
