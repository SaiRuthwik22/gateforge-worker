// ─── Gemini API Configuration ────────────────────────────────────────────────
// Model assignments, rate limits, pacing delays, and fallback chains.

/**
 * Available Gemini models with their free-tier limits
 */
export const MODELS = {
  'gemini-2.5-pro': {
    name: 'gemini-2.5-pro',
    rpm: 5,
    rpd: 50,
    tpm: 250_000,
    pacingDelayMs: 20_000,  // 3 requests per minute (20s gap, adaptive throttling will increase on errors)
    safeRpd: 40             // 80% of 50 (combat Google's occasional drops)
  },
  'gemini-2.5-flash': {
    name: 'gemini-2.5-flash',
    rpm: 10,
    rpd: 250,
    tpm: 250_000,
    pacingDelayMs: 6_000,   // 1 request every 6 seconds (safe for 10 RPM)
    safeRpd: 200            // 80% of 250
  },
  'gemini-2.5-flash-lite': {
    name: 'gemini-2.5-flash-lite',
    rpm: 15,
    rpd: 1_000,
    tpm: 250_000,
    pacingDelayMs: 4_000,   // 1 request every 4 seconds (safe for 15 RPM)
    safeRpd: 800            // 80% of 1000
  }
};

/**
 * Fallback chain when a model's RPD is exhausted
 * Pro → Flash → Flash-Lite
 */
export const FALLBACK_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite'
];

/**
 * Get model config by name
 */
export function getModelConfig(modelName) {
  return MODELS[modelName] || MODELS['gemini-2.5-flash-lite'];
}

/**
 * Retry backoff delays for 429 rate limit errors (in milliseconds)
 */
export const RETRY_BACKOFF_MS = [
  12_000,   // Attempt 1: wait 12s
  30_000,   // Attempt 2: wait 30s
  60_000,   // Attempt 3: wait 60s
  120_000,  // Attempt 4: wait 120s
  120_000   // Attempt 5: wait 120s (then fail)
];

/**
 * Max retry attempts per request
 */
export const MAX_RETRIES = parseInt(process.env.MAX_RETRIES || '5', 10);

/**
 * RPD reset time: midnight Pacific Time = 08:00 UTC = 1:30 PM IST
 */
export const RPD_RESET_HOUR_UTC = 8;
export const RPD_RESET_MINUTE_UTC = 0;

/**
 * Generation config for Gemini API calls
 */
export const GENERATION_CONFIG = {
  temperature: 0.7,
  topP: 0.95,
  topK: 40,
  maxOutputTokens: 8192,
  responseMimeType: 'application/json'
};
