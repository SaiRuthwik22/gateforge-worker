import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const staged = await prisma.question.count({ where: { is_staged: true } });
  const live = await prisma.question.count({ where: { is_staged: false } });
  const sets = await prisma.question.groupBy({
    by: ['set_number', 'is_staged'],
    _count: { id: true }
  });
  console.log(`Staged total: ${staged}`);
  console.log(`Live total: ${live}`);
  console.log('Breakdown by set:');
  console.table(sets.map(s => ({ Set: s.set_number, Staged: s.is_staged, Count: s._count.id })));
}
main().then(() => process.exit(0));
