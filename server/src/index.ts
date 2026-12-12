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
  nextCaseId,
  resolveCaseId,
  Role,
} from './db.js';
import {
  analyze,
  evaluateTriage,
  getAiStatus,
  probeAiStatus,
  regenerateSummariesForIssue,
  routeFor,
} from './triage.js';
import {
  attachSession,
  clearLoginFailures,
  clearSessionCookie,
  isDemoMode,
  isLoginRateLimited,
  recordLoginFailure,
  requireAuth,
  requireRole,
  requireSameOrigin,
  setSessionCookie,
} from './auth.js';

dotenv.config();

export const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '32kb' }));
app.use(requireSameOrigin);
app.use(attachSession);

const now = () => new Date().toISOString();
const getCase = (idOrAlias: string) => db.prepare('SELECT * FROM cases WHERE id=?').get(resolveCaseId(idOrAlias)) as any;
const getEvents = (id: string) =>
  (db.prepare('SELECT * FROM case_events WHERE caseId=? ORDER BY createdAt ASC,id ASC').all(id) as any[]).map((e) => ({
    ...e,
    details: e.details ? JSON.parse(e.details) : null,
  }));
const getMessages = (id: string) => db.prepare('SELECT * FROM case_messages WHERE caseId=? ORDER BY createdAt ASC,id ASC').all(id) as any[];

function extractQaPairs(messages: any[]): Array<{ question: string; answer: string }> {
  const qa: Array<{ question: string; answer: string }> = [];
  for (const m of messages) {
    if (m.sender === 'Student' && typeof m.message === 'string') {
      const qIdx = m.message.indexOf('?: ');
      if (qIdx !== -1) {
        qa.push({ question: m.message.slice(0, qIdx + 1), answer: m.message.slice(qIdx + 3) });
      } else {
        const spIdx = m.message.indexOf('? ');
        if (spIdx !== -1) qa.push({ question: m.message.slice(0, spIdx + 1), answer: m.message.slice(spIdx + 2) });
      }
    }
  }
  return qa;
}

function caseDetails(idOrAlias: string, viewerRole?: Role) {
  const resolvedId = resolveCaseId(idOrAlias);
  const c = db.prepare('SELECT * FROM cases WHERE id=?').get(resolvedId) as any;
  if (!c) return null;
  const messages = getMessages(resolvedId);
  const studentSummary = c.studentSummary || c.summary;
  const staffSummary = c.staffSummary || c.summary;
  const summary = viewerRole === 'student' ? studentSummary : staffSummary;
  return {
    ...c,
    summary,
    studentSummary,
    staffSummary,
    missingInfo: JSON.parse(c.missingInfo),
    department: getDepartment(c.departmentId, true),
    events: getEvents(resolvedId),
    messages,
    qa: extractQaPairs(messages),
  };
}

function event(
  caseId: string,
  eventType: string,
  description: string,
  oldDepartmentId: string | null = null,
  newDepartmentId: string | null = null,
  actorUserId: string | null = null,
  actorRole: string | null = null,
  details: any = null
) {
  db.prepare(
    'INSERT INTO case_events(caseId,eventType,description,oldDepartmentId,newDepartmentId,actorUserId,actorRole,details,createdAt) VALUES(?,?,?,?,?,?,?,?,?)'
  ).run(
    caseId,
    eventType,
    description,
    oldDepartmentId,
    newDepartmentId,
    actorUserId,
    actorRole,
    details ? JSON.stringify(details) : null,
    now()
  );
}

const validStatuses = ['New', 'In Progress', 'Waiting for Student', 'Resolved', 'Closed'];
const validTransitions: Record<string, string[]> = {
  New: ['In Progress', 'Waiting for Student', 'Resolved'],
  'In Progress': ['Waiting for Student', 'Resolved'],
  'Waiting for Student': ['In Progress'],
  Resolved: ['Closed', 'In Progress'],
  Closed: [],
};

// Health & Auth
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'CampusCare API' }));
app.get('/api/auth/config', (_req, res) => res.json({ demoMode: isDemoMode() }));

