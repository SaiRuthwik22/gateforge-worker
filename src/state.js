// ─── Worker State Machine ───────────────────────────────────────────────────
// In-memory state tracking with getters/setters.
// State transitions are logged and can be queried via /status endpoint.

const VALID_STATES = [
  'IDLE',
  'GENERATING',
  'RATE_LIMITED',
  'VALIDATING',
  'HOLDING',
  'PUBLISHING',
  'COMPLETED',
  'FAILED'
];

const state = {
  current: 'IDLE',
  currentSetNumber: null,
  questionsStaged: 0,
  lastPublishedAt: null,
  nextPublishAt: null,
  currentSubject: null,
  cycleStartedAt: null,
  error: null,
  history: []
};

/**
 * Get current state snapshot
 */
export function getState() {
  return { ...state };
}

/**
 * Transition to a new state
 */
export function setState(newState, metadata = {}) {
  if (!VALID_STATES.includes(newState)) {
    throw new Error(`Invalid state: ${newState}. Must be one of: ${VALID_STATES.join(', ')}`);
  }

  const prev = state.current;
  state.current = newState;

  if (metadata.setNumber !== undefined) state.currentSetNumber = metadata.setNumber;
  if (metadata.questionsStaged !== undefined) state.questionsStaged = metadata.questionsStaged;
  if (metadata.lastPublishedAt !== undefined) state.lastPublishedAt = metadata.lastPublishedAt;
  if (metadata.nextPublishAt !== undefined) state.nextPublishAt = metadata.nextPublishAt;
  if (metadata.currentSubject !== undefined) state.currentSubject = metadata.currentSubject;
  if (metadata.error !== undefined) state.error = metadata.error;

  if (newState === 'GENERATING' && prev === 'IDLE') {
    state.cycleStartedAt = new Date().toISOString();
  }

  // Track history (keep last 50 transitions)
  state.history.push({
    from: prev,
    to: newState,
    at: new Date().toISOString(),
    ...metadata
  });
  if (state.history.length > 50) {
    state.history = state.history.slice(-50);
  }

  console.log(`[State] ${prev} → ${newState}`, metadata.currentSubject ? `(${metadata.currentSubject})` : '');
}

/**
 * Calculate next publish time (5:00 AM IST = 23:30 UTC)
 */
export function calculateNextPublishAt() {
  const now = new Date();
  const next = new Date();
  next.setUTCHours(23, 30, 0, 0);

  if (now.getTime() >= next.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }

  state.nextPublishAt = next.toISOString();
  return next;
}
