// ─── Worker Entry Point ─────────────────────────────────────────────────────
// Boots HTTP server, cron scheduler, and keep-alives. NO generation on startup.

import 'dotenv/config';
import { createServer } from './server.js';
import { setupScheduler } from './scheduler.js';
import { connectRedis } from './cache/redis.js';
import { calculateNextPublishAt } from './state.js';
import { startKeepAlive } from './db/prisma.js';
import {
  getPublishHourUtc,
  getPublishMinuteUtc,
  utcScheduleToIstClockString
} from './config/runtime.js';

const PORT = parseInt(process.env.PORT || '3001', 10);

async function main() {
  console.log('╔══════════════════════════════════════════╗');
  console.log('║      GATEForge Worker — Starting...      ║');
  console.log('╚══════════════════════════════════════════╝');

  try {
    // 1. Connect to Redis (Upstash)
    await connectRedis();
    console.log('[Boot] Redis connected');

    // 2. Start DB keep-alive pings (prevents Neon free-tier suspension)
    startKeepAlive();

    // 3. Calculate next publish time
    const nextPublish = calculateNextPublishAt();
    const ph = getPublishHourUtc();
    const pm = getPublishMinuteUtc();
    const ist = utcScheduleToIstClockString(ph, pm);
    console.log(
      `[Boot] Next publish at: ${nextPublish.toISOString()} (cron ${ph}:${String(pm).padStart(2, '0')} UTC ≈ ${ist} IST)`
    );

    // 4. Setup cron scheduler (checks for orphaned pipelines + registers cron)
    await setupScheduler();
    console.log('[Boot] Scheduler initialized');

    // 5. Start HTTP server
    const server = createServer();
    await server.listen({ port: PORT, host: '0.0.0.0' });
    console.log(`[Boot] HTTP server listening on port ${PORT}`);

    // 6. Render Keep-Alive Self-Ping (14 min interval)
    const externalUrl = process.env.RENDER_EXTERNAL_URL || process.env.KEEP_ALIVE_URL;
    if (externalUrl) {
      console.log(`[Boot] Self-ping → ${externalUrl}/health every 14 min`);
      setInterval(() => {
        fetch(`${externalUrl}/health`)
          .then(res => console.log(`[Keep-Alive] Pinged. Status: ${res.status}`))
          .catch(err => console.error('[Keep-Alive] Self-ping failed:', err.message));
      }, 14 * 60 * 1000);
    } else {
      console.log('[Boot] No RENDER_EXTERNAL_URL set. Self-ping disabled.');
    }

    // ─── NO generation on boot ───────────────────────────────
    console.log('\n[Boot] ✓ GATEForge Worker ready. Waiting for cron or manual trigger.');
    console.log('[Boot] Trigger: GET /manual/trigger');
    console.log('[Boot] Resume:  GET /manual/resume\n');

  } catch (err) {
    console.error('[Boot] Fatal error:', err);
    process.exit(1);
  }
}

// Graceful shutdown
async function shutdown(signal) {
  console.log(`[Shutdown] ${signal} received. Cleaning up...`);
  try {
    const { stopKeepAlive } = await import('./db/prisma.js');
    const { disconnectRedis } = await import('./cache/redis.js');
    stopKeepAlive();
    await disconnectRedis();
    const prisma = (await import('./db/prisma.js')).default;
    await prisma.$disconnect();
    console.log('[Shutdown] All connections closed.');
  } catch (err) {
    console.error('[Shutdown] Cleanup error:', err.message);
  }
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

main();
