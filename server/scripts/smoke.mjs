import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not become healthy in time');
}

class Client {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
  }
  async req(method, path, body) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  async login(email, password, portal) {
    const r = await this.req('POST', '/api/auth/login', { email, password, portal });
    assert.equal(r.status, 200, `Login failed for ${email}: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.user.passwordHash, undefined, 'passwordHash must never be returned');
    return r.data;
  }
}

async function run() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      GEMINI_API_KEY: '',
      DEMO_MODE: 'false',
      NODE_ENV: 'development',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl);

    const anon = new Client(baseUrl);
    const maya = new Client(baseUrl);
    const alex = new Client(baseUrl);
    const schStaff = new Client(baseUrl);
    const accStaff = new Client(baseUrl);
    const admin = new Client(baseUrl);

    await maya.login('maya.student@northstar.edu', 'Student@123', 'student');
    await alex.login('alex.student@northstar.edu', 'Student@123', 'student');
    await schStaff.login('scholarships.staff@northstar.edu', 'Staff@123', 'staff');
    await accStaff.login('accounts.staff@northstar.edu', 'Staff@123', 'staff');
    await admin.login('admin@northstar.edu', 'Admin@123', 'admin');

    // 1. No session -> 401
    {
      assert.equal((await anon.req('GET', '/api/cases')).status, 401);
      assert.equal((await anon.req('GET', '/api/staff/dashboard')).status, 401);
      assert.equal((await anon.req('GET', '/api/admin/departments')).status, 401);
      console.log('PASS 1: No session -> 401');
    }

    // 2. Role matrix -> 403
    {
      assert.equal((await maya.req('GET', '/api/staff/dashboard')).status, 403);
      assert.equal((await maya.req('GET', '/api/admin/departments')).status, 403);
      assert.equal((await schStaff.req('GET', '/api/admin/departments')).status, 403);
      assert.equal((await admin.req('PATCH', '/api/cases/CC-1001', { status: 'In Progress' })).status, 403);
      assert.equal((await admin.req('POST', '/api/cases/CC-1001/messages', { message: 'Admin note' })).status, 403);
      console.log('PASS 2: Role enforcement -> 403');
    }

    // 3 & 5. Body spoofing + Student A requesting Student B's case -> 404
    let caseId;
    {
      const c = await maya.req('POST', '/api/cases', {
        studentId: 'STU-9999-SPOOF',
        description: 'My scholarship award has not arrived for this semester.',
        answers: [{ question: 'Do you have your application or award ID?', answer: 'AW-4182' }],
      });
      assert.equal(c.status, 201);
      assert.equal(c.data.studentId, 'STU-1001');
      assert.equal(c.data.id, 'CC-1025', 'First new case after 24 seeded cases must be CC-1025');
      caseId = c.data.id;
      assert.equal((await alex.req('GET', `/api/cases/${caseId}`)).status, 404);
      const staffForeign = await accStaff.req('GET', '/api/staff/cases?departmentId=scholarships');
      assert.equal(staffForeign.status, 200);
      assert.ok(staffForeign.data.every((x) => x.departmentId === 'accounts'));
      console.log('PASS 3 & 5: Student scoping (404) and body/query spoofing ignored');
    }

    // 4. Accounts staff requesting/PATCHing Scholarship case -> 404; reassign -> 404
    {
      assert.equal((await accStaff.req('GET', `/api/cases/${caseId}`)).status, 404);
      assert.equal((await accStaff.req('PATCH', `/api/cases/${caseId}`, { status: 'In Progress' })).status, 404);
      console.log('PASS 4a: Accounts staff on Scholarship case -> 404');
    }

    // 6. Staff credentials on student login -> generic failure & audited; wrong password vs unknown email identical
    {
      const c1 = new Client(baseUrl);
      const rWrongPortal = await c1.req('POST', '/api/auth/login', {
        email: 'scholarships.staff@northstar.edu',
        password: 'Staff@123',
        portal: 'student',
      });
      const rWrongPass = await c1.req('POST', '/api/auth/login', {
        email: 'maya.student@northstar.edu',
        password: 'WrongPassword!',
        portal: 'student',
      });
      const rUnknownEmail = await c1.req('POST', '/api/auth/login', {
        email: 'nobody@northstar.edu',
        password: 'WrongPassword!',
        portal: 'student',
      });
      assert.equal(rWrongPortal.status, 401);
      assert.deepEqual(rWrongPortal.data, rWrongPass.data);
      assert.deepEqual(rWrongPass.data, rUnknownEmail.data);
      const audit = await admin.req('GET', '/api/admin/audit?action=login_failed');
      assert.ok(audit.data.items.length >= 3);
      console.log('PASS 6: Generic login failure + wrong portal rejected + audited');
    }

    // 7. Rate limit blocks 6th failed attempt
    {
      const rl = new Client(baseUrl);
      for (let i = 0; i < 5; i++) {
        const r = await rl.req('POST', '/api/auth/login', {
          email: 'ratelimit.test@northstar.edu',
          password: 'bad',
          portal: 'student',
        });
        assert.equal(r.status, 401);
      }
      const blocked = await rl.req('POST', '/api/auth/login', {
        email: 'ratelimit.test@northstar.edu',
        password: 'bad',
        portal: 'student',
      });
      assert.equal(blocked.status, 429);
      console.log('PASS 7: Rate limit blocks 6th failed attempt');
    }

    // 8. Admin cannot disable self or last active admin; disabled user's session stops working immediately
    {
      const users = await admin.req('GET', '/api/admin/users');
      const adminUser = users.data.find((u) => u.role === 'admin');
      const rSelf = await admin.req('PATCH', `/api/admin/users/${adminUser.id}`, { active: false });
      assert.equal(rSelf.status, 400);

      const priya = new Client(baseUrl);
      await priya.login('priya.student@northstar.edu', 'Student@123', 'student');
      const priyaUser = users.data.find((u) => u.email === 'priya.student@northstar.edu');
      assert.equal((await admin.req('PATCH', `/api/admin/users/${priyaUser.id}`, { active: false })).status, 200);
      assert.equal((await priya.req('GET', '/api/cases')).status, 401);
      console.log('PASS 8: Admin safety + immediate session invalidation on disable');
    }

    // 9. Password < 10 chars -> 400; DEMO_MODE=false hides demo mode
    {
      const rShortPw = await admin.req('POST', '/api/admin/users', {
        name: 'Short Pass',
        email: 'short@northstar.edu',
        password: 'short',
        role: 'staff',
        departmentId: 'scholarships',
      });
      assert.equal(rShortPw.status, 400);
      const cfg = await anon.req('GET', '/api/auth/config');
      assert.equal(cfg.data.demoMode, false);
      console.log('PASS 9: Password >= 10 chars enforced + DEMO_MODE=false');
    }

    // 10. Admin edits dept phone -> student triage shows new phone; routing rule + keywords; inactive dept -> 400
    {
      const newPhone = '+1 (555) 019-9988';
      assert.equal((await admin.req('PATCH', '/api/admin/departments/scholarships', { phone: newPhone })).status, 200);
      const t1 = await maya.req('POST', '/api/triage/evaluate', { description: 'My scholarship award is delayed.' });
      assert.equal(t1.data.department.phone, newPhone);

      const newRule = await admin.req('POST', '/api/admin/routing', {
        issueType: 'Library fine',
        category: 'Finance',
        keywords: ['library fine', 'overdue book'],
        departmentId: 'accounts',
      });
      assert.equal(newRule.status, 201);
      const t2 = await maya.req('POST', '/api/triage/evaluate', { description: 'I have a library fine on my account.' });
      assert.equal(t2.data.department.id, 'accounts');
      assert.equal(t2.data.issueType, 'Library fine');

      await admin.req('PATCH', '/api/admin/departments/it-support', { active: false });
      const badRoute = await admin.req('PATCH', `/api/admin/routing/${newRule.data.id}`, { departmentId: 'it-support' });
      assert.equal(badRoute.status, 400);
      await admin.req('PATCH', '/api/admin/departments/it-support', { active: true });
      console.log('PASS 10: Admin dept phone, keyword routing rule, inactive dept rejection');
    }

    // 11. Sequential & concurrent case IDs without duplicates
    {
      const [c1, c2, c3] = await Promise.all([
        maya.req('POST', '/api/cases', { description: 'Concurrent test case one for scholarships.' }),
        maya.req('POST', '/api/cases', { description: 'Concurrent test case two for scholarships.' }),
        maya.req('POST', '/api/cases', { description: 'Concurrent test case three for scholarships.' }),
      ]);
      const ids = [c1.data.id, c2.data.id, c3.data.id];
      assert.equal(new Set(ids).size, 3);
      assert.ok(ids.every((id) => /^CC-10\d\d$/.test(id)));
      console.log('PASS 11: Sequential & concurrent case IDs:', ids.join(', '));
    }

    // 12, 13, 16, 17, 18. Transitions, duplicate comment dedup, summaries, Q&A pairs, timeline text
    {
      assert.equal((await schStaff.req('PATCH', `/api/cases/${caseId}`, { status: 'Closed' })).status, 400, 'New -> Closed must be 400');
      assert.equal((await schStaff.req('PATCH', `/api/cases/${caseId}`, { status: 'In Progress' })).status, 200);

      const m1 = await schStaff.req('POST', `/api/cases/${caseId}/messages`, {
        message: 'Checking disbursement batch.',
        idempotencyKey: 'dup-key-1',
      });
      const m2 = await schStaff.req('POST', `/api/cases/${caseId}/messages`, {
        message: 'Checking disbursement batch.',
        idempotencyKey: 'dup-key-1',
      });
      const staffMsgs = m2.data.messages.filter((m) => m.sender === 'Staff');
      assert.equal(staffMsgs.length, 1, 'Duplicate comment within 10s must store only 1 message');

      const stuView = await maya.req('GET', `/api/cases/${caseId}`);
      const stfView = await schStaff.req('GET', `/api/cases/${caseId}`);
      assert.ok(/\byour\b|\byou\b/i.test(stuView.data.summary), `Student summary should be first person: ${stuView.data.summary}`);
      assert.ok(/^Student reported/i.test(stfView.data.summary), `Staff summary should be third person: ${stfView.data.summary}`);
      assert.ok(stuView.data.qa.length === 1 && stuView.data.qa[0].answer === 'AW-4182');
      assert.ok(stuView.data.events.some((e) => e.description.includes('Checking disbursement batch.')));
      console.log('PASS 12, 13, 16, 17, 18: Transitions, dedup, dual summaries, Q&A pairs, timeline text');
    }

    // 15. Enrollment-pending reroute regenerates both summaries & mentions new issue
    {
      const rerouted = await maya.req('POST', `/api/cases/${caseId}/messages`, {
        message: 'My enrollment verification is still pending.',
      });
      assert.equal(rerouted.status, 201);
      assert.equal(rerouted.data.departmentId, 'student-section');
      assert.match(rerouted.data.studentSummary, /enrollment verification/i);
      assert.match(rerouted.data.staffSummary, /enrollment verification/i);
      console.log('PASS 15: Enrollment-pending reroute regenerated both summaries');
    }

    // 14 & 4b. Reassign without reason -> 400; with reason -> event + New + previous staff gets 404
    {
      const secStaff = new Client(baseUrl);
      await secStaff.login('studentsection.staff@northstar.edu', 'Staff@123', 'staff');
      assert.equal((await secStaff.req('PATCH', `/api/cases/${caseId}/reassign`, { departmentId: 'accounts' })).status, 400);
      const ok = await secStaff.req('PATCH', `/api/cases/${caseId}/reassign`, {
        departmentId: 'accounts',
        reason: 'Needs fee ledger check',
      });
      assert.equal(ok.status, 200);
      assert.equal(ok.data.status, 'New');
      const ev = ok.data.events.find((e) => e.eventType === 'reassigned' && e.newDepartmentId === 'accounts');
      assert.ok(ev && ev.description.includes('Needs fee ledger check'));
      assert.equal((await secStaff.req('GET', `/api/cases/${caseId}`)).status, 404);
      console.log('PASS 4b & 14: Reassign reason mandatory, resets to New, leaves previous queue');
    }

    // 19. Scenario routing in fallback mode
    {
      const s1 = await maya.req('POST', '/api/triage/evaluate', { description: 'My tuition fee was deducted from bank.' });
      assert.equal(s1.data.department.id, 'accounts');
      assert.equal(s1.data.urgency, 'High');

      const s2 = await maya.req('POST', '/api/triage/evaluate', { description: 'My hall ticket is missing and exam is in 3 days.' });
      assert.equal(s2.data.department.id, 'examinations');
      assert.equal(s2.data.urgency, 'High');

      const s3 = await maya.req('POST', '/api/triage/evaluate', { description: 'I cannot log in to the student portal.' });
      assert.equal(s3.data.department.id, 'it-support');

      const s4 = await maya.req('POST', '/api/ai/analyze', { description: 'help me please' });
      assert.ok(s4.data.triage.questions.length >= 1);

      assert.equal((await maya.req('GET', '/api/cases/CC-999999')).status, 404);
      assert.equal((await maya.req('POST', '/api/cases', { description: 'short' })).status, 400);
      console.log('PASS 19: Fallback scenario routing & validation');
    }

    // 20. Dashboard status counts sum to total for every department
    {
      const staffEmails = [
        'scholarships.staff@northstar.edu',
        'studentsection.staff@northstar.edu',
        'accounts.staff@northstar.edu',
        'exams.staff@northstar.edu',
        'it.staff@northstar.edu',
      ];
      for (const email of staffEmails) {
        const c = new Client(baseUrl);
        await c.login(email, 'Staff@123', 'staff');
        const d = await c.req('GET', '/api/staff/dashboard');
        const sum = d.data.new + d.data.inProgress + d.data.waiting + d.data.resolved + d.data.closed;
        assert.equal(sum, d.data.total, `Counts for ${email} (${sum}) must equal total (${d.data.total})`);
      }
      console.log('PASS 20: Dashboard status counts sum to total for every department');
    }

    console.log('\nALL 20 HARDENED SMOKE TESTS PASSED!');
  } finally {
    child.kill();
  }
}

run().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