app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const portal = typeof req.body?.portal === 'string' ? req.body.portal : undefined;

  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  if (isLoginRateLimited(req, email)) {
    return res.status(429).json({ error: 'Too many failed login attempts. Please try again later.' });
  }

  const user = getUserByEmail(email);
  const roleMatches = !portal || (user && user.role === portal);
  if (!user || !user.active || !roleMatches || !bcrypt.compareSync(password, user.passwordHash)) {
    recordLoginFailure(req, email);
    writeAuditLog({
      userId: user?.id ?? null,
      role: user?.role ?? null,
      action: 'login_failed',
      entity: 'auth',
      entityId: email,
      details: { email, portal: portal || 'any', reason: !user ? 'unknown_email' : !roleMatches ? 'wrong_portal' : 'invalid_password' },
    });
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  clearLoginFailures(req, email);
  setSessionCookie(res, user.id, user.tokenVersion);
  writeAuditLog({
    userId: user.id,
    role: user.role,
    action: 'login',
    entity: 'auth',
    entityId: user.id,
    details: { email: user.email, portal: portal || user.role },
  });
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
  return res.json({ triage: result, aiMode: getAiStatus().online ? 'gemini-online' : 'offline-fallback' });
});

app.post('/api/ai/question', (req, res) => {
  const { description, answers = [] } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 8) return res.status(400).json({ error: 'A problem description is required.' });
  const triage = evaluateTriage([description, ...answers].join(' '));
  return res.json({
    questions: triage.questions,
    missingInfo: triage.missingInfo,
  });
});

app.post('/api/triage/evaluate', (req, res) => {
  const { description, answers = [], triage } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 8) return res.status(400).json({ error: 'A problem description is required.' });
  return res.json(evaluateTriage([description, ...answers].join(' '), triage));
});

// Cases (role-scoped, sequential transactional IDs)
app.post('/api/cases', requireRole('student'), (req, res) => {
  const { description, summary, category, issueType, urgency, missingInfo = [], answers = [], questions = [], note } = req.body ?? {};
  if (typeof description !== 'string' || description.trim().length < 8) return res.status(400).json({ error: 'A problem description is required.' });
  if (!Array.isArray(missingInfo) || !Array.isArray(answers)) return res.status(400).json({ error: 'Invalid case details.' });

  const flatAnswers = answers.map((a: any) => (typeof a === 'string' ? a : typeof a?.answer === 'string' ? a.answer : '')).filter(Boolean);
  const evaluated = evaluateTriage([description, ...flatAnswers].join(' '), { category, issueType, summary, urgency, missingInfo });
  const department = evaluated.department;
  if (!department || !department.active) return res.status(400).json({ error: 'No active department available for routing.' });

  const sessionStudentId = req.user!.studentId;
  if (!sessionStudentId) return res.status(403).json({ error: 'Student profile is missing a student ID.' });

  const studentSummary = typeof summary === 'string' && summary.trim().length >= 4 ? summary.trim() : evaluated.studentSummary;
  const staffSummary = evaluated.staffSummary;

  const createdId = db.transaction(() => {
    const id = nextCaseId();
    const createdAt = now();
    db.prepare(
      'INSERT INTO cases(id,studentId,description,summary,studentSummary,staffSummary,category,issueType,urgency,missingInfo,departmentId,status,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      id,
      sessionStudentId,
      description.trim(),
      studentSummary,
      studentSummary,
      staffSummary,
      evaluated.category,
      evaluated.issueType,
      ['Low', 'Medium', 'High'].includes(urgency) ? urgency : evaluated.urgency,
      JSON.stringify(missingInfo),
      department.id,
      'New',
      createdAt,
      createdAt
    );
    db.prepare('INSERT INTO case_messages(caseId,sender,message,actorUserId,createdAt) VALUES(?,?,?,?,?)').run(
      id,
      'Student',
      description.trim(),
      req.user!.id,
      createdAt
    );

    // Store follow-up answers as "Question: answer" pairs
    answers.forEach((ans: any, idx: number) => {
      if (ans && typeof ans === 'object' && typeof ans.question === 'string' && typeof ans.answer === 'string' && ans.answer.trim()) {
        const q = ans.question.trim().endsWith('?') ? ans.question.trim() : `${ans.question.trim()}?`;
        db.prepare('INSERT INTO case_messages(caseId,sender,message,actorUserId,createdAt) VALUES(?,?,?,?,?)').run(
          id,
          'Student',
          `${q}: ${ans.answer.trim()}`,
          req.user!.id,
          createdAt
        );
      } else if (typeof ans === 'string' && ans.trim()) {
        const qText = Array.isArray(questions) && typeof questions[idx] === 'string' ? questions[idx].trim() : 'Follow-up detail?';
        const q = qText.endsWith('?') ? qText : `${qText}?`;
        db.prepare('INSERT INTO case_messages(caseId,sender,message,actorUserId,createdAt) VALUES(?,?,?,?,?)').run(
          id,
          'Student',
          `${q}: ${ans.trim()}`,
          req.user!.id,
          createdAt
        );
      }
    });

    if (typeof note === 'string' && note.trim().length >= 2) {
      db.prepare('INSERT INTO case_messages(caseId,sender,message,actorUserId,createdAt) VALUES(?,?,?,?,?)').run(
        id,
        'Student',
        `Additional note: ${note.trim()}`,
        req.user!.id,
        createdAt
      );
    }

    event(id, 'created', `Request created and routed to ${department.name}.`, null, department.id, req.user!.id, req.user!.role);
    return id;
  })();

  return res.status(201).json(caseDetails(createdId, 'student'));
});

