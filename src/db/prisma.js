// ─── Prisma Client Singleton ────────────────────────────────────────────────
// Includes keep-alive pings for Neon free-tier (auto-suspends after 5 min idle)
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['warn', 'error'],
});

/**
 * Pre-warm the Neon connection before heavy operations
 */
export async function warmConnection() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log('[Prisma] Connection warmed');
  } catch (e) {
    console.warn('[Prisma] Warm failed, reconnecting...', e.message);
    try {
      await prisma.$disconnect();
      await prisma.$connect();
      console.log('[Prisma] Reconnected after warm failure');
    } catch (e2) {
      console.error('[Prisma] Reconnect failed:', e2.message);
    }
  }
}
// Keep-alive: ping DB every 3 minutes to prevent Neon cold starts
let keepAliveInterval = null;

export function startKeepAlive() {
  if (keepAliveInterval) return;
  keepAliveInterval = setInterval(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (e) {
      console.warn('[Prisma] Keep-alive ping failed, reconnecting...', e.message);
      try {
        await prisma.$disconnect();
        await prisma.$connect();
        console.log('[Prisma] Reconnected after keep-alive failure');
      } catch (e2) {
        console.error('[Prisma] Reconnect also failed:', e2.message);
      }
    }
  }, 3 * 60 * 1000); // Every 3 minutes
  console.log('[Prisma] Keep-alive started (every 3 min)');
}

export function stopKeepAlive() {
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

/**
 * Execute a DB operation with automatic retry on connection failure
 */
export async function withRetry(fn, maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const isConnectionError = err.message?.includes("Can't reach database server") ||
        err.code === 'P1001' || err.code === 'P1002' || err.code === 'P2024' ||
        err.message?.includes('ECONNRESET') ||
        err.message?.includes('ConnectionReset') ||
        err.message?.includes('Connection refused');
      
      if (isConnectionError && attempt < maxRetries) {
        console.warn(`[Prisma] DB error on attempt ${attempt}/${maxRetries}: ${err.message}`);
        console.log(`[Prisma] Reconnecting and retrying in ${attempt * 2}s...`);
        try {
          await prisma.$disconnect();
        } catch (_) {}
        await new Promise(r => setTimeout(r, attempt * 2000));
        try {
          await prisma.$connect();
        } catch (_) {}
        continue;
      }
      throw err;
    }
  }
}

// Graceful shutdown
process.on('beforeExit', async () => {
  stopKeepAlive();
  await prisma.$disconnect();
});

export default prisma;
