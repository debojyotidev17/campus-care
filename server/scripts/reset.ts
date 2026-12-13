import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
dotenv.config();

const dbPath = path.resolve(process.env.DATABASE_PATH || './server/data/campuscare.sqlite');
for (const suffix of ['', '-wal', '-shm']) {
  const target = `${dbPath}${suffix}`;
  if (fs.existsSync(target)) fs.unlinkSync(target);
}

const { initSchema, seedDatabase, DEMO_USERS } = await import('../src/db.js');
const { isDemoMode } = await import('../src/auth.js');

initSchema();
seedDatabase({ seedCases: true });

console.log(`Database reset and seeded at ${dbPath}`);
console.log('Seeded: 5 departments, 3 students, 5 staff, 1 admin, 24 cases (CC-1001 to CC-1024).');

if (isDemoMode()) {
  console.log('\nDemo accounts (DEMO_MODE=true):');
  for (const u of DEMO_USERS) {
    console.log(`  [${u.role}] ${u.name} — ${u.email} / ${u.password}`);
  }
}
