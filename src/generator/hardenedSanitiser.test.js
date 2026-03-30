import fs from 'fs';
import dotenv from 'dotenv';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { sanitiseGeminiJSON } from './geminiSanitiser.js';
import { getSubjectByCode } from '../config/subjects.js';
import { buildPrompt } from './promptBuilder.js';

dotenv.config();

/**
 * Stress Test script for tough GATE subjects.
 * Targets: TOC, DBMS, OS, Discrete Maths
 * Uses: gemini-2.5-flash with GEMINI_API_KEY_4
 */
async function runStressTest() {
  const apiKey = process.env.GEMINI_API_KEY_4;
  if (!apiKey || apiKey.includes('PASTE_YOUR_FOURTH_KEY_HERE')) {
    console.error('ERROR: GEMINI_API_KEY_4 is missing or not set in .env');
    process.exit(1);
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelName = 'gemini-2.5-flash';
  const model = genAI.getGenerativeModel({ model: modelName });

  const testSubjects = ['TOC', 'DBMS', 'OS', 'DiscMaths'];
  const questionsPerSubject = 10;

  console.log(`[StressTest] Starting live generation for: ${testSubjects.join(', ')}`);
  console.log(`[StressTest] Model: ${modelName} | Total questions: ${testSubjects.length * questionsPerSubject}`);

  for (let i = 0; i < testSubjects.length; i++) {
    const code = testSubjects[i];
    const subject = getSubjectByCode(code);
    const fileName = i === 0 ? 'test.txt' : `test${i}.txt`;

    console.log(`\n[${code}] Generating 10 questions... (Output: ${fileName})`);

    try {
      // Mock some distributions for the prompt builder
      const distribution = {
        questionsNeeded: questionsPerSubject,
        marksDistribution: { oneMark: 5, twoMark: 5 },
        typeDistribution: { MCQ: 6, MSQ: 2, NAT: 2 }
      };

      const { systemInstruction, prompt } = buildPrompt({
        setNumber: 1,
        subject,
        batchIndex: 0,
        questionsNeeded: distribution.questionsNeeded,
        marksDistribution: distribution.marksDistribution,
        typeDistribution: distribution.typeDistribution,
        modelName: modelName
      });

      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: systemInstruction }] }
      });

      const rawText = result.response.text();
      console.log(`[${code}] Raw response received (${rawText.length} chars)`);

      // Sanitise using our aggressive recovery logic
      let processedData;
      try {
        processedData = sanitiseGeminiJSON(rawText, code);
        console.log(`[${code}] ✓ Sanitisation successful. Extracted ${processedData.length} questions.`);
      } catch (err) {
        console.error(`[${code}] ✗ Sanitisation failed: ${err.message}`);
        processedData = { error: 'Sanitisation failed', raw: rawText };
      }

      // Write to file
      const outputBuffer = [
        `=== SUBJECT: ${subject.name} (${code}) ===`,
        `=== MODEL: ${modelName} ===`,
        `=== TIMESTAMP: ${new Date().toISOString()} ===`,
        `=== RAW RESPONSE ===\n${rawText}\n`,
        `=== PROCESSSED JSON ===\n${JSON.stringify(processedData, null, 2)}`
      ].join('\n\n');

      fs.writeFileSync(fileName, outputBuffer);
      console.log(`[${code}] ✓ Results written to ${fileName}`);

    } catch (err) {
      console.error(`[${code}] ✗ API Call failed:`, err.message);
      fs.writeFileSync(fileName, `ERROR: ${err.message}\n\nSTACK: ${err.stack}`);
    }
  }

  console.log('\n[StressTest] All subjects completed.');
}

runStressTest().catch(err => {
  console.error('[StressTest] Fatal error:', err);
  process.exit(1);
});
