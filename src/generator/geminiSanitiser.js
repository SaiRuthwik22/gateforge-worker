import { jsonrepair } from 'jsonrepair';

// ─── Step 1: Strip markdown code fences ──────────────────────────────────────
function stripCodeFence(raw) {
  return raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();
}

// ─── Step 2: Fix lone backslashes ────────────────────────────────────────────
function fixLoneBackslashes(raw) {
  let result = '';
  let inString = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];

    if (!inString) {
      if (ch === '"') inString = true;
      result += ch;
      i++;
      continue;
    }

    if (ch === '\\') {
      const next = raw[i + 1];
      const validEscapes = ['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u'];
      if (next && validEscapes.includes(next)) {
        result += ch + next;
        i += 2;
      } else {
        result += '\\\\';
        i++;
      }
      continue;
    }

    if (ch === '"') {
      let backslashCount = 0;
      let j = result.length - 1;
      while (j >= 0 && result[j] === '\\') { backslashCount++; j--; }
      if (backslashCount % 2 === 0) inString = false;
    }

    result += ch;
    i++;
  }

  return result;
}

// ─── Step 3: Fix raw newlines inside JSON string values ───────────────────────
function fixRawNewlinesInStrings(raw) {
  let result = '';
  let inString = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];

    if (!inString) {
      if (ch === '"') inString = true;
      result += ch;
      i++;
      continue;
    }

    if (ch === '\\') {
      result += ch + (raw[i + 1] || '');
      i += 2;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      result += ch === '\n' ? '\\n' : '\\r';
      i++;
      continue;
    }

    if (ch === '"') {
      inString = false;
    }

    result += ch;
    i++;
  }

  return result;
}

// ─── Step 4: Fix unescaped double quotes inside string values ─────────────────
function fixUnescapedQuotesInCode(raw) {
  const codePatterns = [
    { find: /(?<=:\s*"[^"]*)\bprintf\s*\(\s*"([^"\\]*)"/g, replace: (m, inner) => `printf(\\"${inner}\\"` },
    { find: /(?<=:\s*"[^"]*)\bscanf\s*\(\s*"([^"\\]*)"/g, replace: (m, inner) => `scanf(\\"${inner}\\"` },
    { find: /(?<=:\s*"[^"]*)\#include\s+"([^"\\]*)"/g, replace: (m, inner) => `#include \\"${inner}\\"` },
    { find: /(?<=:\s*"[^"]*)=\s*"([^"\\]{1,60})"/g, replace: (m, inner) => `= \\"${inner}\\"` },
  ];

  let result = raw;
  for (const { find, replace } of codePatterns) {
    result = result.replace(find, replace);
  }
  return result;
}

// ─── Step 5: Normalise inconsistent arrow/symbol variants ────────────────────
function normaliseSymbols(raw) {
  return raw
    .replace(/([A-Za-z])\u0305/g, "$1'")
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u21D2/g, '=>')
    .replace(/\u2208/g, 'in')
    .replace(/\bin\b(?=[\s,}])/g, '∈');
}

// ─── Step 6: Fix options object if Gemini used trailing commas ───────────────
function fixTrailingCommas(raw) {
  return raw
    .replace(/,\s*}/g, '}')
    .replace(/,\s*]/g, ']');
}

// ─── Master sanitiser ─────────────────────────────────────────────────────────
export function sanitiseGeminiOutput(raw) {
  const steps = [
    ['stripCodeFence',              stripCodeFence],
    ['fixLoneBackslashes',          fixLoneBackslashes],
    ['fixRawNewlinesInStrings',     fixRawNewlinesInStrings],
    ['fixUnescapedQuotesInCode',    fixUnescapedQuotesInCode],
    ['normaliseSymbols',            normaliseSymbols],
    ['fixTrailingCommas',           fixTrailingCommas],
  ];

  let current = raw;
  const log = [];

  for (const [name, fn] of steps) {
    const before = current;
    current = fn(current);
    if (current !== before) log.push(`  [sanitiser] ${name} made changes`);
  }

  if (log.length > 0) {
    console.log('[sanitiser] Applied fixes:\n' + log.join('\n'));
  }

  return current;
}

// ─── Parse with fallback to jsonrepair ────────────────────────────────────────
export function parseGeminiJSON(raw, attempt = 1) {
  const sanitised = sanitiseGeminiOutput(raw);

  try {
    return JSON.parse(sanitised);
  } catch (e1) {
    console.warn(`[Gemini] Attempt ${attempt}: JSON parse error after sanitise: ${e1.message}`);

    try {
      const repaired = jsonrepair(sanitised);
      const parsed = JSON.parse(repaired);
      console.warn('[Gemini] Recovered via jsonrepair');
      return parsed;
    } catch (e2) {
      throw new Error(
        `[Gemini] Unparseable JSON after all recovery attempts.\nOriginal: ${e1.message}\nRepair: ${e2.message}`
      );
    }
  }
}