app.get('/api/cases', requireRole('student'), (req, res) => {
  const { status, urgency } = req.query;
  const where: string[] = ['studentId=?'];
  const params: any[] = [req.user!.studentId];
  if (status) { where.push('status=?'); params.push(status); }
  if (urgency) { where.push('urgency=?'); params.push(urgency); }
  const rows = db.prepare(`SELECT id FROM cases WHERE ${where.join(' AND ')} ORDER BY updatedAt DESC`).all(...params) as any[];
  return res.json(rows.map((r) => caseDetails(r.id, 'student')));
});

function canViewCase(user: Express.Request['user'], c: any): boolean {
  if (!user || !c) return false;
  if (user.role === 'student') return c.studentId === user.studentId;
  if (user.role === 'staff') return c.departmentId === user.departmentId;
  if (user.role === 'admin') return true;
  return false;
}

app.get('/api/cases/:id', requireAuth, (req, res) => {
  const c = caseDetails(req.params.id, req.user!.role);
  if (!c || !canViewCase(req.user, c)) {
    return res.status(404).json({ error: 'We could not find that case. Check the ID and try again.' });
  }
  return res.json(c);
});

app.get('/api/cases/:id/events', requireAuth, (req, res) => {
  const c = getCase(req.params.id);
  if (!c || !canViewCase(req.user, c)) return res.status(404).json({ error: 'Case not found' });
  return res.json(getEvents(c.id));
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
  db.prepare('UPDATE cases SET status=COALESCE(?,status),staffSummary=COALESCE(?,staffSummary),urgency=COALESCE(?,urgency),updatedAt=? WHERE id=?').run(
    status ?? null,
    summary ?? null,
    urgency ?? null,
    updated,
    c.id
  );
  if (status && status !== c.status) {
    event(
      c.id,
      'status',
      `Status changed from ${c.status} to ${status}.`,
      null,
      null,
      req.user!.id,
      req.user!.role,
      { from: c.status, to: status }
    );
    writeAuditLog({
      userId: req.user!.id,
      role: req.user!.role,
      action: status === 'Waiting for Student' ? 'case_info_requested' : 'case_status_changed',
      entity: 'case',
      entityId: c.id,
      details: { from: c.status, to: status },
    });
  }
  return res.json(caseDetails(c.id, req.user!.role));
});

