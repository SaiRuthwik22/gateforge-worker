import { DIAGRAM_SUBJECTS } from '../config/subjects.js';

// ─── Core JSON safety rules (injected into every prompt) ─────────────────────
const JSON_SAFETY_RULES = `
CRITICAL — JSON OUTPUT RULES (read before generating):

1. OUTPUT FORMAT
   - Return ONLY a raw JSON array. No markdown, no backticks, no \`\`\`json fences, no preamble.
   - Start your response with [ and end with ]. Nothing before or after.

2. STRING VALUES — FORBIDDEN characters and patterns
   a) Never use a raw (unescaped) newline inside a string value.
      Wrong : "question_text": "line one
                                line two"
      Correct: "question_text": "line one\\nline two"

   b) Never use an unescaped double quote inside a string value.
      Wrong : "question_text": "Run printf("hello")"
      Correct: "question_text": "Run printf(\\"hello\\")"

   c) Never use a lone backslash. Every \\ must be doubled.
      Wrong : "explanation": "Use \\frac{a}{b}"
      Correct: "explanation": "Use \\\\frac{a}{b}"
      Better : avoid LaTeX backslash notation entirely — use Unicode or words instead.

   d) No trailing commas in objects or arrays.
      Wrong : {"A": "option", "B": "option",}
      Correct: {"A": "option", "B": "option"}

3. MATHEMATICAL NOTATION — use these conventions consistently

   BOOLEAN / DIGITAL LOGIC:
   - Complement of A → write A' (apostrophe), NOT Ā, NOT Ā (combining overline)
   - AND: use · or just concatenation (AB), OR: use +, XOR: use ⊕
   - Example: F = A'B + AB'C is correct. F = ĀB + AB̄C is wrong.

   LOGIC / DISCRETE MATH:
   - Use Unicode symbols directly: ∧ ∨ ¬ → ↔ ∀ ∃ ∈ ∉ ⊆ ⊂ ∩ ∪ ∅
   - These are safe in JSON strings. Do NOT use LaTeX (\\land, \\lor, \\neg etc.)

   THEORY OF COMPUTATION:
   - Transition functions: write as delta(q0, a) = q1 or δ(q0, a) = q1
   - Arrow in productions: use -> (ASCII), not → (Unicode arrow U+2192)
   - Example: S -> aSb | ε  (ε is fine as Unicode)

   COMPILER DESIGN:
   - Grammar rules: E -> E + T | T  (ASCII arrow, pipe separator)
   - FIRST/FOLLOW sets: FIRST(E) = {id, (}  (curly braces are fine in JSON string values)
   - Do NOT use → (Unicode) for grammar productions — use ASCII ->

   ALGORITHMS / DATA STRUCTURES:
   - Recurrence relations: T(n) = 2T(n/2) + n  (plain ASCII, safe)
   - Array initialisers in question text: write as "arr = [1, 2, 3]" not C syntax
   - Big-O: O(n log n), Θ(n²), Ω(n)  — Unicode superscripts OK

   PROGRAMMING — C CODE:
   - If a question contains C code, put the entire code block in the question_text as a single line using \\n for line breaks.
   - Escape all double quotes inside C code: printf(\\"hello\\") not printf("hello")
   - Example:
     "question_text": "What is the output?\\n\\nint main() {\\n  printf(\\"Hello\\");\\n  return 0;\\n}"
   - Avoid #include with quoted headers if possible; use angle brackets: #include <stdio.h>

   SQL / DBMS:
   - Use single quotes for SQL string literals: WHERE name = 'Alice'  NOT "Alice"
   - Relational algebra: use π σ ⋈ ÷ ρ (Unicode, safe)
   - Functional dependencies: A -> BC  (ASCII arrow, NOT →)

   COMPUTER ORGANISATION:
   - Register transfer: use <- for assignment: R1 <- R2 + R3  (ASCII, not ←)
   - IEEE 754: write exponent as ^: 1.mantissa × 2^(exp-127)
   - Hex/binary: 0xFF, 0b1010 (safe as-is)

   COMPUTER NETWORKS:
   - IP notation: 192.168.1.0/24  (safe)
   - Do NOT embed markdown tables inside string values

   LINEAR ALGEBRA / CALCULUS:
   - Matrices: describe as "the matrix [[1,2],[3,4]]" or use words
   - Summation: use ∑ (Unicode), not \\sum
   - Integration: use ∫ (Unicode), not \\int
   - Square root: √ (Unicode), not \\sqrt
   - Fractions: write as (a/b) or "a divided by b", not \\frac{a}{b}

4. OPTIONS FIELD
   - Must always be a JSON object with exactly 4 keys: "A", "B", "C", "D"
   - For NAT question types, set "options": null
   - All option values must be strings, even if the answer is a number.
   - Example: {"A": "O(n)", "B": "O(n log n)", "C": "O(n²)", "D": "O(1)"}

5. EXPLANATION FIELD
   - Plain text only. No markdown formatting (no **, no *, no #).
   - Use \\n for line breaks if needed.
   - Max 3 sentences.

6. METADATA RULES
   - Include "key_refs": An array of 1-3 short string references (e.g., standard textbooks like "Cormen et al. Chapter 4")
   - Include "youtube_queries": An array of 1-2 string search queries for YouTube tutorials exactly matching this concept
   - Include "needs_image": boolean if question has diagrams, tables, heavy matrix notation, code blocks etc.
   - Include "image_html": self-contained HTML string if needs_image is true (else null)
`;

