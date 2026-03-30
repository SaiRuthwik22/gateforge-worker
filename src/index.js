// ─── Worker Entry Point ─────────────────────────────────────────────────────
// Starts HTTP server, initializes BullMQ scheduler, and launches worker loop.

import 'dotenv/config';
import { createServer } from './server.js';
import { setupScheduler } from './scheduler.js';
import { startWorkerLoop } from './worker.js';
import { connectRedis } from './cache/redis.js';
import { calculateNextPublishAt } from './state.js';
import { startKeepAlive } from './db/prisma.js';
import {
  getPublishHourUtc,
  getPublishMinuteUtc,
  utcScheduleToIstClockString,
  getDeferPublishToSchedule
} from './config/runtime.js';

const PORT = parseInt(process.env.PORT || '3001', 10);

async function main() {
  console.log('╔══════════════════════════════════════════╗');
  console.log('║      GATEForge Worker — Starting...      ║');
  console.log('╚══════════════════════════════════════════╝');

  try {
    // 1. Connect to Redis
    await connectRedis();
    console.log('[Boot] Redis connected');

    // 1b. Start DB keep-alive pings (prevents Neon free-tier suspension)
    startKeepAlive();

    // 2. Calculate next publish time (matches PUBLISH_HOUR_UTC / PUBLISH_MINUTE_UTC)
    const nextPublish = calculateNextPublishAt();
    const ph = getPublishHourUtc();
    const pm = getPublishMinuteUtc();
    const ist = utcScheduleToIstClockString(ph, pm);
    console.log(
      `[Boot] Next publish at: ${nextPublish.toISOString()} (cron ${ph}:${String(pm).padStart(2, '0')} UTC ≈ ${ist} IST)`
    );
    if (getDeferPublishToSchedule()) {
      console.log('[Boot] DEFER_PUBLISH_TO_SCHEDULE=true — wall-clock publish will promote staging');
    }

    // 3. Setup BullMQ scheduler
    setupScheduler();
    console.log('[Boot] BullMQ scheduler initialized');

    // 4. Start HTTP server
    const server = createServer();
    await server.listen({ port: PORT, host: '0.0.0.0' });
    console.log(`[Boot] HTTP server listening on port ${PORT}`);

    // 4b. Render Keep-Alive Self-Ping
    const externalUrl = process.env.RENDER_EXTERNAL_URL || process.env.KEEP_ALIVE_URL;
    if (externalUrl) {
      console.log(`[Boot] Setup keep-alive ping to ${externalUrl}/health every 14 mins`);
      setInterval(() => {
        fetch(`${externalUrl}/health`)
          .then(res => console.log(`[Keep-Alive] Pinged ${externalUrl}/health. Status: ${res.status}`))
          .catch(err => console.error('[Keep-Alive] Self-ping failed:', err.message));
      }, 14 * 60 * 1000);
    } else {
      console.log('[Boot] No RENDER_EXTERNAL_URL or KEEP_ALIVE_URL set. Self-ping disabled.');
    }

    // 5. Launch worker loop (non-blocking)
    console.log('[Boot] Launching worker loop...');
    startWorkerLoop().catch(err => {
      console.error('[Boot] Worker loop error:', err);
    });

    console.log('\n[Boot] ✓ GATEForge Worker fully started\n');

  } catch (err) {
    console.error('[Boot] Fatal error:', err);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('[Shutdown] SIGTERM received. Shutting down...');
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('[Shutdown] SIGINT received. Shutting down...');
  process.exit(0);
});

main();