app.post('/api/cases/:id/messages', requireRole('student', 'staff'), (req, res) => {
  const c = getCase(req.params.id);
  if (!c || !canViewCase(req.user, c)) return res.status(404).json({ error: 'Case not found' });

  const { message, idempotencyKey } = req.body ?? {};
  if (typeof message !== 'string' || message.trim().length < 2 || message.length > 2000) {
    return res.status(400).json({ error: 'Add a message between 2 and 2,000 characters.' });
  }
  const cleanMsg = message.trim();
  const sender = req.user!.role === 'staff' ? 'Staff' : 'Student';

  if (sender === 'Student' && c.status === 'Closed') {
    return res.status(400).json({ error: 'This case is closed and cannot accept new updates. Please open a new request.' });
  }

  // Deduplicate by idempotencyKey OR identical case+sender+text within 10 seconds
  if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
    const dupKey = db
      .prepare('SELECT id FROM case_messages WHERE caseId=? AND idempotencyKey=?')
      .get(c.id, idempotencyKey.trim());
    if (dupKey) return res.status(200).json(caseDetails(c.id, req.user!.role));
  }
  const tenSecAgo = new Date(Date.now() - 10_000).toISOString();
  const dupRecent = db
    .prepare('SELECT id FROM case_messages WHERE caseId=? AND sender=? AND message=? AND createdAt>=?')
    .get(c.id, sender, cleanMsg, tenSecAgo);
  if (dupRecent) {
    return res.status(200).json(caseDetails(c.id, req.user!.role));
  }

  const ts = now();
  db.prepare('INSERT INTO case_messages(caseId,sender,message,idempotencyKey,actorUserId,createdAt) VALUES(?,?,?,?,?,?)').run(
    c.id,
    sender,
    cleanMsg,
    typeof idempotencyKey === 'string' ? idempotencyKey.trim() : null,
    req.user!.id,
    ts
  );
  db.prepare('UPDATE cases SET updatedAt=? WHERE id=?').run(ts, c.id);

  event(
    c.id,
    sender === 'Student' ? 'student_update' : 'comment',
    sender === 'Student' ? `Student update: "${cleanMsg}"` : `Staff comment: "${cleanMsg}"`,
    null,
    null,
    req.user!.id,
    req.user!.role
  );
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: sender === 'Student' ? 'case_student_update' : 'case_comment',
    entity: 'case',
    entityId: c.id,
    details: { message: cleanMsg.slice(0, 120) },
  });

  if (sender === 'Student') {
    if (c.status === 'Waiting for Student' || c.status === 'Resolved') {
      db.prepare('UPDATE cases SET status=?,updatedAt=? WHERE id=?').run('In Progress', now(), c.id);
      event(
        c.id,
        'status',
        `Status changed from ${c.status} to In Progress after student reply.`,
        null,
        null,
        req.user!.id,
        req.user!.role,
        { from: c.status, to: 'In Progress' }
      );
    }

    const combined = [c.description, ...getMessages(c.id).filter((m) => m.sender === 'Student').map((m) => m.message)].join(' ');
    const rec = routeFor(combined);
    if (rec.department && rec.department.id !== c.departmentId) {
      const oldStu = c.studentSummary || c.summary;
      const oldStf = c.staffSummary || c.summary;
      const { studentSummary, staffSummary } = regenerateSummariesForIssue(rec.issueType, cleanMsg);
      db.prepare(
        'UPDATE cases SET departmentId=?,category=?,issueType=?,status=?,summary=?,studentSummary=?,staffSummary=?,updatedAt=? WHERE id=?'
      ).run(rec.department.id, rec.department.categories[0], rec.issueType, 'New', studentSummary, studentSummary, staffSummary, now(), c.id);

      event(
        c.id,
        'reassigned',
        `Reassessed & reassigned to ${rec.department.name} (${rec.issueType}): ${rec.reason}`,
        c.departmentId,
        rec.department.id,
        req.user!.id,
        req.user!.role,
        {
          oldStudentSummary: oldStu,
          newStudentSummary: studentSummary,
          oldStaffSummary: oldStf,
          newStaffSummary: staffSummary,
          newIssueType: rec.issueType,
        }
      );
      writeAuditLog({
        userId: req.user!.id,
        role: req.user!.role,
        action: 'case_reassessed',
        entity: 'case',
        entityId: c.id,
        details: { fromDepartment: c.departmentId, toDepartment: rec.department.id, issueType: rec.issueType },
      });
    }
  }

  return res.status(201).json(caseDetails(c.id, req.user!.role));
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
    const msgs = getMessages(c.id).filter((m) => m.sender === 'Student');
    const latestMsg = msgs.length > 0 ? msgs[msgs.length - 1].message : c.description;
    const newIssue = next.issueTypes[0] || c.issueType;
    const oldStu = c.studentSummary || c.summary;
    const oldStf = c.staffSummary || c.summary;
    const { studentSummary, staffSummary } = regenerateSummariesForIssue(newIssue, latestMsg);

    db.prepare(
      'UPDATE cases SET departmentId=?,status=?,summary=?,studentSummary=?,staffSummary=?,updatedAt=? WHERE id=?'
    ).run(next.id, 'New', studentSummary, studentSummary, staffSummary, now(), c.id);

    event(
      c.id,
      'reassigned',
      `Reassigned to ${next.name}. Reason: ${reason}`,
      c.departmentId,
      next.id,
      req.user!.id,
      req.user!.role,
      {
        reason,
        oldStudentSummary: oldStu,
        newStudentSummary: studentSummary,
        oldStaffSummary: oldStf,
        newStaffSummary: staffSummary,
      }
    );
    writeAuditLog({
      userId: req.user!.id,
      role: req.user!.role,
      action: 'case_reassigned',
      entity: 'case',
      entityId: c.id,
      details: { fromDepartment: c.departmentId, toDepartment: next.id, reason },
    });
  }
  return res.json(caseDetails(c.id, req.user!.role));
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
    waiting: count('Waiting for Student'),
    resolved: count('Resolved'),
    closed: count('Closed'),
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
  const rows = db.prepare(`SELECT id FROM cases WHERE ${where.join(' AND ')} ORDER BY updatedAt DESC`).all(...params) as any[];
  return res.json(rows.map((r) => caseDetails(r.id, 'staff')));
});

