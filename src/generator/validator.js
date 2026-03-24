// ─── Question Validator ─────────────────────────────────────────────────────
// Validates and sanitizes Gemini output using Zod schemas.

import { QuestionSchema } from '../config/schema.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * Validate and sanitize a batch of questions from Gemini output
 *
 * @param {any} data - Parsed JSON data from Gemini
 * @param {Object} context - Expected context for cross-validation
 * @param {number} context.setNumber
 * @param {string} context.subjectCode
 * @param {string} context.modelName
 * @returns {{ valid: boolean, data: Array, errors: string[] }}
 */
export function validateBatch(data, context) {
  const errors = [];

  // Ensure it's an array
  if (!Array.isArray(data)) {
    // Sometimes LLM wraps in an object like { questions: [...] }
    if (data && typeof data === 'object') {
      const keys = Object.keys(data);
      const arrKey = keys.find(k => Array.isArray(data[k]));
      if (arrKey) {
        data = data[arrKey];
      } else {
        return { valid: false, data: [], errors: ['Response is not an array'] };
      }
    } else {
      return { valid: false, data: [], errors: ['Response is not an array'] };
    }
  }

  // Per-question Zod validation (NOT all-or-nothing)
  const zodPassed = [];
  for (let i = 0; i < data.length; i++) {
    const result = QuestionSchema.safeParse(data[i]);
    if (result.success) {
      zodPassed.push(result.data);
    } else {
      const zodErrors = result.error.issues.map(
        issue => `[Q${i}.${issue.path.join('.')}] ${issue.message}`
      );
      errors.push(...zodErrors);
      console.warn(`[Validator] Q${i} failed Zod:`, zodErrors.join('; '));
    }
  }

  if (zodPassed.length === 0) {
    return { valid: false, data: [], errors };
  }

  // Cross-validation: ensure questions match expected context
  const validatedQuestions = [];

  for (let i = 0; i < zodPassed.length; i++) {
    const parsed = { ...zodPassed[i] };
    
    // Safely parse stringified options or diagrams BEFORE validation logic
    if (typeof parsed.options === 'string') {
      try { parsed.options = JSON.parse(parsed.options); }
      catch (e) { /* ignore */ }
    }
    if (typeof parsed.diagram === 'string') {
      try { parsed.diagram = JSON.parse(parsed.diagram); }
      catch (e) { /* ignore */ }
    }

    delete parsed.id; // Strip any AI-generated id
    const q = { 
      ...parsed,
      id: uuidv4()  // Server-generated UUID always wins
    };
    const qErrors = [];

    // Fix set_number if wrong
    if (q.set_number !== context.setNumber) {
      q.set_number = context.setNumber;
    }

    // Fix subject if wrong
    if (q.subject !== context.subjectCode) {
      q.subject = context.subjectCode;
    }

    // Fix generated_by if wrong
    if (q.generated_by !== context.modelName) {
      q.generated_by = context.modelName;
    }

    // Validate MCQ: must have options, single answer
    if (q.question_type === 'MCQ') {
      if (!q.options) {
        qErrors.push(`Q${i}: MCQ must have options`);
        continue;
      }
      if (!['A', 'B', 'C', 'D'].includes(q.correct_answer)) {
        // Try to fix
        const upper = q.correct_answer?.toUpperCase?.();
        if (upper && ['A', 'B', 'C', 'D'].includes(upper)) {
          q.correct_answer = upper;
        } else {
          qErrors.push(`Q${i}: MCQ correct_answer invalid: ${q.correct_answer}`);
        }
      }
      q.negative_marks = q.marks === 1 ? 0.33 : 0.67;
    }

    // Validate MSQ: must have options, comma-separated answers
    if (q.question_type === 'MSQ') {
      if (!q.options) {
        qErrors.push(`Q${i}: MSQ must have options`);
        continue;
      }
      const answers = q.correct_answer.split(',').map(a => a.trim());
      const validAnswers = answers.every(a => ['A', 'B', 'C', 'D'].includes(a));
      if (!validAnswers) {
        qErrors.push(`Q${i}: MSQ correct_answer invalid: ${q.correct_answer}`);
      }
      q.negative_marks = 0;
    }

    // Validate NAT: must NOT have options, answer must be numeric
    if (q.question_type === 'NAT') {
      q.options = null;
      q.negative_marks = 0;
      if (isNaN(Number(q.correct_answer))) {
        qErrors.push(`Q${i}: NAT answer not numeric: ${q.correct_answer}`);
      }
    }

    // Validate marks
    if (q.marks !== 1 && q.marks !== 2) {
      q.marks = q.marks > 1 ? 2 : 1;
    }

    // Final check for diagram object shape
    if (q.diagram) {
      if (typeof q.diagram === 'object' && !Array.isArray(q.diagram)) {
        if (!q.diagram.type || !q.diagram.data) {
          qErrors.push(`Q${i}: diagram must have 'type' and 'data' fields`);
        }
      } else {
        qErrors.push(`Q${i}: diagram must be an object or null`);
      }
    }

    if (qErrors.length > 0) {
      errors.push(...qErrors);
    } else {
      validatedQuestions.push(q);
    }
  }

  return {
    valid: validatedQuestions.length > 0,
    data: validatedQuestions,
    errors
  };
}
