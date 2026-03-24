// ─── Redis Cache Operations (Worker) ────────────────────────────────────────
// Invalidate old cache and seed fresh question data at publish time.

import Redis from 'ioredis';

let redis = null;

/**
 * Get or create Redis connection singleton
 */
export function getRedis() {
  if (!redis) {
    redis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryDelayOnFailover: 1000,
      lazyConnect: true,
      tls: process.env.REDIS_URL?.startsWith('rediss://') ? {} : undefined
    });

    redis.on('error', (err) => {
      console.error('[Redis] Connection error:', err.message);
    });

    redis.on('connect', () => {
      console.log('[Redis] Connected');
    });
  }
  return redis;
}

/**
 * Initialize Redis connection
 */
export async function connectRedis() {
  const r = getRedis();
  if (r.status === 'wait') {
    await r.connect();
  }
  return r;
}

/**
 * Invalidate all cache keys for a set number
 */
export async function invalidateSetCache(setNumber) {
  const r = getRedis();
  const pattern = `set:${setNumber}:*`;

  // Use SCAN to find keys (safe for production, no KEYS command)
  let cursor = '0';
  const keysToDelete = [];

  do {
    const [newCursor, keys] = await r.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = newCursor;
    keysToDelete.push(...keys);
  } while (cursor !== '0');

  // Also delete subject pool keys
  const subjectPattern = `subject:*:pool:${setNumber}`;
  cursor = '0';
  do {
    const [newCursor, keys] = await r.scan(cursor, 'MATCH', subjectPattern, 'COUNT', 100);
    cursor = newCursor;
    keysToDelete.push(...keys);
  } while (cursor !== '0');

  if (keysToDelete.length > 0) {
    await r.del(...keysToDelete);
    console.log(`[Redis] Invalidated ${keysToDelete.length} keys for set ${setNumber}`);
  }
}

/**
 * Seed Redis cache with fresh question data after publish
 */
export async function seedSetCache(setNumber, questions, meta) {
  const r = getRedis();
  const TTL = 24 * 60 * 60; // 24 hours in seconds

  const pipeline = r.pipeline();

  // 1. Set metadata
  pipeline.set(`set:${setNumber}:meta`, JSON.stringify(meta), 'EX', TTL);

  // 2. Set full question array (without answers for API consumption)
  const questionsForCache = questions.map(q => ({
    id: q.id,
    set_number: q.set_number,
    subject: q.subject,
    topic: q.topic,
    subtopic: q.subtopic,
    difficulty: q.difficulty,
    marks: q.marks,
    question_type: q.question_type,
    question_text: q.question_text,
    options: q.options,
    diagram: q.diagram,
    negative_marks: q.negative_marks
    // NOTE: correct_answer and explanation are NOT cached for GET /paper
  }));

  pipeline.set(`set:${setNumber}:questions`, JSON.stringify(questionsForCache), 'EX', TTL);

  // 3. Set full questions including answers (for scoring after submit)
  pipeline.set(`set:${setNumber}:answers`, JSON.stringify(questions), 'EX', TTL);

  // 4. Set per-subject pools
  const subjectPools = {};
  for (const q of questions) {
    if (!subjectPools[q.subject]) subjectPools[q.subject] = [];
    subjectPools[q.subject].push(q.id);
  }
  for (const [subject, ids] of Object.entries(subjectPools)) {
    pipeline.set(`subject:${subject}:pool:${setNumber}`, JSON.stringify(ids), 'EX', TTL);
  }

  await pipeline.exec();
  console.log(`[Redis] Seeded cache for set ${setNumber}: ${questions.length} questions, ${Object.keys(subjectPools).length} subjects`);
}

/**
 * Disconnect Redis
 */
export async function disconnectRedis() {
  if (redis) {
    await redis.quit();
    redis = null;
  }
}