// Admin endpoints
app.get('/api/admin/departments', requireRole('admin'), (_req, res) => res.json(getDepartments(true)));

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
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: 'department_created',
    entity: 'department',
    entityId: id,
    details: { name, active: Boolean(active) },
  });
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

  const changes: Record<string, { before: any; after: any }> = {};
  for (const k of ['name', 'phone', 'email', 'location', 'workingHours'] as const) {
    if (existing[k] !== next[k]) changes[k] = { before: existing[k], after: next[k] };
  }
  if (existing.active !== Boolean(next.active)) changes.active = { before: existing.active, after: Boolean(next.active) };
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: 'department_updated',
    entity: 'department',
    entityId: existing.id,
    details: { department: existing.name, changes },
  });
  return res.json(getDepartment(existing.id, true));
});

app.delete('/api/admin/departments/:id', requireRole('admin'), (req, res) => {
  const existing = getDepartment(req.params.id, true);
  if (!existing) return res.status(404).json({ error: 'Department not found.' });
  db.prepare('UPDATE departments SET active=0 WHERE id=?').run(existing.id);
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: 'department_deactivated',
    entity: 'department',
    entityId: existing.id,
    details: { name: existing.name },
  });
  return res.json(getDepartment(existing.id, true));
});

app.get('/api/admin/routing', requireRole('admin'), (_req, res) => res.json(getRoutingRules(true)));

app.post('/api/admin/routing', requireRole('admin'), (req, res) => {
  const issueType = typeof req.body?.issueType === 'string' ? req.body.issueType.trim() : '';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId.trim() : '';
  const rawKeywords = Array.isArray(req.body?.keywords)
    ? req.body.keywords
    : typeof req.body?.keywords === 'string'
      ? req.body.keywords.split(',')
      : [];
  const keywords = rawKeywords.map((k: any) => String(k).trim()).filter(Boolean);

  if (!issueType || !category || !departmentId || keywords.length === 0) {
    return res.status(400).json({ error: 'Issue type, category, at least one keyword, and an active department are required.' });
  }
  const dept = getDepartment(departmentId, false);
  if (!dept) return res.status(400).json({ error: 'Routing rules can only target active verified departments.' });

  const id = `rule-${randomUUID().slice(0, 8)}`;
  const ts = now();
  try {
    db.prepare('INSERT INTO routing_rules(id,issueType,category,keywords,departmentId,active,updatedAt) VALUES(?,?,?,?,?,1,?)').run(
      id,
      issueType,
      category,
      JSON.stringify(keywords),
      dept.id,
      ts
    );
  } catch {
    return res.status(400).json({ error: 'A routing rule for this issue type already exists.' });
  }
  if (!dept.issueTypes.includes(issueType)) {
    const nextTypes = [...dept.issueTypes, issueType];
    db.prepare('UPDATE departments SET issueTypes=? WHERE id=?').run(JSON.stringify(nextTypes), dept.id);
  }
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: 'routing_created',
    entity: 'routing_rule',
    entityId: id,
    details: { issueType, category, keywords, departmentId: dept.id },
  });
  const created = db.prepare('SELECT * FROM routing_rules WHERE id=?').get(id) as any;
  return res.status(201).json({ ...created, keywords: JSON.parse(created.keywords || '[]'), active: Boolean(created.active) });
});

