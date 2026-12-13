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

export function initSchema() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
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
    tokenVersion INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS routing_rules (
    id TEXT PRIMARY KEY,
    issueType TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL,
    keywords TEXT NOT NULL DEFAULT '[]',
    departmentId TEXT NOT NULL REFERENCES departments(id),
    active INTEGER NOT NULL DEFAULT 1,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY, studentId TEXT NOT NULL, description TEXT NOT NULL, summary TEXT NOT NULL,
    studentSummary TEXT NOT NULL DEFAULT '', staffSummary TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL, issueType TEXT NOT NULL, urgency TEXT NOT NULL,
    missingInfo TEXT NOT NULL, departmentId TEXT NOT NULL REFERENCES departments(id), status TEXT NOT NULL,
    createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS case_aliases (
    oldId TEXT PRIMARY KEY,
    caseId TEXT NOT NULL REFERENCES cases(id)
  );
  CREATE TABLE IF NOT EXISTS case_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, caseId TEXT NOT NULL REFERENCES cases(id), sender TEXT NOT NULL,
    message TEXT NOT NULL, idempotencyKey TEXT, actorUserId TEXT, createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS case_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, caseId TEXT NOT NULL REFERENCES cases(id), eventType TEXT NOT NULL,
    description TEXT NOT NULL, oldDepartmentId TEXT, newDepartmentId TEXT,
    actorUserId TEXT, actorRole TEXT, details TEXT, createdAt TEXT NOT NULL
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
  const addCol = (table: string, col: string, def: string) => {
    const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  addCol('departments', 'active', 'INTEGER NOT NULL DEFAULT 1');
  addCol('users', 'tokenVersion', 'INTEGER NOT NULL DEFAULT 1');
  addCol('routing_rules', 'keywords', "TEXT NOT NULL DEFAULT '[]'");
  addCol('cases', 'studentSummary', "TEXT NOT NULL DEFAULT ''");
  addCol('cases', 'staffSummary', "TEXT NOT NULL DEFAULT ''");
  addCol('case_messages', 'idempotencyKey', 'TEXT');
  addCol('case_messages', 'actorUserId', 'TEXT');
  addCol('case_events', 'actorUserId', 'TEXT');
  addCol('case_events', 'actorRole', 'TEXT');
  addCol('case_events', 'details', 'TEXT');

  // Migrate any legacy non-numeric CC-XXXXXXXX case IDs to sequential CC-1001+ with alias lookup
  const legacyCases = db
    .prepare("SELECT id FROM cases WHERE id NOT GLOB 'CC-[0-9]*' ORDER BY createdAt ASC")
    .all() as Array<{ id: string }>;
  const existingCounter = db.prepare("SELECT value FROM counters WHERE name='case_id'").get() as { value: number } | undefined;
  let maxNum = existingCounter?.value ?? 1000;
  const numericRows = db.prepare("SELECT id FROM cases WHERE id GLOB 'CC-[0-9]*'").all() as Array<{ id: string }>;
  for (const r of numericRows) {
    const n = Number(r.id.slice(3));
    if (Number.isFinite(n) && n > maxNum) maxNum = n;
  }
  if (!existingCounter) {
    db.prepare("INSERT INTO counters(name,value) VALUES('case_id',?)").run(maxNum);
  }
  if (legacyCases.length > 0) {
    const migrateTx = db.transaction(() => {
      db.pragma('foreign_keys = OFF');
      for (const lc of legacyCases) {
        maxNum += 1;
        const newId = `CC-${maxNum}`;
        db.prepare('UPDATE cases SET id=? WHERE id=?').run(newId, lc.id);
        db.prepare('UPDATE case_messages SET caseId=? WHERE caseId=?').run(newId, lc.id);
        db.prepare('UPDATE case_events SET caseId=? WHERE caseId=?').run(newId, lc.id);
        db.prepare('INSERT OR IGNORE INTO case_aliases(oldId,caseId) VALUES(?,?)').run(lc.id, newId);
      }
      db.prepare("UPDATE counters SET value=? WHERE name='case_id'").run(maxNum);
      db.pragma('foreign_keys = ON');
    });
    migrateTx();
  }
}

initSchema();

export type Role = 'student' | 'staff' | 'admin';

export type Department = {
  id: string; name: string; description: string; categories: string[]; issueTypes: string[];
  email: string; phone: string; location: string; workingHours: string; requiredDocuments: string[]; nextSteps: string[];
  active: boolean;
};

export type UserRecord = {
  id: string; role: Role; name: string; email: string; passwordHash: string;
  studentId: string | null; departmentId: string | null; active: boolean; tokenVersion: number; createdAt: string;
};

export type SafeUser = Omit<UserRecord, 'passwordHash'>;

export type RoutingRule = {
  id: string; issueType: string; category: string; keywords: string[]; departmentId: string; active: boolean; updatedAt: string;
};

export const DEMO_PASSWORDS = {
  student: 'Student@123',
  staff: 'Staff@123',
  admin: 'Admin@123',
};

const seedDepartments: Omit<Department, 'active'>[] = [
  { id:'scholarships', name:'Scholarship Department', description:'Scholarship applications, eligibility checks, and disbursement questions.', categories:['Scholarship'], issueTypes:['Scholarship disbursement','Scholarship eligibility','Document verification'], email:'scholarships@northstar.edu', phone:'+1 (555) 014-2031', location:'Student Services, Building A · Room 214', workingHours:'Mon–Fri, 9:00 AM–4:30 PM', requiredDocuments:['Student ID','Scholarship application ID','Payment status screenshot'], nextSteps:['Check your application status in the student portal.','Bring your application ID and payment record when contacting the team.'] },
  { id:'student-section', name:'Student Section', description:'Enrollment status, student records, certificates, and document verification.', categories:['Student Administration','Scholarship'], issueTypes:['Enrollment verification','Income certificate verification','Student record update','General support inquiry'], email:'studentsection@northstar.edu', phone:'+1 (555) 014-2044', location:'Main Administration, Ground Floor · Counter 3', workingHours:'Mon–Fri, 9:30 AM–4:00 PM', requiredDocuments:['Student ID','Enrollment receipt','Relevant certificate'], nextSteps:['Confirm your current enrollment status.','Bring the original document and one copy for verification.'] },
  { id:'accounts', name:'Accounts Department', description:'Fee payments, refunds, receipts, and transaction mismatches.', categories:['Finance'], issueTypes:['Fee payment mismatch','Refund request','Payment receipt'], email:'accounts@northstar.edu', phone:'+1 (555) 014-2070', location:'Administration Block, Building C · Room 108', workingHours:'Mon–Fri, 10:00 AM–4:00 PM', requiredDocuments:['Student ID','Transaction reference','Bank or payment receipt'], nextSteps:['Keep the transaction reference handy.','Do not share full card or bank account numbers.'] },
  { id:'examinations', name:'Examination Department', description:'Examination forms, hall tickets, schedules, and result queries.', categories:['Examination'], issueTypes:['Hall ticket issue','Examination form','Result query'], email:'exams@northstar.edu', phone:'+1 (555) 014-2088', location:'Academic Services, Building B · Room 102', workingHours:'Mon–Fri, 9:00 AM–4:00 PM', requiredDocuments:['Student ID','Exam registration number','Relevant form or screenshot'], nextSteps:['Check that your exam registration is submitted.','Include the exam name and term in your request.'] },
  { id:'it-support', name:'IT Support', description:'Student portal access, account login, and campus technology problems.', categories:['Technical'], issueTypes:['Portal login issue','Website error','Account access'], email:'helpdesk@northstar.edu', phone:'+1 (555) 014-2099', location:'Library Annex · Technology Help Desk', workingHours:'Mon–Fri, 8:30 AM–5:00 PM', requiredDocuments:['Student ID','Error message or screenshot','Device and browser details'], nextSteps:['Try resetting your campus password once.','Never share your password or one-time codes.'] },
];

const defaultKeywords: Record<string, string[]> = {
  'Scholarship disbursement': ['scholarship', 'disbursement', 'award', 'credited', 'grant', 'bursary'],
  'Scholarship eligibility': ['eligibility', 'qualify', 'renewal', 'gpa'],
  'Document verification': ['scholarship document', 'award letter'],
  'Enrollment verification': ['enrollment', 'enrol', 'enroll', 'verification pending'],
  'Income certificate verification': ['income certificate', 'certificate verification'],
  'Student record update': ['student record', 'address update', 'name correction'],
  'General support inquiry': ['transport pass', 'campus office', 'general'],
  'Fee payment mismatch': ['fee', 'tuition', 'deducted', 'unpaid', 'payment mismatch'],
  'Refund request': ['refund', 'overpaid', 'charged twice'],
  'Payment receipt': ['receipt', 'transaction', 'invoice'],
  'Hall ticket issue': ['hall ticket', 'admit card'],
  'Examination form': ['exam form', 'examination form', 'test form'],
  'Result query': ['result', 'grade', 'marksheet', 'transcript'],
  'Portal login issue': ['login', 'log in', 'password', 'sign in'],
  'Website error': ['website error', 'portal error', '500', 'crash'],
  'Account access': ['account access', 'locked out', 'mfa'],
};

export const DEMO_USERS: Array<{ id: string; role: Role; name: string; email: string; password: string; studentId: string | null; departmentId: string | null }> = [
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

export function seedDatabase(options: { seedCases?: boolean } = {}) {
  const seedTime = new Date().toISOString();
  const insertDepartment = db.prepare(
    `INSERT OR IGNORE INTO departments (id,name,description,categories,issueTypes,email,phone,location,workingHours,requiredDocuments,nextSteps,active)
     VALUES (@id,@name,@description,@categories,@issueTypes,@email,@phone,@location,@workingHours,@requiredDocuments,@nextSteps,1)`
  );
  for (const d of seedDepartments) {
    insertDepartment.run({
      ...d,
      categories: JSON.stringify(d.categories),
      issueTypes: JSON.stringify(d.issueTypes),
      requiredDocuments: JSON.stringify(d.requiredDocuments),
      nextSteps: JSON.stringify(d.nextSteps),
    });
  }

  const seedRouting = db.prepare(
    `INSERT OR IGNORE INTO routing_rules (id,issueType,category,keywords,departmentId,active,updatedAt) VALUES (?,?,?,?,?,1,?)`
  );
  for (const d of seedDepartments) {
    for (const issueType of d.issueTypes) {
      const ruleId = `rule-${d.id}-${issueType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const kw = defaultKeywords[issueType] || [issueType.toLowerCase()];
      const ruleCategory = issueType === 'General support inquiry' ? 'General inquiry' : d.categories[0];
      seedRouting.run(ruleId, issueType, ruleCategory, JSON.stringify(kw), d.id, seedTime);
    }
  }

  const existingUsersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as any).c;
  if (existingUsersCount === 0) {
    const insertUser = db.prepare(
      `INSERT OR IGNORE INTO users (id,role,name,email,passwordHash,studentId,departmentId,active,tokenVersion,createdAt) VALUES (?,?,?,?,?,?,?,1,1,?)`
    );
    for (const u of DEMO_USERS) {
      insertUser.run(u.id, u.role, u.name, u.email.toLowerCase(), bcrypt.hashSync(u.password, 10), u.studentId, u.departmentId, seedTime);
    }
  }

  const shouldSeedCases = options.seedCases ?? true;
  if (shouldSeedCases) {
    const existingCases = (db.prepare('SELECT COUNT(*) as c FROM cases').get() as any).c;
    if (existingCases === 0) {
      const templates: Array<{
        dept: string; cat: string; issue: string; status: string; urgency: 'Low' | 'Medium' | 'High';
        studentId: string; desc: string; stuSum: string; stfSum: string;
      }> = [
        { dept:'scholarships', cat:'Scholarship', issue:'Scholarship disbursement', status:'New', urgency:'High', studentId:'STU-1001', desc:'My merit scholarship disbursement has not arrived and tuition is due Friday.', stuSum:'Your merit scholarship disbursement has not arrived before Friday’s tuition deadline.', stfSum:'Student reported delayed merit scholarship disbursement ahead of Friday tuition deadline.' },
        { dept:'scholarships', cat:'Scholarship', issue:'Scholarship eligibility', status:'In Progress', urgency:'Medium', studentId:'STU-1002', desc:'Could you confirm my GPA renewal eligibility for the spring grant?', stuSum:'Your request asks to confirm GPA renewal eligibility for the spring grant.', stfSum:'Student requested confirmation of GPA renewal eligibility for spring grant.' },
        { dept:'scholarships', cat:'Scholarship', issue:'Document verification', status:'Waiting for Student', urgency:'Medium', studentId:'STU-1003', desc:'I uploaded my scholarship award letter but it still shows pending review.', stuSum:'Your uploaded scholarship award letter is awaiting verification.', stfSum:'Student noted uploaded scholarship award letter still shows pending review.' },
        { dept:'scholarships', cat:'Scholarship', issue:'Scholarship disbursement', status:'Resolved', urgency:'Low', studentId:'STU-1001', desc:'When does the fall book stipend post to student accounts?', stuSum:'Your inquiry asks when the fall book stipend posts to student accounts.', stfSum:'Student inquired about fall book stipend posting timeline.' },
        { dept:'scholarships', cat:'Scholarship', issue:'Scholarship eligibility', status:'Closed', urgency:'Low', studentId:'STU-1002', desc:'Can part-time credits count toward the honors bursary?', stuSum:'Your inquiry asked whether part-time credits count toward the honors bursary.', stfSum:'Student inquired whether part-time credits count toward the honors bursary.' },

        { dept:'student-section', cat:'Student Administration', issue:'Enrollment verification', status:'New', urgency:'Medium', studentId:'STU-1001', desc:'My enrollment verification letter for housing is still pending.', stuSum:'Your enrollment verification letter for housing is still pending.', stfSum:'Student reported pending enrollment verification letter for housing.' },
        { dept:'student-section', cat:'Student Administration', issue:'Income certificate verification', status:'In Progress', urgency:'High', studentId:'STU-1002', desc:'I need my income certificate verified before the financial aid cutoff tomorrow.', stuSum:'Your income certificate needs verification before tomorrow’s financial aid cutoff.', stfSum:'Student requested urgent income certificate verification prior to tomorrow’s cutoff.' },
        { dept:'student-section', cat:'Student Administration', issue:'Student record update', status:'Waiting for Student', urgency:'Low', studentId:'STU-1003', desc:'Please update my mailing address on my student record.', stuSum:'Your request asks to update the mailing address on your student record.', stfSum:'Student requested a mailing address update on their student record.' },
        { dept:'student-section', cat:'Student Administration', issue:'General support inquiry', status:'Resolved', urgency:'Low', studentId:'STU-1001', desc:'Where do I pick up a replacement campus transport pass?', stuSum:'Your inquiry asked where to pick up a replacement campus transport pass.', stfSum:'Student inquired about pickup location for replacement campus transport pass.' },
        { dept:'student-section', cat:'Student Administration', issue:'Enrollment verification', status:'Closed', urgency:'Low', studentId:'STU-1003', desc:'Need a stamped enrollment certificate for internship onboarding.', stuSum:'Your request for a stamped enrollment certificate was completed.', stfSum:'Student requested a stamped enrollment certificate for internship onboarding.' },

        { dept:'accounts', cat:'Finance', issue:'Fee payment mismatch', status:'New', urgency:'High', studentId:'STU-1002', desc:'Tuition fee was deducted from my bank account but the portal shows unpaid.', stuSum:'Your tuition fee payment was deducted but still shows unpaid in the portal.', stfSum:'Student reported tuition fee deducted from bank while portal shows unpaid.' },
        { dept:'accounts', cat:'Finance', issue:'Refund request', status:'In Progress', urgency:'Medium', studentId:'STU-1003', desc:'I was charged twice for the lab fee and need a refund.', stuSum:'Your lab fee duplicate charge is under review for a refund.', stfSum:'Student requested a refund for a duplicate lab fee charge.' },
        { dept:'accounts', cat:'Finance', issue:'Payment receipt', status:'Waiting for Student', urgency:'Low', studentId:'STU-1001', desc:'Could you resend my official semester tuition payment receipt?', stuSum:'Your request for an official semester tuition payment receipt is awaiting details.', stfSum:'Student requested a copy of their official semester tuition payment receipt.' },
        { dept:'accounts', cat:'Finance', issue:'Fee payment mismatch', status:'Resolved', urgency:'Medium', studentId:'STU-1002', desc:'Hostel deposit payment reference is not reflecting on my ledger.', stuSum:'Your hostel deposit payment reference issue has been resolved.', stfSum:'Student reported hostel deposit payment reference missing from ledger.' },
        { dept:'accounts', cat:'Finance', issue:'Refund request', status:'Closed', urgency:'Low', studentId:'STU-1003', desc:'Requesting refund of library security deposit after graduation clearance.', stuSum:'Your library security deposit refund request was closed.', stfSum:'Student requested library security deposit refund following clearance.' },

        { dept:'examinations', cat:'Examination', issue:'Hall ticket issue', status:'New', urgency:'High', studentId:'STU-1003', desc:'My hall ticket is missing and the midterm exam is in 3 days.', stuSum:'Your hall ticket is missing with your midterm exam in 3 days.', stfSum:'Student reported missing hall ticket with midterm exam scheduled in 3 days.' },
        { dept:'examinations', cat:'Examination', issue:'Examination form', status:'In Progress', urgency:'Medium', studentId:'STU-1001', desc:'Unable to download my submitted semester examination form.', stuSum:'Your issue downloading the submitted semester examination form is in progress.', stfSum:'Student reported inability to download submitted semester examination form.' },
        { dept:'examinations', cat:'Examination', issue:'Result query', status:'Waiting for Student', urgency:'Medium', studentId:'STU-1002', desc:'My CS204 grade is showing incomplete after the makeup test.', stuSum:'Your CS204 grade query is waiting for additional details.', stfSum:'Student queried CS204 incomplete grade following makeup examination.' },
        { dept:'examinations', cat:'Examination', issue:'Hall ticket issue', status:'Resolved', urgency:'High', studentId:'STU-1001', desc:'Room number is blank on my printed hall ticket.', stuSum:'Your hall ticket room number issue has been resolved.', stfSum:'Student reported blank room number on printed hall ticket.' },
        { dept:'examinations', cat:'Examination', issue:'Result query', status:'Closed', urgency:'Low', studentId:'STU-1003', desc:'Requesting official transcript copy for transfer application.', stuSum:'Your official transcript request has been closed.', stfSum:'Student requested official transcript copy for transfer application.' },

        { dept:'it-support', cat:'Technical', issue:'Portal login issue', status:'New', urgency:'High', studentId:'STU-1001', desc:'I cannot log in to the student portal after resetting my password.', stuSum:'You are unable to log in to the student portal after a password reset.', stfSum:'Student reported inability to log in to student portal after password reset.' },
        { dept:'it-support', cat:'Technical', issue:'Website error', status:'In Progress', urgency:'Medium', studentId:'STU-1002', desc:'Course registration page throws a 500 website error on submit.', stuSum:'Your course registration page error is being investigated by IT Support.', stfSum:'Student reported 500 website error when submitting course registration.' },
        { dept:'it-support', cat:'Technical', issue:'Account access', status:'Waiting for Student', urgency:'Medium', studentId:'STU-1003', desc:'My campus MFA device changed and I am locked out of email.', stuSum:'Your campus MFA lockout request is waiting for your confirmation.', stfSum:'Student reported MFA device change causing campus email lockout.' },
        { dept:'it-support', cat:'Technical', issue:'Portal login issue', status:'Resolved', urgency:'Low', studentId:'STU-1002', desc:'Wi-Fi certificate expired on my laptop.', stuSum:'Your campus Wi-Fi certificate issue has been resolved.', stfSum:'Student reported expired campus Wi-Fi certificate on laptop.' },
      ];

      const insCase = db.prepare(
        `INSERT INTO cases(id,studentId,description,summary,studentSummary,staffSummary,category,issueType,urgency,missingInfo,departmentId,status,createdAt,updatedAt)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      );
      const insMsg = db.prepare(`INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)`);
      const insEvt = db.prepare(`INSERT INTO case_events(caseId,eventType,description,oldDepartmentId,newDepartmentId,actorRole,createdAt) VALUES(?,?,?,?,?,?,?)`);

      const baseMs = Date.now() - 24 * 3600 * 1000;
      templates.forEach((t, idx) => {
        const num = 1001 + idx;
        const id = `CC-${num}`;
        const ts = new Date(baseMs + idx * 1800 * 1000).toISOString();
        const ts2 = new Date(baseMs + idx * 1800 * 1000 + 300000).toISOString();
        insCase.run(id, t.studentId, t.desc, t.stuSum, t.stuSum, t.stfSum, t.cat, t.issue, t.urgency, '[]', t.dept, t.status, ts, ts2);
        insMsg.run(id, 'Student', t.desc, ts);
        insEvt.run(id, 'created', `Request created and routed to ${seedDepartments.find((d) => d.id === t.dept)?.name}.`, null, t.dept, 'student', ts);
        if (t.status !== 'New') {
          insEvt.run(id, 'status', `Status changed from New to ${t.status}.`, null, null, 'staff', ts2);
        }
      });
      db.prepare("INSERT OR REPLACE INTO counters(name,value) VALUES('case_id',1024)").run();
    }
  }
}

seedDatabase({ seedCases: process.env.NODE_ENV !== 'test' });

export function nextCaseId(): string {
  const row = db
    .prepare("UPDATE counters SET value = value + 1 WHERE name='case_id' RETURNING value")
    .get() as { value: number } | undefined;
  if (row) return `CC-${row.value}`;
  db.prepare("INSERT OR IGNORE INTO counters(name,value) VALUES('case_id',1001)").run();
  return 'CC-1001';
}

export function resolveCaseId(idOrAlias: string): string {
  const clean = idOrAlias.trim();
  const alias = db.prepare('SELECT caseId FROM case_aliases WHERE oldId=?').get(clean) as { caseId: string } | undefined;
  return alias ? alias.caseId : clean;
}

export function parseDepartment(row: any): Department | null {
  if (!row) return null;
  return {
    ...row,
    categories: JSON.parse(row.categories),
    issueTypes: JSON.parse(row.issueTypes),
    requiredDocuments: JSON.parse(row.requiredDocuments),
    nextSteps: JSON.parse(row.nextSteps),
    active: Boolean(row.active),
  };
}
export function getDepartments(includeInactive = false): Department[] {
  const sql = includeInactive ? 'SELECT * FROM departments ORDER BY name' : 'SELECT * FROM departments WHERE active=1 ORDER BY name';
  return db.prepare(sql).all().map((r: any) => parseDepartment(r)!);
}
export function getDepartment(id: string, includeInactive = false): Department | null {
  const sql = includeInactive ? 'SELECT * FROM departments WHERE id=?' : 'SELECT * FROM departments WHERE id=? AND active=1';
  return parseDepartment(db.prepare(sql).get(id));
}

export function parseUser(row: any): UserRecord | null {
  if (!row) return null;
  return { ...row, active: Boolean(row.active), tokenVersion: Number(row.tokenVersion ?? 1) };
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
  const sql = includeInactive
    ? 'SELECT * FROM routing_rules ORDER BY category, issueType'
    : 'SELECT * FROM routing_rules WHERE active=1 ORDER BY category, issueType';
  return (db.prepare(sql).all() as any[]).map((r) => ({
    ...r,
    keywords: JSON.parse(r.keywords || '[]'),
    active: Boolean(r.active),
  }));
}
export function writeAuditLog(entry: {
  userId?: string | null;
  role?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: any;
}) {
  db.prepare('INSERT INTO audit_log (userId, role, action, entity, entityId, details, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    entry.userId ?? null,
    entry.role ?? null,
    entry.action,
    entry.entity,
    entry.entityId ?? null,
    JSON.stringify(entry.details ?? {}),
    new Date().toISOString()
  );
}
