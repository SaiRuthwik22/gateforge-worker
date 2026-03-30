import { jsonrepair } from 'jsonrepair';

/**
 * Hardened sanitiser with subject-specific rules and aggressive recovery
 * @param {string} raw - Raw output from Gemini
 * @param {string} subject - Subject code for contextual fixes
 */
export function sanitiseGeminiJSON(raw, subject = "") {
  let text = raw.trim();

  // Step 1: Strip markdown code fences
  text = text.replace(/^```json\s*/i, "").replace(/```\s*$/i, "");
  text = text.replace(/^```\s*/i, "").replace(/```\s*$/i, "");

  // Step 2: Extract JSON array if buried in text
  const arrayMatch = text.match(/\[[\s\S]*\]/);
  if (!arrayMatch) {
    // Check if it's a single object that might be part of an array
    const objectMatch = text.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      text = `[${objectMatch[0]}]`;
    } else {
      throw new Error(`No JSON array or object found for subject: ${subject}`);
    }
  } else {
    text = arrayMatch[0];
  }

  // Step 3: Subject-specific pre-processing
  if (subject === "TOC" || subject === "DM" || subject === "Theory of Computation" || subject === "Discrete Mathematics") {
    text = fixTOCAndDiscrete(text);
  }

  // Step 4: General symbol cleanup
  text = generalCleanup(text);

  // Step 5: Parse with fallback
  try {
    return JSON.parse(text);
  } catch (e) {
    // Attempt jsonrepair before aggressive recovery
    try {
      const repaired = jsonrepair(text);
      return JSON.parse(repaired);
    } catch (re) {
      console.warn(`[Sanitiser] Repair failed: ${re.message}. Text sample: ${text.substring(0, 100)}...`);
      // Step 6: Aggressive recovery (question by question)
      return aggressiveRecover(text, subject, e);
    }
  }
}

function fixTOCAndDiscrete(text) {
  return text
    // 1. Curly braces MUST NOT be raw in JSON string values.
    // This regex carefully finds "..." strings and replaces { } inside them.
    .replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g, (match, content) => {
      if (content.includes('{') || content.includes('}')) {
        const fixed = content.replace(/\{/g, '(').replace(/\}/g, ')');
        return `"${fixed}"`;
      }
      return match;
    })
    // 2. Pipe characters in regex context → " or "
    .replace(/\(([^)]*)\|([^)]*)\)/g, "($1 or $2)")
    // 3. Mathematical symbols → English equivalents for safer JSON
    .replace(/δ/g, "delta")
    .replace(/∈/g, " in ")
    .replace(/∉/g, " not in ")
    .replace(/∀/g, "for all ")
    .replace(/∃/g, "there exists ")
    .replace(/∅/g, "empty set")
    .replace(/⊆/g, " is subset of ")
    .replace(/∩/g, " intersect ")
    .replace(/∪/g, " union ")
    .replace(/¬/g, "NOT ")
    .replace(/∧/g, " AND ")
    .replace(/∨/g, " OR ")
    .replace(/→/g, " IMPLIES ")
    .replace(/↔/g, " IFF ");
}

function generalCleanup(text) {
  let cleaned = text
    // Remove non-printable control characters (except newline/tab)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    // Fix unescaped backslashes that aren't part of a valid escape sequence
    .replace(/\\(?!["\\/bfnrtu])/g, "\\\\")
    // Fix trailing commas in objects or arrays
    .replace(/,\s*([}\]])/g, "$1")
    // Fix missing commas between objects
    .replace(/\}\s*\{/g, "},{");

  // Fix unescaped newlines inside string values
  // We use a simplified regex that matches content between quotes
  cleaned = cleaned.replace(/"([^"]*)\n([^"]*)"/g, (match, a, b) => `"${a} ${b}"`);

  return cleaned;
}

function aggressiveRecover(text, subject, originalError) {
  console.warn(`[Sanitiser] Generic parse failed for "${subject}", attempting question-by-question recovery...`);
  
  const recovered = [];
  const searchKey = '"question_text"';
  let pos = text.indexOf(searchKey);

  while (pos !== -1) {
    // 1. Backtrack to find the start of the object {
    let startIdx = text.lastIndexOf('{', pos);
    if (startIdx === -1) { pos = text.indexOf(searchKey, pos + 1); continue; }

    // 2. Find the matching closing bracket }
    let bracketCount = 0;
    let endIdx = -1;
    for (let i = startIdx; i < text.length; i++) {
      if (text[i] === '{') bracketCount++;
      else if (text[i] === '}') bracketCount--;

      if (bracketCount === 0) {
        endIdx = i + 1;
        break;
      }
    }

    if (endIdx !== -1) {
      const block = text.substring(startIdx, endIdx);
      try {
        const repaired = jsonrepair(block);
        recovered.push(JSON.parse(repaired));
      } catch (err) {
        console.warn(`[Sanitiser] Could not recover block at index ${startIdx} for ${subject}`);
      }
      // Move pos past this object to avoid re-finding the same "question_text" if nested
      pos = text.indexOf(searchKey, endIdx);
    } else {
      pos = text.indexOf(searchKey, pos + 1);
    }
  }

  if (recovered.length > 0) {
    console.log(`[Sanitiser] ✓ Successfully recovered ${recovered.length} question(s) for "${subject}" via aggressive extraction`);
    return recovered;
  }

  throw new Error(`[Sanitiser] Total parse failure for subject "${subject}": ${originalError.message}`);
}