app.patch('/api/admin/routing/:id', requireRole('admin'), (req, res) => {
  const existing = db.prepare('SELECT * FROM routing_rules WHERE id=?').get(req.params.id) as any;
  if (!existing) return res.status(404).json({ error: 'Routing rule not found.' });
  const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId.trim() : existing.departmentId;
  const dept = getDepartment(departmentId, false);
  if (!dept) return res.status(400).json({ error: 'Routing rules can only target active verified departments.' });
  const category = typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : existing.category;
  const keywords = Array.isArray(req.body?.keywords)
    ? req.body.keywords.map((k: any) => String(k).trim()).filter(Boolean)
    : JSON.parse(existing.keywords || '[]');
  const active = typeof req.body?.active === 'boolean' ? (req.body.active ? 1 : 0) : existing.active;
  const ts = now();
  db.prepare('UPDATE routing_rules SET category=?,keywords=?,departmentId=?,active=?,updatedAt=? WHERE id=?').run(
    category,
    JSON.stringify(keywords),
    dept.id,
    active,
    ts,
    existing.id
  );
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: 'routing_updated',
    entity: 'routing_rule',
    entityId: existing.id,
    details: {
      issueType: existing.issueType,
      before: { departmentId: existing.departmentId },
      after: { departmentId: dept.id, active: Boolean(active) },
    },
  });
  const updated = db.prepare('SELECT * FROM routing_rules WHERE id=?').get(existing.id) as any;
  return res.json({ ...updated, keywords: JSON.parse(updated.keywords || '[]'), active: Boolean(updated.active) });
});

app.get('/api/admin/users', requireRole('admin'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY role, name').all() as any[];
  return res.json(rows.map((r) => sanitizeUser({ ...r, active: Boolean(r.active), tokenVersion: Number(r.tokenVersion ?? 1) })));
});

app.post('/api/admin/users', requireRole('admin'), (req, res) => {
  const b = req.body ?? {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  const role = b.role === 'admin' || b.role === 'student' || b.role === 'staff' ? b.role : 'staff';
  const departmentId = role === 'staff' ? (typeof b.departmentId === 'string' ? b.departmentId.trim() : '') : null;
  const studentId = role === 'student' ? (typeof b.studentId === 'string' ? b.studentId.trim() : null) : null;
  if (!name || !email || password.length < 10) {
    return res.status(400).json({ error: 'Name, email, and a password of at least 10 characters are required.' });
  }
  if (role === 'staff' && (!departmentId || !getDepartment(departmentId, true))) {
    return res.status(400).json({ error: 'Staff accounts require a valid department.' });
  }
  if (getUserByEmail(email)) return res.status(400).json({ error: 'An account with this email already exists.' });
  const id = `usr-${randomUUID().slice(0, 8)}`;
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users(id,role,name,email,passwordHash,studentId,departmentId,active,tokenVersion,createdAt) VALUES(?,?,?,?,?,?,?,1,1,?)').run(
    id,
    role,
    name,
    email,
    hash,
    studentId,
    departmentId,
    now()
  );
  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action: 'staff_created',
    entity: 'user',
    entityId: id,
    details: { name, email, role, departmentId },
  });
  return res.status(201).json(sanitizeUser(getUserById(id)));
});

