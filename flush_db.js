import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function flush() {
  console.log('Flushing database...');
  const q = await prisma.question.deleteMany();
  console.log(`Deleted ${q.count} questions`);
  const j = await prisma.generationJob.deleteMany();
  console.log(`Deleted ${j.count} generation jobs`);
  const m = await prisma.mockSet.deleteMany();
  console.log(`Deleted ${m.count} mock sets`);
  await prisma.$disconnect();
  console.log('✓ Database flushed');
}

flush();
