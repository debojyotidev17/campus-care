import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
dotenv.config();

const databasePath = process.env.DATABASE_PATH || './server/data/campuscare.sqlite';
if (databasePath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
export const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, categories TEXT NOT NULL,
  issueTypes TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, location TEXT NOT NULL,
  workingHours TEXT NOT NULL, requiredDocuments TEXT NOT NULL, nextSteps TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('student','staff','admin')),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  passwordHash TEXT NOT NULL,
  studentId TEXT,
  departmentId TEXT REFERENCES departments(id),
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS routing_rules (
  id TEXT PRIMARY KEY,
  issueType TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  departmentId TEXT NOT NULL REFERENCES departments(id),
  active INTEGER NOT NULL DEFAULT 1,
  updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY, studentId TEXT NOT NULL, description TEXT NOT NULL, summary TEXT NOT NULL,
  category TEXT NOT NULL, issueType TEXT NOT NULL, urgency TEXT NOT NULL,
  missingInfo TEXT NOT NULL, departmentId TEXT NOT NULL REFERENCES departments(id), status TEXT NOT NULL,
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS case_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caseId TEXT NOT NULL REFERENCES cases(id), sender TEXT NOT NULL,
  message TEXT NOT NULL, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS case_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caseId TEXT NOT NULL REFERENCES cases(id), eventType TEXT NOT NULL,
  description TEXT NOT NULL, oldDepartmentId TEXT, newDepartmentId TEXT,
  actorUserId TEXT, actorRole TEXT, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId TEXT,
  role TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entityId TEXT,
  details TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
`);

// Safe migrations for pre-existing local SQLite databases
const deptCols = (db.prepare('PRAGMA table_info(departments)').all() as any[]).map(c => c.name);
if (!deptCols.includes('active')) db.exec('ALTER TABLE departments ADD COLUMN active INTEGER NOT NULL DEFAULT 1');

const eventCols = (db.prepare('PRAGMA table_info(case_events)').all() as any[]).map(c => c.name);
if (!eventCols.includes('actorUserId')) db.exec('ALTER TABLE case_events ADD COLUMN actorUserId TEXT');
if (!eventCols.includes('actorRole')) db.exec('ALTER TABLE case_events ADD COLUMN actorRole TEXT');

export type Role = 'student' | 'staff' | 'admin';

export type Department = {
  id: string; name: string; description: string; categories: string[]; issueTypes: string[];
  email: string; phone: string; location: string; workingHours: string; requiredDocuments: string[]; nextSteps: string[];
  active: boolean;
};

export type UserRecord = {
  id: string; role: Role; name: string; email: string; passwordHash: string;
  studentId: string | null; departmentId: string | null; active: boolean; createdAt: string;
};

export type SafeUser = Omit<UserRecord, 'passwordHash'>;

export type RoutingRule = {
  id: string; issueType: string; category: string; departmentId: string; active: boolean; updatedAt: string;
};

const seedDepartments: Omit<Department, 'active'>[] = [
  { id:'scholarships', name:'Scholarship Department', description:'Scholarship applications, eligibility checks, and disbursement questions.', categories:['Scholarship'], issueTypes:['Scholarship disbursement','Scholarship eligibility','Document verification'], email:'scholarships@northstar.edu', phone:'+1 (555) 014-2031', location:'Student Services, Building A · Room 214', workingHours:'Mon–Fri, 9:00 AM–4:30 PM', requiredDocuments:['Student ID','Scholarship application ID','Payment status screenshot'], nextSteps:['Check your application status in the student portal.','Bring your application ID and payment record when contacting the team.'] },
  { id:'student-section', name:'Student Section', description:'Enrollment status, student records, certificates, and document verification.', categories:['Student Administration','Scholarship'], issueTypes:['Enrollment verification','Income certificate verification','Student record update'], email:'studentsection@northstar.edu', phone:'+1 (555) 014-2044', location:'Main Administration, Ground Floor · Counter 3', workingHours:'Mon–Fri, 9:30 AM–4:00 PM', requiredDocuments:['Student ID','Enrollment receipt','Relevant certificate'], nextSteps:['Confirm your current enrollment status.','Bring the original document and one copy for verification.'] },
  { id:'accounts', name:'Accounts Department', description:'Fee payments, refunds, receipts, and transaction mismatches.', categories:['Finance'], issueTypes:['Fee payment mismatch','Refund request','Payment receipt'], email:'accounts@northstar.edu', phone:'+1 (555) 014-2070', location:'Administration Block, Building C · Room 108', workingHours:'Mon–Fri, 10:00 AM–4:00 PM', requiredDocuments:['Student ID','Transaction reference','Bank or payment receipt'], nextSteps:['Keep the transaction reference handy.','Do not share full card or bank account numbers.'] },
  { id:'examinations', name:'Examination Department', description:'Examination forms, hall tickets, schedules, and result queries.', categories:['Examination'], issueTypes:['Hall ticket issue','Examination form','Result query'], email:'exams@northstar.edu', phone:'+1 (555) 014-2088', location:'Academic Services, Building B · Room 102', workingHours:'Mon–Fri, 9:00 AM–4:00 PM', requiredDocuments:['Student ID','Exam registration number','Relevant form or screenshot'], nextSteps:['Check that your exam registration is submitted.','Include the exam name and term in your request.'] },
  { id:'it-support', name:'IT Support', description:'Student portal access, account login, and campus technology problems.', categories:['Technical'], issueTypes:['Portal login issue','Website error','Account access'], email:'helpdesk@northstar.edu', phone:'+1 (555) 014-2099', location:'Library Annex · Technology Help Desk', workingHours:'Mon–Fri, 8:30 AM–5:00 PM', requiredDocuments:['Student ID','Error message or screenshot','Device and browser details'], nextSteps:['Try resetting your campus password once.','Never share your password or one-time codes.'] },
];

const insertDepartment = db.prepare(`INSERT OR IGNORE INTO departments (id,name,description,categories,issueTypes,email,phone,location,workingHours,requiredDocuments,nextSteps,active) VALUES (@id,@name,@description,@categories,@issueTypes,@email,@phone,@location,@workingHours,@requiredDocuments,@nextSteps,1)`);
for (const d of seedDepartments) {
  insertDepartment.run({ ...d, categories:JSON.stringify(d.categories), issueTypes:JSON.stringify(d.issueTypes), requiredDocuments:JSON.stringify(d.requiredDocuments), nextSteps:JSON.stringify(d.nextSteps) });
}

const seedRouting = db.prepare(`INSERT OR IGNORE INTO routing_rules (id,issueType,category,departmentId,active,updatedAt) VALUES (?,?,?,?,1,?)`);
const seedTime = new Date().toISOString();
for (const d of seedDepartments) {
  for (const issueType of d.issueTypes) {
    const ruleId = `rule-${d.id}-${issueType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    seedRouting.run(ruleId, issueType, d.categories[0], d.id, seedTime);
  }
}