app.patch('/api/admin/users/:id', requireRole('admin'), (req, res) => {
  const existing = getUserById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'User not found.' });
  const b = req.body ?? {};
  const nextActive = typeof b.active === 'boolean' ? b.active : existing.active;
  const nextRole = b.role === 'admin' || b.role === 'staff' || b.role === 'student' ? b.role : existing.role;

  // Admin account safety checks
  if (existing.id === req.user!.id && (!nextActive || nextRole !== 'admin')) {
    return res.status(400).json({ error: 'You cannot disable or demote your own admin account.' });
  }
  if (existing.role === 'admin' && existing.active && (!nextActive || nextRole !== 'admin')) {
    const activeAdmins = (db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1").get() as any).n;
    if (activeAdmins <= 1) {
      return res.status(400).json({ error: 'Cannot disable or demote the last active admin account.' });
    }
  }

  if (typeof b.password === 'string' && b.password.length > 0 && b.password.length < 10) {
    return res.status(400).json({ error: 'Password must be at least 10 characters.' });
  }

  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : existing.name;
  let departmentId = existing.departmentId;
  if (nextRole === 'staff' && typeof b.departmentId === 'string' && b.departmentId.trim()) {
    if (!getDepartment(b.departmentId.trim(), true)) return res.status(400).json({ error: 'Invalid department.' });
    departmentId = b.departmentId.trim();
  }
  const passwordHash =
    typeof b.password === 'string' && b.password.length >= 10 ? bcrypt.hashSync(b.password, 10) : existing.passwordHash;
  const bumpVersion = !nextActive || nextRole !== existing.role ? existing.tokenVersion + 1 : existing.tokenVersion;

  db.prepare('UPDATE users SET name=?,role=?,departmentId=?,active=?,passwordHash=?,tokenVersion=? WHERE id=?').run(
    name,
    nextRole,
    departmentId,
    nextActive ? 1 : 0,
    passwordHash,
    bumpVersion,
    existing.id
  );

  let action = 'user_updated';
  if (existing.active && !nextActive) action = 'staff_disabled';
  else if (!existing.active && nextActive) action = 'staff_enabled';
  else if (existing.departmentId !== departmentId) action = 'staff_department_changed';

  writeAuditLog({
    userId: req.user!.id,
    role: req.user!.role,
    action,
    entity: 'user',
    entityId: existing.id,
    details: {
      targetName: name,
      before: { departmentId: existing.departmentId, active: existing.active },
      after: { departmentId, active: nextActive },
    },
  });
  return res.json(sanitizeUser(getUserById(existing.id)));
});

app.get('/api/admin/audit', requireRole('admin'), (req, res) => {
  const { action, role, from, to } = req.query;
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 25)));
  const where: string[] = [];
  const params: any[] = [];
  if (action) { where.push('a.action=?'); params.push(String(action)); }
  if (role) { where.push('a.role=?'); params.push(String(role)); }
  if (from) { where.push('a.createdAt>=?'); params.push(String(from)); }
  if (to) { where.push('a.createdAt<=?'); params.push(`${String(to)}T23:59:59.999Z`); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) n FROM audit_log a ${whereSql}`).get(...params) as any).n;
  const rows = db
    .prepare(
      `SELECT a.*, u.name as userName FROM audit_log a LEFT JOIN users u ON a.userId = u.id ${whereSql} ORDER BY a.id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize) as any[];
  return res.json({
    items: rows.map((r) => ({ ...r, userName: r.userName || null, details: JSON.parse(r.details || '{}') })),
    total,
    page,
    pageSize,
  });
});

app.get('/api/admin/status', requireRole('admin'), (_req, res) => {
  const activeDepartments = (db.prepare('SELECT COUNT(*) n FROM departments WHERE active=1').get() as any).n;
  const totalDepartments = (db.prepare('SELECT COUNT(*) n FROM departments').get() as any).n;
  const totalUsers = (db.prepare('SELECT COUNT(*) n FROM users').get() as any).n;
  const totalCases = (db.prepare('SELECT COUNT(*) n FROM cases').get() as any).n;
  return res.json({
    aiStatus: getAiStatus(),
    activeDepartments,
    totalDepartments,
    totalUsers,
    totalCases,
  });
});

app.get('/api/admin/cases', requireRole('admin'), (req, res) => {
  const { status, departmentId, urgency } = req.query;
  const where: string[] = [];
  const params: any[] = [];
  if (status) { where.push('status=?'); params.push(String(status)); }
  if (departmentId) { where.push('departmentId=?'); params.push(String(departmentId)); }
  if (urgency) { where.push('urgency=?'); params.push(String(urgency)); }
  const sql = `SELECT id FROM cases ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updatedAt DESC`;
  const rows = db.prepare(sql).all(...params) as any[];
  return res.json(rows.map((r) => caseDetails(r.id, 'admin')));
});

app.get('/api/admin/cases/:id', requireRole('admin'), (req, res) => {
  const c = caseDetails(req.params.id, 'admin');
  return c ? res.json(c) : res.status(404).json({ error: 'Case not found.' });
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

if (process.env.NODE_ENV !== 'test') {
  const port = Number(process.env.PORT || 3001);
  probeAiStatus().finally(() => {
    app.listen(port, () => console.log(`CampusCare API listening on http://localhost:${port}`));
  });
}
