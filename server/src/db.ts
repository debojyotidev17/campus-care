import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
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
  workingHours TEXT NOT NULL, requiredDocuments TEXT NOT NULL, nextSteps TEXT NOT NULL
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
  description TEXT NOT NULL, oldDepartmentId TEXT, newDepartmentId TEXT, createdAt TEXT NOT NULL
);
`);

export type Department = {
  id: string; name: string; description: string; categories: string[]; issueTypes: string[];
  email: string; phone: string; location: string; workingHours: string; requiredDocuments: string[]; nextSteps: string[];
};
const departments: Department[] = [
  { id:'scholarships', name:'Scholarship Department', description:'Scholarship applications, eligibility checks, and disbursement questions.', categories:['Scholarship'], issueTypes:['Scholarship disbursement','Scholarship eligibility','Document verification'], email:'scholarships@northstar.edu', phone:'+1 (555) 014-2031', location:'Student Services, Building A · Room 214', workingHours:'Mon–Fri, 9:00 AM–4:30 PM', requiredDocuments:['Student ID','Scholarship application ID','Payment status screenshot'], nextSteps:['Check your application status in the student portal.','Bring your application ID and payment record when contacting the team.'] },
  { id:'student-section', name:'Student Section', description:'Enrollment status, student records, certificates, and document verification.', categories:['Student Administration','Scholarship'], issueTypes:['Enrollment verification','Income certificate verification','Student record update'], email:'studentsection@northstar.edu', phone:'+1 (555) 014-2044', location:'Main Administration, Ground Floor · Counter 3', workingHours:'Mon–Fri, 9:30 AM–4:00 PM', requiredDocuments:['Student ID','Enrollment receipt','Relevant certificate'], nextSteps:['Confirm your current enrollment status.','Bring the original document and one copy for verification.'] },
  { id:'accounts', name:'Accounts Department', description:'Fee payments, refunds, receipts, and transaction mismatches.', categories:['Finance'], issueTypes:['Fee payment mismatch','Refund request','Payment receipt'], email:'accounts@northstar.edu', phone:'+1 (555) 014-2070', location:'Administration Block, Building C · Room 108', workingHours:'Mon–Fri, 10:00 AM–4:00 PM', requiredDocuments:['Student ID','Transaction reference','Bank or payment receipt'], nextSteps:['Keep the transaction reference handy.','Do not share full card or bank account numbers.'] },
  { id:'examinations', name:'Examination Department', description:'Examination forms, hall tickets, schedules, and result queries.', categories:['Examination'], issueTypes:['Hall ticket issue','Examination form','Result query'], email:'exams@northstar.edu', phone:'+1 (555) 014-2088', location:'Academic Services, Building B · Room 102', workingHours:'Mon–Fri, 9:00 AM–4:00 PM', requiredDocuments:['Student ID','Exam registration number','Relevant form or screenshot'], nextSteps:['Check that your exam registration is submitted.','Include the exam name and term in your request.'] },
  { id:'it-support', name:'IT Support', description:'Student portal access, account login, and campus technology problems.', categories:['Technical'], issueTypes:['Portal login issue','Website error','Account access'], email:'helpdesk@northstar.edu', phone:'+1 (555) 014-2099', location:'Library Annex · Technology Help Desk', workingHours:'Mon–Fri, 8:30 AM–5:00 PM', requiredDocuments:['Student ID','Error message or screenshot','Device and browser details'], nextSteps:['Try resetting your campus password once.','Never share your password or one-time codes.'] },
];
const insertDepartment = db.prepare(`INSERT OR IGNORE INTO departments VALUES (@id,@name,@description,@categories,@issueTypes,@email,@phone,@location,@workingHours,@requiredDocuments,@nextSteps)`);
for (const d of departments) insertDepartment.run({ ...d, categories:JSON.stringify(d.categories), issueTypes:JSON.stringify(d.issueTypes), requiredDocuments:JSON.stringify(d.requiredDocuments), nextSteps:JSON.stringify(d.nextSteps) });

export function parseDepartment(row: any): Department | null {
  if (!row) return null;
  return { ...row, categories:JSON.parse(row.categories), issueTypes:JSON.parse(row.issueTypes), requiredDocuments:JSON.parse(row.requiredDocuments), nextSteps:JSON.parse(row.nextSteps) };
}
export function getDepartments(): Department[] { return db.prepare('SELECT * FROM departments ORDER BY name').all().map((r:any)=>parseDepartment(r)!); }
export function getDepartment(id: string): Department | null { return parseDepartment(db.prepare('SELECT * FROM departments WHERE id=?').get(id)); }
