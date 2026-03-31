// ─── Shared runtime env (worker + scheduler + state) ──────────────────────────

const IST_OFFSET_MINUTES = 5 * 60 + 30; // India Standard Time = UTC+5:30

export function getTotalSets() {
  const n = parseInt(process.env.TOTAL_SETS || '2', 10);
  return Number.isFinite(n) && n > 0 ? n : 2;
}

export function getPublishHourUtc() {
  return process.env.PUBLISH_HOUR_UTC || '23';
}

export function getPublishMinuteUtc() {
  return process.env.PUBLISH_MINUTE_UTC || '30';
}

/**
 * When true, generation ends in HOLDING and daily cron (or manual publish) moves live.
 * Set on Render when you rely on a wall-clock publish — otherwise auto-publish
 * clears staging and the scheduled job has nothing to do.
 */
export function getDeferPublishToSchedule() {
  const v = process.env.DEFER_PUBLISH_TO_SCHEDULE;
  if (v === undefined || v === '') return false;
  return v === '1' || v.toLowerCase() === 'true';
}

/** Human hint: same calendar-day mapping for fixed UTC minute/hour → IST clock */
export function utcScheduleToIstClockString(hourStr, minuteStr) {
  const h = parseInt(hourStr, 10);
  const m = parseInt(minuteStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '—';
  let total = h * 60 + m + IST_OFFSET_MINUTES;
  total %= 24 * 60;
  const ih = Math.floor(total / 60);
  const im = total % 60;
  return `${String(ih).padStart(2, '0')}:${String(im).padStart(2, '0')}`;
}

/**
 * Next instant when daily publish should fire (UTC wall clock, matches node-cron timezone: UTC).
 */
export function computeNextPublishDateUtc(now = new Date()) {
  const hour = parseInt(getPublishHourUtc(), 10);
  const minute = parseInt(getPublishMinuteUtc(), 10);
  const safeH = Number.isFinite(hour) ? hour : 23;
  const safeM = Number.isFinite(minute) ? minute : 30;

  const next = new Date(now);
  next.setUTCHours(safeH, safeM, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

export function isProduction() {
  return process.env.NODE_ENV === 'production';
}
