import { DIAGRAM_SUBJECTS } from '../config/subjects.js';

// ─── Core JSON safety rules (injected into every prompt) ─────────────────────
const JSON_SAFETY_RULES = `
CRITICAL — JSON OUTPUT RULES (read before generating):

1. OUTPUT FORMAT
   - Return ONLY a raw JSON array. No markdown, no backticks, no \`\`\`json fences, no preamble.
   - Start your response with [ and end with ]. Nothing before or after.
   - Use only ASCII characters in all string values where possible.
   - Escape all backslashes: use \\\\ instead of \\.

2. STRING VALUES — FORBIDDEN characters and patterns
   a) Never use a raw (unescaped) newline inside a string value.
      Correct: "question_text": "line one\\nline two"
   
   b) Never use an unescaped double quote inside a string value.
      Correct: "question_text": "Run printf(\\"hello\\")"

   c) NEVER use raw curly braces {} inside a string value unless it is code or grammar.
      For sets, write: "the set (a, b, c)" or "the set consisting of a, b, c" instead of "{a, b, c}".
      If braces are absolutely needed (e.g., C code), ensure they are within a valid JSON string.

   d) No trailing commas in objects or arrays.

3. MATHEMATICAL NOTATION — use these conventions consistently

   BOOLEAN / DIGITAL LOGIC:
   - Complement of A → write A' (apostrophe), NOT Ā, NOT Ā (combining overline)
   - AND: use · or concatenation (AB), OR: use +, XOR: use ⊕
   - Example: F = A'B + AB'C is correct.

   LOGIC / DISCRETE MATH:
   - Avoid complex symbols if they cause parsing issues.
   - Use unicode escape for special chars if needed: \\u2200 (∀), \\u2203 (∃), \\u2208 (∈), \\u2286 (⊆).
   - Better: write out AND, OR, NOT, IMPLIES in text if symbols seem problematic.
   - Superscripts: write "2^n" not "2ⁿ".

   THEORY OF COMPUTATION:
   - Transition functions: write as delta(q0, a) = q1 or δ(q0, a) = q1.
   - Regex: write (a or b)* abb — NOT (a|b)*abb (pipe can be misinterpreted).
   - States: q0, q1, q2 (no subscript unicode).

   LINEAR ALGEBRA / CALCULUS / ENG MATHS:
   - Summation: use ∑ (Unicode) or "sum from i=1 to n".
   - Fractions: write as (a/b).
   - Matrices: describe as "a 2x2 matrix with elements...".

4. OPTIONS FIELD
   - Must always be a JSON object with exactly 4 keys: "A", "B", "C", "D".
   - Set "options": null for NAT types.
`;

const SUBJECT_EXTRA_RULES = {
  DL: `
DIGITAL LOGIC SPECIFIC:
- Always write complements as A' B' C' (apostrophe notation).
- SOP/POS forms: F = AB' + A'B is correct.
`,
  TOC: `
THEORY OF COMPUTATION SPECIFIC:
- Write regex as plain text: (a or b)* abb — NOT (a|b)*abb (pipe | breaks JSON parsing).
- Transition functions: write "delta(q0, a) = q1" not "δ(q0,a)=q1".
- States: q0, q1, q2 (no subscript unicode).
- NEVER use curly braces { } inside string values.
- No LaTeX. No markdown. No raw symbols.
`,
  ALGO: `
ALGORITHMS SPECIFIC:
- Pseudocode in questions: use \\n for line breaks.
- Array contents: write as "arr = {1, 2, 3}" — but ensure it doesn't break JSON.
`,
  PROG: `
C PROGRAMMING SPECIFIC:
- ALL double quotes inside C code MUST be escaped as \\".
- Multiline code: use \\n between lines.
`,
  DBMS: `
DBMS SPECIFIC:
- SQL string literals: single quotes only — WHERE city = 'Delhi'.
- Relational algebra symbols: π σ ⋈ ÷ ρ — safe Unicode.
`,
  CD: `
COMPILER DESIGN SPECIFIC:
- Grammar rules: ALWAYS use ASCII -> not Unicode arrow.
- FIRST/FOLLOW: FIRST(E) = (id, (, epsilon) — use parentheses instead of curly braces for sets if possible.
`,
  DM: `
DISCRETE MATH SPECIFIC:
- Logic: write AND, OR, NOT, IMPLIES instead of symbols if they cause issues.
- Sets: write "the set containing a, b, c" OR use (a, b, c) with parens.
- NEVER use raw curly braces { } inside string values.
- Use unicode escape for symbols: \\u2200 (∀), \\u2203 (∃), \\u2208 (∈).
`,
  EngMaths: `
ENGINEERING MATHEMATICS SPECIFIC:
- Write math as plain text: "x^2 + 3x + 2" not "x² + 3x + 2".
- Fractions: write "(a/b)" not unicode fraction chars.
- Matrices: describe as "a 2x2 matrix with elements...".
- No LaTeX. No markdown symbols.
`,
};

