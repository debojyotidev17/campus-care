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
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  async login(email, password) {
    const r = await this.req('POST', '/api/auth/login', { email, password });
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

    await maya.login('maya.student@northstar.edu', 'Student@123');
    await alex.login('alex.student@northstar.edu', 'Student@123');
    await schStaff.login('scholarships.staff@northstar.edu', 'Staff@123');
    await accStaff.login('accounts.staff@northstar.edu', 'Staff@123');
    await admin.login('admin@northstar.edu', 'Admin@123');

    // 1. Unauthenticated calls to /api/cases and /api/staff/* return 401.
    {
      const r1 = await anon.req('GET', '/api/cases');
      assert.equal(r1.status, 401, 'Unauthenticated GET /api/cases should be 401');
      const r2 = await anon.req('GET', '/api/staff/dashboard');
      assert.equal(r2.status, 401, 'Unauthenticated GET /api/staff/dashboard should be 401');
      const r3 = await anon.req('GET', '/api/staff/cases');
      assert.equal(r3.status, 401, 'Unauthenticated GET /api/staff/cases should be 401');
      console.log('PASS 1: Unauthenticated calls to /api/cases and /api/staff/* return 401');
    }

    // 2. A student calling /api/staff/dashboard or /api/admin/departments gets 403.
    {
      const r1 = await maya.req('GET', '/api/staff/dashboard');
      assert.equal(r1.status, 403, 'Student calling /api/staff/dashboard should be 403');
      const r2 = await maya.req('GET', '/api/admin/departments');
      assert.equal(r2.status, 403, 'Student calling /api/admin/departments should be 403');
      console.log('PASS 2: Student calling /api/staff/dashboard or /api/admin/departments gets 403');
    }

    // 9 & 3. Student created case always carries session studentId; another student gets 404.
    let scholarshipCaseId;
    {
      const created = await maya.req('POST', '/api/cases', {
        studentId: 'STU-SPOOFED-9999',
        description: 'My scholarship award has not arrived for this semester.',
        category: 'Scholarship',
        departmentId: 'scholarships',
        urgency: 'Medium',
      });
      assert.equal(created.status, 201, `Expected 201 creating case, got ${created.status}`);
      assert.equal(created.data.studentId, 'STU-1001', 'Case studentId must come from session, not body');
      scholarshipCaseId = created.data.id;
      console.log('PASS 9: Created case carries session studentId even when body sends a different studentId');

      const other = await alex.req('GET', `/api/cases/${scholarshipCaseId}`);
      assert.equal(other.status, 404, 'Another student requesting case must get 404');
      console.log('PASS 3: Student requesting another student case gets 404');
    }

    // 4. An Accounts staff user requesting a Scholarship case gets 404, and cannot PATCH it.
    {
      const rGet = await accStaff.req('GET', `/api/cases/${scholarshipCaseId}`);
      assert.equal(rGet.status, 404, 'Accounts staff requesting Scholarship case must get 404');
      const rPatch = await accStaff.req('PATCH', `/api/cases/${scholarshipCaseId}`, { status: 'In Progress' });
      assert.equal(rPatch.status, 404, 'Accounts staff PATCHing Scholarship case must get 404');
      console.log('PASS 4: Accounts staff requesting/PATCHing Scholarship case gets 404');
    }

    // 5. Staff reassigning without a reason gets 400; after reassignment they can no longer read the case.
    {
      const rNoReason = await schStaff.req('PATCH', `/api/cases/${scholarshipCaseId}/reassign`, {
        departmentId: 'accounts',
      });
      assert.equal(rNoReason.status, 400, 'Reassigning without reason must return 400');

      const rReassign = await schStaff.req('PATCH', `/api/cases/${scholarshipCaseId}/reassign`, {
        departmentId: 'accounts',
        reason: 'Disbursement check belongs to Accounts',
      });
      assert.equal(rReassign.status, 200, 'Reassigning with reason should succeed');

      const rAfter = await schStaff.req('GET', `/api/cases/${scholarshipCaseId}`);
      assert.equal(rAfter.status, 404, 'After reassignment, previous staff must get 404');
      console.log('PASS 5: Staff reassign without reason -> 400; after reassignment -> 404');
    }

    // 6. A staff user calling any /api/admin/* route gets 403.
    {
      const r1 = await schStaff.req('GET', '/api/admin/departments');
      assert.equal(r1.status, 403);
      const r2 = await schStaff.req('GET', '/api/admin/audit');
      assert.equal(r2.status, 403);
      console.log('PASS 6: Staff calling /api/admin/* returns 403');
    }

    // 7. Admin edits department phone -> student triage shows new phone. Admin cannot route to inactive dept (400).
    {
      const newPhone = '+1 (555) 019-8877';
      const rEdit = await admin.req('PATCH', '/api/admin/departments/scholarships', { phone: newPhone });
      assert.equal(rEdit.status, 200);
      assert.equal(rEdit.data.phone, newPhone);

      const rTriage = await maya.req('POST', '/api/triage/evaluate', {
        description: 'My scholarship award has not been credited.',
      });
      assert.equal(rTriage.status, 200);
      assert.equal(rTriage.data.department.phone, newPhone, 'Student triage must show updated department phone');

      // Deactivate it-support and try routing a rule to it -> 400
      const rDeact = await admin.req('PATCH', '/api/admin/departments/it-support', { active: false });
      assert.equal(rDeact.status, 200);
      const rules = await admin.req('GET', '/api/admin/routing');
      assert.equal(rules.status, 200);
      const anyRule = rules.data[0];
      const rBadRoute = await admin.req('PATCH', `/api/admin/routing/${anyRule.id}`, {
        departmentId: 'it-support',
      });
      assert.equal(rBadRoute.status, 400, 'Routing to inactive department must return 400');
      console.log('PASS 7: Admin edits dept phone (visible in triage) & cannot route to inactive dept (400)');
    }

    // 8. Admin cannot change a case status (403).
    {
      const rStatus = await admin.req('PATCH', `/api/cases/${scholarshipCaseId}`, { status: 'In Progress' });
      assert.equal(rStatus.status, 403, 'Admin changing case status must return 403');
      console.log('PASS 8: Admin cannot change a case status (403)');
    }

    console.log('\nALL 9 SMOKE TESTS PASSED!');
  } finally {
    child.kill();
  }
}

run().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
