import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import {
  db,
  getDepartments,
  getDepartment,
  getUserByEmail,
  getUserById,
  sanitizeUser,
  getRoutingRules,
  writeAuditLog,
} from './db.js';
import { analyze, evaluateTriage, routeFor } from './triage.js';
import {
  attachSession,
  clearLoginFailures,
  clearSessionCookie,
  isLoginRateLimited,
  recordLoginFailure,
  requireAuth,
  requireRole,
  setSessionCookie,
} from './auth.js';

dotenv.config();

export const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '32kb' }));
app.use(attachSession);

const now = () => new Date().toISOString();
const getCase = (id: string) => db.prepare('SELECT * FROM cases WHERE id=?').get(id) as any;
const getEvents = (id: string) => db.prepare('SELECT * FROM case_events WHERE caseId=? ORDER BY createdAt ASC,id ASC').all(id);
const getMessages = (id: string) => db.prepare('SELECT * FROM case_messages WHERE caseId=? ORDER BY createdAt ASC,id ASC').all(id);

function caseDetails(id: string) {
  const c = getCase(id);
  if (!c) return null;
  return {
    ...c,
    missingInfo: JSON.parse(c.missingInfo),
    department: getDepartment(c.departmentId, true),
    events: getEvents(id),
    messages: getMessages(id),
  };
}

function event(
  caseId: string,
  eventType: string,
  description: string,
  oldDepartmentId: string | null = null,
  newDepartmentId: string | null = null,
  actorUserId: string | null = null,
  actorRole: string | null = null
) {
  db.prepare(
    'INSERT INTO case_events(caseId,eventType,description,oldDepartmentId,newDepartmentId,actorUserId,actorRole,createdAt) VALUES(?,?,?,?,?,?,?,?)'
  ).run(caseId, eventType, description, oldDepartmentId, newDepartmentId, actorUserId, actorRole, now());
}

const validStatuses = ['New', 'In Progress', 'Waiting for Student', 'Resolved', 'Closed'];
const validTransitions: Record<string, string[]> = {
  'New': ['In Progress', 'Waiting for Student', 'Resolved', 'Closed'],
  'In Progress': ['Waiting for Student', 'Resolved', 'Closed'],
  'Waiting for Student': ['In Progress', 'Resolved', 'Closed'],
  'Resolved': ['Closed', 'In Progress'],
  'Closed': [],
};

// Health & Auth
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'CampusCare API' }));

app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  if (isLoginRateLimited(req, email)) {
    return res.status(429).json({ error: 'Too many failed login attempts. Please wait 15 minutes and try again.' });
  }
  const user = getUserByEmail(email);
  if (!user || !user.active || !bcrypt.compareSync(password, user.passwordHash)) {
    recordLoginFailure(req, email);
    writeAuditLog({ userId: user?.id ?? null, role: user?.role ?? null, action: 'login_failed', entity: 'auth', entityId: email, details: { email } });
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  clearLoginFailures(req, email);
  setSessionCookie(res, user.id);
  writeAuditLog({ userId: user.id, role: user.role, action: 'login', entity: 'auth', entityId: user.id, details: { email: user.email } });
  const safe = sanitizeUser(user)!;
  return res.json({ user: safe, department: safe.departmentId ? getDepartment(safe.departmentId, true) : null });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.user) {
    writeAuditLog({ userId: req.user.id, role: req.user.role, action: 'logout', entity: 'auth', entityId: req.user.id, details: {} });
  }
  clearSessionCookie(res);
  return res.json({ status: 'ok' });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const u = req.user!;
  return res.json({ user: u, department: u.departmentId ? getDepartment(u.departmentId, true) : null });
});

// Public directory & AI triage
app.get('/api/departments', (_req, res) => res.json(getDepartments(false)));
app.get('/api/departments/:id', (req, res) => {
  const d = getDepartment(req.params.id, false);
  return d ? res.json(d) : res.status(404).json({ error: 'Department not found' });
});

