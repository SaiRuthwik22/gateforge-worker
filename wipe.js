import 'dotenv/config';
import { purgeAllData } from './src/db/jobs.js';
import { startWorkerLoop } from './src/worker.js';

async function main() {
  if (process.env.CONFIRM_DB_WIPE !== 'I_UNDERSTAND') {
    console.error('Refusing wipe: set CONFIRM_DB_WIPE=I_UNDERSTAND');
    process.exit(1);
  }
  try {
    console.log("Starting full DB wipe...");
    await purgeAllData();
    console.log("DB wiped. Starting generation loop...");
    await startWorkerLoop();
    console.log("Generation complete!");
    process.exit(0);
  } catch (err) {
    console.error("Error:", err);
    process.exit(1);
  }
}

main();
