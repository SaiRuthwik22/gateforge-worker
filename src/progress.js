// ─── Redis Progress Tracker ─────────────────────────────────────────────────
// Tracks pipeline progress in Upstash Redis for crash recovery and resume.
// Uses a single Redis hash (1 command per update via HMSET).

import { getRedis } from './cache/redis.js';

const PROGRESS_KEY = 'gateforge:pipeline:progress';
const PROGRESS_TTL = 48 * 60 * 60; // 48 hours

/**
 * Reset progress for a fresh pipeline run
 */
export async function resetProgress(totalSets) {
  const r = getRedis();
  const data = {
    status: 'running',
    current_set: '1',
    total_sets: String(totalSets),
    started_at: new Date().toISOString(),
    last_updated: new Date().toISOString()
  };
  for (let i = 1; i <= totalSets; i++) {
    data[`set_${i}_complete`] = 'false';
    data[`set_${i}_current_subject_idx`] = '0';
  }
  await r.del(PROGRESS_KEY);
  await r.hmset(PROGRESS_KEY, data);
  await r.expire(PROGRESS_KEY, PROGRESS_TTL);
}

/**
 * Get full progress state
 */
export async function getProgress() {
  const r = getRedis();
  const data = await r.hgetall(PROGRESS_KEY);
  return (data && Object.keys(data).length > 0) ? data : null;
}

/**
 * Update batch progress for a subject
 */
export async function updateSubjectProgress(setNumber, subjectIdx, batchesDone, batchesTotal, questionsStaged) {
  const r = getRedis();
  await r.hmset(PROGRESS_KEY, {
    [`set_${setNumber}_current_subject_idx`]: String(subjectIdx),
    [`set_${setNumber}_subject_${subjectIdx}_batches_done`]: String(batchesDone),
    [`set_${setNumber}_subject_${subjectIdx}_batches_total`]: String(batchesTotal),
    [`set_${setNumber}_subject_${subjectIdx}_questions_staged`]: String(questionsStaged),
    last_updated: new Date().toISOString()
  });
}

/**
 * Mark a subject as fully complete
 */
export async function markSubjectComplete(setNumber, subjectIdx, questionsStaged) {
  const r = getRedis();
  await r.hmset(PROGRESS_KEY, {
    [`set_${setNumber}_subject_${subjectIdx}_complete`]: 'true',
    [`set_${setNumber}_subject_${subjectIdx}_questions_staged`]: String(questionsStaged),
    [`set_${setNumber}_current_subject_idx`]: String(subjectIdx + 1),
    last_updated: new Date().toISOString()
  });
}

/**
 * Mark a set as published and complete
 */
export async function markSetComplete(setNumber) {
  const r = getRedis();
  await r.hmset(PROGRESS_KEY, {
    [`set_${setNumber}_complete`]: 'true',
    current_set: String(setNumber + 1),
    last_updated: new Date().toISOString()
  });
}

/**
 * Mark entire pipeline as done
 */
export async function markPipelineComplete() {
  const r = getRedis();
  await r.hmset(PROGRESS_KEY, {
    status: 'completed',
    last_updated: new Date().toISOString()
  });
}

/**
 * Determine resume point from stored progress.
 * Returns null if no resume needed (fresh run or already complete).
 */
export async function getResumePoint() {
  const progress = await getProgress();
  if (!progress || progress.status !== 'running') return null;

  const totalSets = parseInt(progress.total_sets || '2', 10);
  for (let s = 1; s <= totalSets; s++) {
    if (progress[`set_${s}_complete`] === 'true') continue;

    const subjectIdx = parseInt(progress[`set_${s}_current_subject_idx`] || '0', 10);
    const batchesDone = parseInt(
      progress[`set_${s}_subject_${subjectIdx}_batches_done`] || '0', 10
    );

    return { setNumber: s, subjectIdx, batchesDone };
  }
  return null; // All sets complete
}