export const DEMO_PASSWORDS = {
  student: 'Student@123',
  staff: 'Staff@123',
  admin: 'Admin@123',
};

const seedUsers: Array<{ id: string; role: Role; name: string; email: string; password: string; studentId: string | null; departmentId: string | null }> = [
  { id:'usr-stu-1', role:'student', name:'Maya Lin', email:'maya.student@northstar.edu', password:DEMO_PASSWORDS.student, studentId:'STU-1001', departmentId:null },
  { id:'usr-stu-2', role:'student', name:'Alex Rivera', email:'alex.student@northstar.edu', password:DEMO_PASSWORDS.student, studentId:'STU-1002', departmentId:null },
  { id:'usr-stu-3', role:'student', name:'Priya Nair', email:'priya.student@northstar.edu', password:DEMO_PASSWORDS.student, studentId:'STU-1003', departmentId:null },
  { id:'usr-stf-sch', role:'staff', name:'Sarah Chen', email:'scholarships.staff@northstar.edu', password:DEMO_PASSWORDS.staff, studentId:null, departmentId:'scholarships' },
  { id:'usr-stf-sec', role:'staff', name:'Marcus Vance', email:'studentsection.staff@northstar.edu', password:DEMO_PASSWORDS.staff, studentId:null, departmentId:'student-section' },
  { id:'usr-stf-acc', role:'staff', name:'Elena Rostova', email:'accounts.staff@northstar.edu', password:DEMO_PASSWORDS.staff, studentId:null, departmentId:'accounts' },
  { id:'usr-stf-exm', role:'staff', name:'David Okafor', email:'exams.staff@northstar.edu', password:DEMO_PASSWORDS.staff, studentId:null, departmentId:'examinations' },
  { id:'usr-stf-it', role:'staff', name:'Jordan Patel', email:'it.staff@northstar.edu', password:DEMO_PASSWORDS.staff, studentId:null, departmentId:'it-support' },
  { id:'usr-adm-1', role:'admin', name:'System Administrator', email:'admin@northstar.edu', password:DEMO_PASSWORDS.admin, studentId:null, departmentId:null },
];

const existingUsersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as any).c;
if (existingUsersCount === 0) {
  const insertUser = db.prepare(`INSERT OR IGNORE INTO users (id,role,name,email,passwordHash,studentId,departmentId,active,createdAt) VALUES (?,?,?,?,?,?,?,1,?)`);
  for (const u of seedUsers) {
    const hash = bcrypt.hashSync(u.password, 10);
    insertUser.run(u.id, u.role, u.name, u.email.toLowerCase(), hash, u.studentId, u.departmentId, seedTime);
  }
}

export function parseDepartment(row: any): Department | null {
  if (!row) return null;
  return { ...row, categories:JSON.parse(row.categories), issueTypes:JSON.parse(row.issueTypes), requiredDocuments:JSON.parse(row.requiredDocuments), nextSteps:JSON.parse(row.nextSteps), active:Boolean(row.active) };
}
export function getDepartments(includeInactive = false): Department[] {
  const sql = includeInactive ? 'SELECT * FROM departments ORDER BY name' : 'SELECT * FROM departments WHERE active=1 ORDER BY name';
  return db.prepare(sql).all().map((r:any)=>parseDepartment(r)!);
}
export function getDepartment(id: string, includeInactive = false): Department | null {
  const sql = includeInactive ? 'SELECT * FROM departments WHERE id=?' : 'SELECT * FROM departments WHERE id=? AND active=1';
  return parseDepartment(db.prepare(sql).get(id));
}

export function parseUser(row: any): UserRecord | null {
  if (!row) return null;
  return { ...row, active: Boolean(row.active) };
}
export function sanitizeUser(u: UserRecord | null): SafeUser | null {
  if (!u) return null;
  const { passwordHash: _ph, ...safe } = u;
  return safe;
}
export function getUserByEmail(email: string): UserRecord | null {
  return parseUser(db.prepare('SELECT * FROM users WHERE lower(email)=lower(?)').get(email.trim()));
}
export function getUserById(id: string): UserRecord | null {
  return parseUser(db.prepare('SELECT * FROM users WHERE id=?').get(id));
}
export function getRoutingRules(includeInactive = false): RoutingRule[] {
  const sql = includeInactive ? 'SELECT * FROM routing_rules ORDER BY category, issueType' : 'SELECT * FROM routing_rules WHERE active=1 ORDER BY category, issueType';
  return (db.prepare(sql).all() as any[]).map(r => ({ ...r, active: Boolean(r.active) }));
}
export function writeAuditLog(entry: { userId?: string | null; role?: string | null; action: string; entity: string; entityId?: string | null; details?: any }) {
  db.prepare('INSERT INTO audit_log (userId, role, action, entity, entityId, details, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(entry.userId ?? null, entry.role ?? null, entry.action, entry.entity, entry.entityId ?? null, JSON.stringify(entry.details ?? {}), new Date().toISOString());
}
