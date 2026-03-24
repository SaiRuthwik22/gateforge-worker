// ─── Gemini API Client ──────────────────────────────────────────────────────
// Rate-aware Gemini API calls with retry/backoff, model fallback,
// and multi-key rotation (3 API keys cycle on quota/rate-limit errors).

import { GoogleGenerativeAI } from '@google/generative-ai';
import { MODELS, FALLBACK_CHAIN, RETRY_BACKOFF_MS, GENERATION_CONFIG } from '../config/gemini.js';
import { parseGeminiJSON } from './geminiSanitiser.js';

// ─── Multi-Key Pool ──────────────────────────────────────────────────────────

/**
 * Build the API key pool from environment variables.
 * GEMINI_API_KEY, GEMINI_API_KEY_2, GEMINI_API_KEY_3
 * Keys are tried in order; exhausted keys are skipped.
 */
function buildKeyPool() {
  const keys = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3
  ].filter(Boolean);

  if (keys.length === 0) throw new Error('No GEMINI_API_KEY set in environment');
  return keys;
}

// Per-key state tracking: { [key]: { exhaustedUntil: Date|null, genAI: instance } }
const keyState = {};

function getKeyState(key) {
  if (!keyState[key]) {
    keyState[key] = { exhaustedUntil: null, genAI: null };
  }
  return keyState[key];
}

function getGenAIForKey(key) {
  const state = getKeyState(key);
  if (!state.genAI) {
    state.genAI = new GoogleGenerativeAI(key);
  }
  return state.genAI;
}

/**
 * Mark a key as exhausted for `durationMs` milliseconds.
 */
function markKeyExhausted(key, durationMs = 60_000) {
  const state = getKeyState(key);
  state.exhaustedUntil = new Date(Date.now() + durationMs);
  console.log(`[Gemini] Key ...${key.slice(-6)} exhausted. Cooldown until ${state.exhaustedUntil.toISOString()}`);
}

/**
 * Get the next available API key (not exhausted).
 * Returns null if all keys are exhausted.
 */
function getAvailableKey(startAfterKey = null) {
  const pool = buildKeyPool();
  const startIdx = startAfterKey ? pool.indexOf(startAfterKey) + 1 : 0;

  // Try from startIdx, then wrap around to check all keys
  for (let offset = 0; offset < pool.length; offset++) {
    const idx = (startIdx + offset) % pool.length;
    const key = pool[idx];
    const state = getKeyState(key);

    if (!state.exhaustedUntil || Date.now() >= state.exhaustedUntil.getTime()) {
      return key;
    }
  }

  return null; // All keys exhausted
}

// ─── Model instances per key ─────────────────────────────────────────────────

const modelInstanceCache = {};

function getModel(apiKey, modelName) {
  const cacheKey = `${apiKey}_${modelName}`;
  if (!modelInstanceCache[cacheKey]) {
    const ai = getGenAIForKey(apiKey);
    modelInstanceCache[cacheKey] = ai.getGenerativeModel({
      model: modelName,
      generationConfig: GENERATION_CONFIG
    });
  }
  return modelInstanceCache[cacheKey];
}

// ─── RPD Tracker (per-key per-model) ─────────────────────────────────────────

const rpdTracker = {};

function getRpdKey(apiKey, modelName) {
  return `${apiKey.slice(-6)}_${modelName}`;
}

function checkRpdReset(apiKey, modelName) {
  const key = getRpdKey(apiKey, modelName);
  const now = new Date();
  const pacificDate = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const dateStr = pacificDate.toISOString().split('T')[0];

  if (!rpdTracker[key] || rpdTracker[key].date !== dateStr) {
    rpdTracker[key] = { date: dateStr, count: 0 };
    console.log(`[Gemini] RPD tracker reset for key ...${apiKey.slice(-6)} / ${modelName} on ${dateStr}`);
  }
}

function hasRpdHeadroom(apiKey, modelName) {
  checkRpdReset(apiKey, modelName);
  const config = MODELS[modelName];
  if (!config) return false;
  const key = getRpdKey(apiKey, modelName);
  const used = rpdTracker[key]?.count || 0;
  return used < config.safeRpd;
}

function recordRequest(apiKey, modelName) {
  checkRpdReset(apiKey, modelName);
  const key = getRpdKey(apiKey, modelName);
  if (!rpdTracker[key]) rpdTracker[key] = { date: null, count: 0 };
  rpdTracker[key].count++;
}