const QUESTION_SCHEMA = `
Each question must be a JSON object with EXACTLY these fields:
{
  "set_number":    <integer 1-2>,
  "subject":       <string — exact subject code>,
  "topic":         <string>,
  "subtopic":      <string>,
  "difficulty":    "easy" | "medium" | "hard",
  "marks":         1 | 2,
  "question_type": "MCQ" | "MSQ" | "NAT",
  "question_text": <string — the full question, \\n for line breaks>,
  "options":       {"A": <string>, "B": <string>, "C": <string>, "D": <string>} | null for NAT,
  "correct_answer": "A" | "B" | "C" | "D" | <string> (e.g. "A,C" or "42"),
  "explanation":   <string — plain text, max 3 sentences>,
  "key_refs":      [<string>],
  "youtube_queries": [<string>],
  "diagram":       <object> | null,
  "negative_marks": <number: 0.33 for 1-mark MCQ, 0.67 for 2-mark MCQ, 0 for MSQ/NAT>,
  "validated":     false,
  "generated_by":  <string: modelName>,
  "needs_image":   <boolean>,
  "image_html":    <string> | null
}
`;

function getSystemInstruction(subjectCode) {
  const subjectRules = SUBJECT_EXTRA_RULES[subjectCode] || '';
  return `You are a GATE CS question generator.\n\n${JSON_SAFETY_RULES}\n${subjectRules}\n\nQUESTION SCHEMA:\n${QUESTION_SCHEMA}`;
}

export function buildPrompt({
  setNumber,
  subject,
  batchIndex,
  questionsNeeded,
  marksDistribution,
  typeDistribution,
  modelName
}) {
  const hasDiagram = DIAGRAM_SUBJECTS[subject.code];
  const diagramInstruction = hasDiagram
    ? `\nSome questions for ${subject.name} may include diagrams. If a diagram would help understanding, include a "diagram" field with type "${hasDiagram.type}" and valid ${hasDiagram.type === 'mermaid' ? 'Mermaid.js' : 'SVG descriptor'} syntax in the "data" field. Use diagrams for: ${hasDiagram.description}. If no diagram is needed, set "diagram" to null.`
    : '\nSet the "diagram" field to null for all questions in this batch.';

  const topicList = subject.topics.join(', ');

  const prompt = `Generate exactly ${questionsNeeded} GATE Computer Science exam questions for the subject "${subject.name}".

SUBJECT: ${subject.name} (code: "${subject.code}")
SET NUMBER: ${setNumber}
BATCH: ${batchIndex + 1}

TOPICS TO COVER (pick from these): ${topicList}

MARKS DISTRIBUTION FOR THIS BATCH:
- 1-mark questions: ${marksDistribution.oneMark}
- 2-mark questions: ${marksDistribution.twoMark}

QUESTION TYPE DISTRIBUTION FOR THIS BATCH:
- MCQ (single correct): ${typeDistribution.MCQ || 0}
- MSQ (multiple select): ${typeDistribution.MSQ || 0}
- NAT (numerical answer): ${typeDistribution.NAT || 0}

DIFFICULTY MIX: Include a mix of easy, medium, and hard questions appropriate for GATE CS level.
${diagramInstruction}

CREATIVITY AND VARIETY RULES (CRITICAL):
- DO NOT rely on standard textbook examples or repetitive templates. Invent highly creative and distinct scenarios.
- Ensure high variance in question structures (mix theoretical statements, mathematical derivations, word problems, and code tracing).
- Use diverse and unique entity names, randomized numeric values, and test specific edge cases.
- DO NOT repeat question concepts or patterns from previous batches or sets. Every cycle must feel entirely fresh and unpredictable.

CRITICAL FORMAT RULES:
- set_number must be ${setNumber}
- subject must be "${subject.code}"
- generated_by must be "${modelName}"
- negative_marks: 0.33 for 1-mark MCQ, 0.67 for 2-mark MCQ, 0 for MSQ/NAT
- validated must be false

Now generate exactly ${questionsNeeded} questions. Output ONLY the JSON array. Nothing else.`;

  return {
    systemInstruction: getSystemInstruction(subject.code),
    prompt
  };
}

export function calculateBatchDistribution(subject, batchIndex, batchSize) {
  const totalQs = subject.questionsPerSet;
  const startIdx = batchIndex * batchSize;
  const endIdx = Math.min(startIdx + batchSize, totalQs);
  const questionsNeeded = endIdx - startIdx;

  const ratio = questionsNeeded / totalQs;
  const oneMark = Math.round(subject.oneMarkCount * ratio);
  const twoMark = questionsNeeded - oneMark;

  const types = subject.questionTypes;
  let mcq = Math.round((types.MCQ || 0) * ratio);
  let msq = Math.round((types.MSQ || 0) * ratio);
  let nat = questionsNeeded - mcq - msq;
  if (nat < 0) { mcq += nat; nat = 0; }

  return {
    questionsNeeded,
    marksDistribution: { oneMark, twoMark },
    typeDistribution: { MCQ: mcq, MSQ: msq, NAT: nat }
  };
}