app.post('/api/ai/analyze', async (req, res) => {
  const text = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (text.length < 8) return res.status(400).json({ error: 'Describe your concern in at least 8 characters.' });
  if (text.length > 2000) return res.status(400).json({ error: 'Please keep your description under 2,000 characters.' });
  const result = await analyze(text);
  return res.json({ triage: result, aiMode: process.env.GEMINI_API_KEY ? 'gemini-with-fallback' : 'guided-demo' });
});

app.post('/api/ai/question', (req, res) => {
  const { description, answers = [] } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 8) return res.status(400).json({ error: 'A problem description is required.' });
  const triage = evaluateTriage([description, ...answers].join(' '));
  return res.json({ questions: triage.missingInfo.slice(0, 3).map((item: string) => `Could you share your ${item.toLowerCase()}?`), missingInfo: triage.missingInfo });
});

app.post('/api/triage/evaluate', (req, res) => {
  const { description, answers = [], triage } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 8) return res.status(400).json({ error: 'A problem description is required.' });
  return res.json(evaluateTriage([description, ...answers].join(' '), triage));
});

// Cases (role-scoped)
app.post('/api/cases', requireRole('student'), (req, res) => {
  const { description, summary, category, issueType, urgency, missingInfo = [], departmentId, answers = [] } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 8) return res.status(400).json({ error: 'A problem description is required.' });
  if (!Array.isArray(missingInfo) || !Array.isArray(answers)) return res.status(400).json({ error: 'Invalid case details.' });
  const evaluated = evaluateTriage([description, ...answers].join(' '), { category, issueType, summary, urgency, missingInfo });
  const department = departmentId ? getDepartment(departmentId, false) : evaluated.department;
  if (!department) return res.status(400).json({ error: 'Choose an active department.' });

  const sessionStudentId = req.user!.studentId;
  if (!sessionStudentId) return res.status(403).json({ error: 'Student profile is missing a student ID.' });

  const id = `CC-${randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = now();
  db.prepare(
    'INSERT INTO cases(id,studentId,description,summary,category,issueType,urgency,missingInfo,departmentId,status,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(
    id,
    sessionStudentId,
    description.trim(),
    String(summary || evaluated.summary),
    String(category || evaluated.category),
    String(issueType || evaluated.issueType),
    ['Low', 'Medium', 'High'].includes(urgency) ? urgency : evaluated.urgency,
    JSON.stringify(missingInfo),
    department.id,
    'New',
    createdAt,
    createdAt
  );
  db.prepare('INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)').run(id, 'Student', description.trim(), createdAt);
  for (const answer of answers) {
    if (typeof answer === 'string' && answer.trim()) {
      db.prepare('INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)').run(id, 'Student', answer.trim(), createdAt);
    }
  }
  event(id, 'created', `Request created and routed to ${department.name}.`, null, department.id, req.user!.id, req.user!.role);
  return res.status(201).json(caseDetails(id));
});

app.get('/api/cases', requireRole('student'), (req, res) => {
  const { status, urgency } = req.query;
  const where: string[] = ['studentId=?'];
  const params: any[] = [req.user!.studentId];
  if (status) { where.push('status=?'); params.push(status); }
  if (urgency) { where.push('urgency=?'); params.push(urgency); }
  const rows = db.prepare(`SELECT * FROM cases WHERE ${where.join(' AND ')} ORDER BY updatedAt DESC`).all(...params) as any[];
  return res.json(rows.map((r) => caseDetails(r.id)));
});

function canViewCase(user: Express.Request['user'], c: any): boolean {
  if (!user || !c) return false;
  if (user.role === 'student') return c.studentId === user.studentId;
  if (user.role === 'staff') return c.departmentId === user.departmentId;
  if (user.role === 'admin') return true;
  return false;
}

app.get('/api/cases/:id', requireAuth, (req, res) => {
  const c = caseDetails(req.params.id);
  if (!c || !canViewCase(req.user, c)) {
    return res.status(404).json({ error: 'We could not find that case. Check the ID and try again.' });
  }
  return res.json(c);
});

app.get('/api/cases/:id/events', requireAuth, (req, res) => {
  const c = getCase(req.params.id);
  if (!c || !canViewCase(req.user, c)) return res.status(404).json({ error: 'Case not found' });
  return res.json(getEvents(req.params.id));
});

app.patch('/api/cases/:id', requireRole('staff'), (req, res) => {
  const c = getCase(req.params.id);
  if (!c || c.departmentId !== req.user!.departmentId) return res.status(404).json({ error: 'Case not found' });
  const { status, summary, urgency } = req.body ?? {};
  if (status) {
    if (!validStatuses.includes(status)) return res.status(400).json({ error: 'Choose a valid case status.' });
    if (status !== c.status && !validTransitions[c.status]?.includes(status)) {
      return res.status(400).json({ error: `Cannot change status from ${c.status} to ${status}.` });
    }
  }
  if (urgency && !['Low', 'Medium', 'High'].includes(urgency)) return res.status(400).json({ error: 'Choose a valid urgency.' });
  const updated = now();
  db.prepare('UPDATE cases SET status=COALESCE(?,status),summary=COALESCE(?,summary),urgency=COALESCE(?,urgency),updatedAt=? WHERE id=?').run(
    status ?? null,
    summary ?? null,
    urgency ?? null,
    updated,
    req.params.id
  );
  if (status && status !== c.status) {
    event(c.id, 'status', `Status changed from ${c.status} to ${status}.`, null, null, req.user!.id, req.user!.role);
  }
  return res.json(caseDetails(c.id));
});

app.post('/api/cases/:id/messages', requireRole('student', 'staff'), (req, res) => {
  const c = getCase(req.params.id);
  if (!c || !canViewCase(req.user, c)) return res.status(404).json({ error: 'Case not found' });
  const { message } = req.body ?? {};
  if (typeof message !== 'string' || message.trim().length < 2 || message.length > 2000) {
    return res.status(400).json({ error: 'Add a message between 2 and 2,000 characters.' });
  }
  const sender = req.user!.role === 'staff' ? 'Staff' : 'Student';
  const ts = now();
  db.prepare('INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)').run(c.id, sender, message.trim(), ts);
  db.prepare('UPDATE cases SET updatedAt=? WHERE id=?').run(ts, c.id);
  event(c.id, sender === 'Student' ? 'student_update' : 'comment', `${sender} added an update.`, null, null, req.user!.id, req.user!.role);

  if (sender === 'Student' && !['Resolved', 'Closed'].includes(c.status)) {
    if (c.status === 'Waiting for Student') {
      db.prepare('UPDATE cases SET status=?,updatedAt=? WHERE id=?').run('New', now(), c.id);
      event(c.id, 'status', 'Status changed from Waiting for Student to New after the student added information.', null, null, req.user!.id, req.user!.role);
    }
    const combined = [c.description, ...getMessages(c.id).map((m: any) => m.message)].join(' ');
    const rec = routeFor(combined);
    if (rec.department && rec.department.id !== c.departmentId) {
      db.prepare('UPDATE cases SET departmentId=?,category=?,issueType=?,status=?,updatedAt=? WHERE id=?').run(
        rec.department.id,
        rec.department.categories[0],
        rec.issueType,
        'New',
        now(),
        c.id
      );
      event(c.id, 'reassigned', `Reassigned to ${rec.department.name}: ${rec.reason}`, c.departmentId, rec.department.id, req.user!.id, req.user!.role);
    }
  }
  return res.status(201).json(caseDetails(c.id));
});

app.patch('/api/cases/:id/reassign', requireRole('staff'), (req, res) => {
  const c = getCase(req.params.id);
  if (!c || c.departmentId !== req.user!.departmentId) return res.status(404).json({ error: 'Case not found' });
  const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3) return res.status(400).json({ error: 'A reassignment reason of at least 3 characters is required.' });
  const next = getDepartment(departmentId, false);
  if (!next) return res.status(400).json({ error: 'Choose an active department from the verified directory.' });
  if (next.id !== c.departmentId) {
    db.prepare('UPDATE cases SET departmentId=?,status=?,updatedAt=? WHERE id=?').run(next.id, 'New', now(), c.id);
    event(c.id, 'reassigned', `${reason} Assigned to ${next.name}.`, c.departmentId, next.id, req.user!.id, req.user!.role);
  }
  return res.json(caseDetails(c.id));
});

// Staff workspace (strictly scoped to session departmentId)
app.get('/api/staff/dashboard', requireRole('staff'), (req, res) => {
  const departmentId = req.user!.departmentId;
  if (!departmentId) return res.status(403).json({ error: 'Staff account is not assigned to a department.' });
  const count = (status?: string) => {
    const row = status
      ? (db.prepare('SELECT COUNT(*) n FROM cases WHERE status=? AND departmentId=?').get(status, departmentId) as any)
      : (db.prepare('SELECT COUNT(*) n FROM cases WHERE departmentId=?').get(departmentId) as any);
    return row.n;
  };
  return res.json({
    total: count(),
    new: count('New'),
    inProgress: count('In Progress'),
    resolved: count('Resolved'),
    waiting: count('Waiting for Student'),
    department: getDepartment(departmentId, true),
    departments: getDepartments(false),
  });
});

app.get('/api/staff/cases', requireRole('staff'), (req, res) => {
  const departmentId = req.user!.departmentId;
  if (!departmentId) return res.status(403).json({ error: 'Staff account is not assigned to a department.' });
  const { status, urgency } = req.query;
  const where: string[] = ['departmentId=?'];
  const params: any[] = [departmentId];
  if (status) { where.push('status=?'); params.push(status); }
  if (urgency) { where.push('urgency=?'); params.push(urgency); }
  const rows = db.prepare(`SELECT * FROM cases WHERE ${where.join(' AND ')} ORDER BY updatedAt DESC`).all(...params) as any[];
  return res.json(rows.map((r) => caseDetails(r.id)));
});

// Admin endpoints
app.get('/api/admin/departments', requireRole('admin'), (_req, res) => {
  return res.json(getDepartments(true));
});

app.post('/api/admin/departments', requireRole('admin'), (req, res) => {
  const b = req.body ?? {};
  const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') : '';
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const description = typeof b.description === 'string' ? b.description.trim() : '';
  if (!id || !name || !description) return res.status(400).json({ error: 'Department id, name, and description are required.' });
  if (getDepartment(id, true)) return res.status(400).json({ error: 'A department with this ID already exists.' });
  const categories = Array.isArray(b.categories) ? b.categories : ['General inquiry'];
  const issueTypes = Array.isArray(b.issueTypes) ? b.issueTypes : ['General support inquiry'];
  const requiredDocuments = Array.isArray(b.requiredDocuments) ? b.requiredDocuments : [];
  const nextSteps = Array.isArray(b.nextSteps) ? b.nextSteps : [];
  const active = b.active === undefined ? 1 : b.active ? 1 : 0;
  db.prepare(
    'INSERT INTO departments(id,name,description,categories,issueTypes,email,phone,location,workingHours,requiredDocuments,nextSteps,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(
    id,
    name,
    description,
    JSON.stringify(categories),
    JSON.stringify(issueTypes),
    String(b.email || 'support@northstar.edu'),
    String(b.phone || '+1 (555) 014-2000'),
    String(b.location || 'Main Campus'),
    String(b.workingHours || 'Mon–Fri, 9:00 AM–5:00 PM'),
    JSON.stringify(requiredDocuments),
    JSON.stringify(nextSteps),
    active
  );
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'department_created', entity: 'department', entityId: id, details: { name, active: Boolean(active) } });
  return res.status(201).json(getDepartment(id, true));
});

app.patch('/api/admin/departments/:id', requireRole('admin'), (req, res) => {
  const existing = getDepartment(req.params.id, true);
  if (!existing) return res.status(404).json({ error: 'Department not found.' });
  const b = req.body ?? {};
  const next = {
    name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : existing.name,
    description: typeof b.description === 'string' && b.description.trim() ? b.description.trim() : existing.description,
    categories: Array.isArray(b.categories) ? b.categories : existing.categories,
    issueTypes: Array.isArray(b.issueTypes) ? b.issueTypes : existing.issueTypes,
    email: typeof b.email === 'string' ? b.email.trim() : existing.email,
    phone: typeof b.phone === 'string' ? b.phone.trim() : existing.phone,
    location: typeof b.location === 'string' ? b.location.trim() : existing.location,
    workingHours: typeof b.workingHours === 'string' ? b.workingHours.trim() : existing.workingHours,
    requiredDocuments: Array.isArray(b.requiredDocuments) ? b.requiredDocuments : existing.requiredDocuments,
    nextSteps: Array.isArray(b.nextSteps) ? b.nextSteps : existing.nextSteps,
    active: typeof b.active === 'boolean' ? (b.active ? 1 : 0) : existing.active ? 1 : 0,
  };
  db.prepare(
    'UPDATE departments SET name=?,description=?,categories=?,issueTypes=?,email=?,phone=?,location=?,workingHours=?,requiredDocuments=?,nextSteps=?,active=? WHERE id=?'
  ).run(
    next.name,
    next.description,
    JSON.stringify(next.categories),
    JSON.stringify(next.issueTypes),
    next.email,
    next.phone,
    next.location,
    next.workingHours,
    JSON.stringify(next.requiredDocuments),
    JSON.stringify(next.nextSteps),
    next.active,
    existing.id
  );
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'department_updated', entity: 'department', entityId: existing.id, details: b });
  return res.json(getDepartment(existing.id, true));
});

app.delete('/api/admin/departments/:id', requireRole('admin'), (req, res) => {
  const existing = getDepartment(req.params.id, true);
  if (!existing) return res.status(404).json({ error: 'Department not found.' });
  db.prepare('UPDATE departments SET active=0 WHERE id=?').run(existing.id);
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'department_deactivated', entity: 'department', entityId: existing.id, details: { name: existing.name } });
  return res.json(getDepartment(existing.id, true));
});

app.get('/api/admin/routing', requireRole('admin'), (_req, res) => {
  return res.json(getRoutingRules(true));
});

app.post('/api/admin/routing', requireRole('admin'), (req, res) => {
  const issueType = typeof req.body?.issueType === 'string' ? req.body.issueType.trim() : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : 'General inquiry';
  const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId.trim() : '';
  if (!issueType || !departmentId) return res.status(400).json({ error: 'Issue type and department are required.' });
  const dept = getDepartment(departmentId, false);
  if (!dept) return res.status(400).json({ error: 'Routing rules can only target active verified departments.' });
  const id = `rule-${randomUUID().slice(0, 8)}`;
  const ts = now();
  try {
    db.prepare('INSERT INTO routing_rules(id,issueType,category,departmentId,active,updatedAt) VALUES(?,?,?,?,1,?)').run(id, issueType, category, dept.id, ts);
  } catch {
    return res.status(400).json({ error: 'A routing rule for this issue type already exists.' });
  }
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'routing_created', entity: 'routing_rule', entityId: id, details: { issueType, category, departmentId: dept.id } });
  return res.status(201).json(db.prepare('SELECT * FROM routing_rules WHERE id=?').get(id));
});

app.patch('/api/admin/routing/:id', requireRole('admin'), (req, res) => {
  const existing = db.prepare('SELECT * FROM routing_rules WHERE id=?').get(req.params.id) as any;
  if (!existing) return res.status(404).json({ error: 'Routing rule not found.' });
  const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId.trim() : existing.departmentId;
  const dept = getDepartment(departmentId, false);
  if (!dept) return res.status(400).json({ error: 'Routing rules can only target active verified departments.' });
  const category = typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : existing.category;
  const active = typeof req.body?.active === 'boolean' ? (req.body.active ? 1 : 0) : existing.active;
  const ts = now();
  db.prepare('UPDATE routing_rules SET category=?,departmentId=?,active=?,updatedAt=? WHERE id=?').run(category, dept.id, active, ts, existing.id);
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'routing_updated', entity: 'routing_rule', entityId: existing.id, details: { issueType: existing.issueType, departmentId: dept.id, active: Boolean(active) } });
  const updated = db.prepare('SELECT * FROM routing_rules WHERE id=?').get(existing.id) as any;
  return res.json({ ...updated, active: Boolean(updated.active) });
});

app.get('/api/admin/users', requireRole('admin'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY role, name').all() as any[];
  return res.json(rows.map(r => sanitizeUser({ ...r, active: Boolean(r.active) })));
});

app.post('/api/admin/users', requireRole('admin'), (req, res) => {
  const b = req.body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  const role = b.role === 'admin' || b.role === 'student' || b.role === 'staff' ? b.role : 'staff';
  const departmentId = role === 'staff' ? (typeof b.departmentId === 'string' ? b.departmentId.trim() : '') : null;
  const studentId = role === 'student' ? (typeof b.studentId === 'string' ? b.studentId.trim() : null) : null;
  if (!name || !email || password.length < 6) return res.status(400).json({ error: 'Name, email, and a password of at least 6 characters are required.' });
  if (role === 'staff' && (!departmentId || !getDepartment(departmentId, true))) {
    return res.status(400).json({ error: 'Staff accounts require a valid department.' });
  }
  if (getUserByEmail(email)) return res.status(400).json({ error: 'An account with this email already exists.' });
  const id = `usr-${randomUUID().slice(0, 8)}`;
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users(id,role,name,email,passwordHash,studentId,departmentId,active,createdAt) VALUES(?,?,?,?,?,?,?,1,?)').run(
    id,
    role,
    name,
    email,
    hash,
    studentId,
    departmentId,
    now()
  );
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'user_created', entity: 'user', entityId: id, details: { email, role, departmentId } });
  return res.status(201).json(sanitizeUser(getUserById(id)));
});

app.patch('/api/admin/users/:id', requireRole('admin'), (req, res) => {
  const existing = getUserById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'User not found.' });
  const b = req.body ?? {};
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : existing.name;
  const active = typeof b.active === 'boolean' ? (b.active ? 1 : 0) : existing.active ? 1 : 0;
  let departmentId = existing.departmentId;
  if (existing.role === 'staff' && typeof b.departmentId === 'string' && b.departmentId.trim()) {
    if (!getDepartment(b.departmentId.trim(), true)) return res.status(400).json({ error: 'Invalid department.' });
    departmentId = b.departmentId.trim();
  }
  const passwordHash = typeof b.password === 'string' && b.password.length >= 6 ? bcrypt.hashSync(b.password, 10) : existing.passwordHash;
  db.prepare('UPDATE users SET name=?,departmentId=?,active=?,passwordHash=? WHERE id=?').run(name, departmentId, active, passwordHash, existing.id);
  writeAuditLog({ userId: req.user!.id, role: req.user!.role, action: 'user_updated', entity: 'user', entityId: existing.id, details: { name, departmentId, active: Boolean(active) } });
  return res.json(sanitizeUser(getUserById(existing.id)));
});

app.get('/api/admin/audit', requireRole('admin'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all() as any[];
  return res.json(rows.map(r => ({ ...r, details: JSON.parse(r.details || '{}') })));
});

app.get('/api/admin/status', requireRole('admin'), (_req, res) => {
  const activeDepartments = (db.prepare('SELECT COUNT(*) n FROM departments WHERE active=1').get() as any).n;
  const totalDepartments = (db.prepare('SELECT COUNT(*) n FROM departments').get() as any).n;
  const totalUsers = (db.prepare('SELECT COUNT(*) n FROM users').get() as any).n;
  const totalCases = (db.prepare('SELECT COUNT(*) n FROM cases').get() as any).n;
  return res.json({
    aiMode: process.env.GEMINI_API_KEY ? 'gemini-with-fallback' : 'guided-demo',
    aiModel: process.env.GEMINI_API_KEY ? (process.env.GEMINI_MODEL || 'gemini-2.5-flash') : 'deterministic-fallback',
    activeDepartments,
    totalDepartments,
    totalUsers,
    totalCases,
  });
});

app.get('/api/admin/cases', requireRole('admin'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM cases ORDER BY updatedAt DESC').all() as any[];
  return res.json(rows.map((r) => caseDetails(r.id)));
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

if (process.env.NODE_ENV !== 'test') {
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => console.log(`CampusCare API listening on http://localhost:${port}`));
}