// ─── Fallback model selection ─────────────────────────────────────────────────

function getFallbackModel(apiKey, preferredModel) {
  if (hasRpdHeadroom(apiKey, preferredModel)) return preferredModel;
  for (const model of FALLBACK_CHAIN) {
    if (hasRpdHeadroom(apiKey, model)) {
      console.log(`[Gemini] Model fallback: ${preferredModel} → ${model} (same key)`);
      return model;
    }
  }
  return null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── Adaptive Rate Limiter ───────────────────────────────────────────────────
// Starts at 3 req/min (20s), steps down to 2 req/min (30s), then 1 req/min (60s)
// on rate-limit or API errors. Recovers after consecutive successes.

const PACING_LEVELS = [
  { delayMs: 6_000,  label: '10 req/min (6s)' },   // Level 0: match Flash RPM
  { delayMs: 10_000, label: '6 req/min (10s)' },    // Level 1: moderate
  { delayMs: 20_000, label: '3 req/min (20s)' },    // Level 2: conservative
];

const adaptivePacer = {
  currentLevel: 0,
  consecutiveSuccesses: 0,
  successesNeededToRecover: 3,

  getDelay() {
    return PACING_LEVELS[this.currentLevel].delayMs;
  },

  getLabel() {
    return PACING_LEVELS[this.currentLevel].label;
  },

  /** Call on rate-limit or API error — slows down */
  onError() {
    this.consecutiveSuccesses = 0;
    if (this.currentLevel < PACING_LEVELS.length - 1) {
      this.currentLevel++;
      console.log(`[AdaptivePacer] ⚠ Throttling DOWN to ${this.getLabel()}`);
    } else {
      console.log(`[AdaptivePacer] Already at slowest pace: ${this.getLabel()}`);
    }
  },

  /** Call on successful API response — may speed up after consecutive wins */
  onSuccess() {
    this.consecutiveSuccesses++;
    if (this.currentLevel > 0 && this.consecutiveSuccesses >= this.successesNeededToRecover) {
      this.currentLevel--;
      this.consecutiveSuccesses = 0;
      console.log(`[AdaptivePacer] ✓ Throttling UP to ${this.getLabel()}`);
    }
  },
};



// ─── Main API Call ────────────────────────────────────────────────────────────

// Sentinel error returned when all 3 API keys hit quota/daily-limit errors.
// The worker checks for this exact string to stop making further API calls.
export const ALL_KEYS_QUOTA_EXHAUSTED = 'ALL_KEYS_QUOTA_EXHAUSTED';

/**
 * Call Gemini API with:
 * - Key rotation: Key1 → Key2 → Key3 (on quota errors)
 * - Per-key RPD tracking and model fallback chain
 * - Retry with exponential backoff on rate limits
 * - If all 3 keys return quota-exhausted, returns ALL_KEYS_QUOTA_EXHAUSTED
 *   so the worker can stop immediately (try again next day).
 *
 * @param {string} systemInstruction
 * @param {string} prompt
 * @param {string} preferredModel
 */
export async function callGemini(systemInstruction, prompt, preferredModel) {
  const pool = buildKeyPool();
  let quotaExhaustedCount = 0;   // how many keys hit quota/daily limit

  // Try each key in order: Key1 → Key2 → Key3
  for (let keyIdx = 0; keyIdx < pool.length; keyIdx++) {
    const currentKey = pool[keyIdx];
    const keyLabel = `Key${keyIdx + 1} ...${currentKey.slice(-6)}`;

    // Skip keys already marked exhausted (from earlier calls in this session)
    const ks = getKeyState(currentKey);
    if (ks.exhaustedUntil && Date.now() < ks.exhaustedUntil.getTime()) {
      console.log(`[Gemini] ${keyLabel} already exhausted, skipping`);
      quotaExhaustedCount++;
      continue;
    }

    // Find a model with RPD headroom on this key
    const modelName = getFallbackModel(currentKey, preferredModel);
    if (!modelName) {
      console.log(`[Gemini] ${keyLabel}: all models exhausted RPD. Trying next key...`);
      markKeyExhausted(currentKey, 0);
      quotaExhaustedCount++;
      continue;
    }

    let lastError = null;
    let currentPrompt = prompt;
    let keyQuotaHit = false;

    for (let attempt = 0; attempt < RETRY_BACKOFF_MS.length; attempt++) {
      try {
        if (attempt === 0) {
          const adaptiveDelay = adaptivePacer.getDelay();
          console.log(`[Gemini] Pacing: ${adaptivePacer.getLabel()} (${adaptiveDelay}ms wait)`);
          await sleep(adaptiveDelay);
        }

        const model = getModel(currentKey, modelName);
        const result = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: currentPrompt }] }],
          systemInstruction: { parts: [{ text: systemInstruction }] }
        });

        const text = result.response.text();
        recordRequest(currentKey, modelName);

        let parsed;
        try {
          parsed = parseGeminiJSON(text, attempt + 1);
        } catch (parseErr) {
          lastError = `JSON parse error: ${parseErr.message}`;
          console.warn(`[Gemini] ${keyLabel} Attempt ${attempt + 1}: ${lastError}`);
          if (attempt < RETRY_BACKOFF_MS.length - 1) {
            currentPrompt = prompt + '\n\nIMPORTANT: Output ONLY valid JSON. No markdown. No backticks. No explanation. Just a raw JSON array. Make sure all special characters in strings are properly escaped (use \\n for newlines, \\\\ for backslashes, \\" for quotes within strings).';
            await sleep(RETRY_BACKOFF_MS[attempt]);
            continue;
          }
          break;
        }

        console.log(`[Gemini] ✓ ${keyLabel} / ${modelName} succeeded`);
        adaptivePacer.onSuccess();
        return { success: true, data: parsed, modelUsed: modelName, error: null };

      } catch (err) {
        lastError = err.message || String(err);
        console.warn(`[Gemini] ${keyLabel} Attempt ${attempt + 1} error:`, lastError);

        // ── Quota / daily-limit exhaustion ──
        const isQuotaExhausted = err.message?.includes('quota') ||
          err.message?.includes('daily limit') ||
          err.message?.includes('QUOTA_EXCEEDED');

        if (isQuotaExhausted) {
          console.log(`[Gemini] ${keyLabel} quota exhausted → rotating to next key`);
          markKeyExhausted(currentKey, 24 * 60 * 60 * 1000); // 24h cooldown
          keyQuotaHit = true;
          break; // break retry loop → try next key
        }

        // ── Rate limit (429) ──
        const isRateLimit = err.status === 429 ||
          err.message?.includes('429') ||
          err.message?.includes('RESOURCE_EXHAUSTED') ||
          err.message?.includes('rate');

        if (isRateLimit) {
          adaptivePacer.onError();
          const backoff = RETRY_BACKOFF_MS[attempt] || 30_000;
          console.log(`[Gemini] ${keyLabel} rate limited. Backoff ${backoff}ms...`);

          if (attempt === RETRY_BACKOFF_MS.length - 1) {
            markKeyExhausted(currentKey, 60_000); // 1-min cooldown
            break;
          }
          await sleep(backoff);
          continue;
        }

        // ── Other transient error ──
        if (attempt < RETRY_BACKOFF_MS.length - 1) {
          await sleep(RETRY_BACKOFF_MS[attempt]);
        }
      }
    }

    if (keyQuotaHit) {
      quotaExhaustedCount++;
    }
  }

  // ── All 3 keys tried ──
  if (quotaExhaustedCount >= pool.length) {
    console.log(`[Gemini] ✗ ALL ${pool.length} API keys quota-exhausted. No more calls today.`);
    return {
      success: false, data: null, modelUsed: preferredModel,
      error: ALL_KEYS_QUOTA_EXHAUSTED
    };
  }

  return {
    success: false, data: null, modelUsed: preferredModel,
    error: 'All API keys and retry attempts exhausted'
  };
}

/**
 * Get current RPD usage and key status
 */
export function getRpdStats() {
  const pool = buildKeyPool();
  const keyStats = pool.map((key, i) => {
    const state = getKeyState(key);
    const isExhausted = state.exhaustedUntil && Date.now() < state.exhaustedUntil.getTime();
    const models = Object.fromEntries(
      Object.keys(MODELS).map(m => {
        const k = getRpdKey(key, m);
        return [m, { used: rpdTracker[k]?.count || 0, safeLimit: MODELS[m].safeRpd }];
      })
    );
    return {
      keyIndex: i + 1,
      keySuffix: `...${key.slice(-6)}`,
      available: !isExhausted,
      exhaustedUntil: state.exhaustedUntil?.toISOString() || null,
      models
    };
  });

  return { keys: keyStats, totalKeys: pool.length };
}
