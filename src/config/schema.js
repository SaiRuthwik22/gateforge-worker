// ─── Zod Schemas for Question Validation ────────────────────────────────────
// Every Gemini API response MUST conform exactly to these schemas.
// The Zod validator rejects anything that does not match.

import { z } from 'zod';

/**
 * Single question schema — validates one question from Gemini output
 */
export const QuestionSchema = z.object({
  set_number:     z.coerce.number().int().min(1).max(10),
  subject:        z.string().min(1),
  topic:          z.string().min(1),
  subtopic:       z.string().nullable().optional().default(null),
  difficulty:     z.enum(['easy', 'medium', 'hard']),
  marks:          z.coerce.number().int().min(1).max(2),
  question_type:  z.enum(['MCQ', 'MSQ', 'NAT']),
  question_text:  z.string().min(10),
  options:        z.any().nullable().optional().default(null),
  correct_answer: z.string().min(1),
  explanation:    z.string().min(1),
  diagram:        z.any().nullable().optional().default(null),
  negative_marks: z.coerce.number().optional().default(0),
  validated:      z.boolean().optional().default(false),
  generated_by:   z.string().optional().default(''),
  needs_image:    z.boolean().optional().default(false),
  image_html:     z.string().nullable().optional().default(null),
  key_refs:       z.array(z.string()).optional().default([]),
  youtube_queries: z.array(z.string()).optional().default([])
}).passthrough();

/**
 * Batch schema — validates array of 1-10 questions (lenient max)
 */
export const BatchSchema = z.array(QuestionSchema).min(1).max(10);

/**
 * Validate a single question
 */
export function validateQuestion(data) {
  return QuestionSchema.safeParse(data);
}

/**
 * Validate a batch of questions
 */
export function validateBatch(data) {
  return BatchSchema.safeParse(data);
}