const SUBJECT_EXTRA_RULES = {
  DL: `
DIGITAL LOGIC SPECIFIC:
- Always write complements as A' B' C' (apostrophe notation)
- SOP/POS forms: F = AB' + A'B is correct
- Karnaugh map descriptions: describe groupings in text, no table syntax
- Truth table: describe in question_text as text rows, not markdown tables
`,
  TOC: `
TOC SPECIFIC:
- DFA/NFA transitions: delta(state, symbol) = state or as a table described in text
- Grammar: always ASCII arrow ->  never Unicode ->
- Language descriptions: use set-builder notation with words if symbols are ambiguous
- Turing machine: describe tape contents as "tape: [a, b, b, a]" (array notation)
`,
  ALGO: `
ALGORITHMS SPECIFIC:
- Pseudocode in questions: use \\n for line breaks, no raw newlines
- Array contents in code: write as "arr = {1, 2, 3}" — curly braces fine inside JSON strings
- If a question shows code with string literals, escape inner double quotes with \\"
- Recurrence: T(n) = 2T(n/2) + Θ(n) — this notation is safe
`,
  PROG: `
C PROGRAMMING SPECIFIC:
- ALL double quotes inside C code MUST be escaped as \\"
- printf(\\"format\\") scanf(\\"format\\") — mandatory escaping
- String literals in code: char *s = \\"hello\\" — escaped
- #include: prefer angle bracket form: #include <stdio.h>
- Multiline code: use \\n between lines, NEVER a real newline inside the JSON string
- Pointer syntax: int *p is fine, no escaping needed
`,
  DBMS: `
DBMS SPECIFIC:
- SQL string literals: single quotes only — WHERE city = 'Delhi'
- Never use double quotes for SQL strings
- Relational algebra symbols: π σ ⋈ ÷ ρ — all safe Unicode
- FD notation: A -> BC  (ASCII arrow)
- Normalisation: write as "1NF", "2NF", "BCNF" — plain text
`,
  CD: `
COMPILER DESIGN SPECIFIC:
- Grammar rules: ALWAYS use ASCII -> not Unicode ->
- ε (epsilon) for empty production is fine: S -> ε
- FIRST/FOLLOW: FIRST(E) = {id, (, ε} — curly braces fine in strings
- Parse table descriptions: describe in text, no markdown table syntax inside JSON strings
- Ambiguity: describe grammar rules as text lines separated by \\n
`,
  DM: `
DISCRETE MATH SPECIFIC:
- Logic symbols ∧ ∨ ¬ → ↔ ∀ ∃ are all fine as Unicode in strings
- Set notation ∈ ∉ ⊆ ⊂ ∩ ∪ ∅ — all fine
- Proof steps: separate with \\n, not raw newlines
- Combinatorics: C(n,r) or ⁿCᵣ notation — both fine
- Graph notation: G = (V, E) — safe
`,
};

const QUESTION_SCHEMA = `
Each question must be a JSON object with EXACTLY these fields:
{
  "set_number":    <integer 1-5>,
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
