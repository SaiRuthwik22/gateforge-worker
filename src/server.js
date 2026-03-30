// ─── Worker HTTP Server ─────────────────────────────────────────────────────
// Lightweight Fastify server for health/status/jobs/trigger endpoints.

import Fastify from 'fastify';
import { getState } from './state.js';
import { getJobsForCycle } from './db/jobs.js';
import { manualTrigger } from './scheduler.js';
import { getRpdStats } from './generator/geminiClient.js';
import { isProduction } from './config/runtime.js';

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
    return {
      state: state.current,
      currentSetNumber: state.currentSetNumber,
      questionsStaged: state.questionsStaged,
      currentSubject: state.currentSubject,
      lastPublishedAt: state.lastPublishedAt,
      nextPublishAt: state.nextPublishAt,
      cycleStartedAt: state.cycleStartedAt,
      error: state.error,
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

  // ─── POST /trigger ─────────────────────────────────────────
  app.post('/trigger', async (request, reply) => {
    const expectedSecret = process.env.TRIGGER_SECRET_KEY;
    if (isProduction() && !expectedSecret) {
      return reply.status(503).send({
        error: 'TRIGGER_SECRET_KEY must be set in production to use /trigger'
      });
    }

    const secret = request.headers['x-trigger-secret'] || request.headers['authorization'];
    if (expectedSecret && secret !== expectedSecret && secret !== `Bearer ${expectedSecret}`) {
      return reply.status(403).send({ error: 'Invalid trigger secret' });
    }

    const { action } = request.body || {};
    if (!action || !['publish', 'regenerate'].includes(action)) {
      return reply.status(400).send({
        error: 'Invalid action. Must be "publish" or "regenerate"'
      });
    }

    const result = await manualTrigger(action);
    return result;
  });

  // ─── GET /history ──────────────────────────────────────────
  app.get('/history', async () => {
    const state = getState();
    return { transitions: state.history.slice(-20) };
  });

  return app;
}
