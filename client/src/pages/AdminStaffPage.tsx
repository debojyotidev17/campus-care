import { FormEvent, useEffect, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { api, Department, SafeUser } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, LoadingState, Select } from '../components/ui';

export default function AdminStaffPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [departmentId, setDepartmentId] = useState('scholarships');

  const load = async () => {
    setBusy(true);
    try {
      const [u, d] = await Promise.all([api.adminUsers(), api.adminDepartments()]);
      setUsers(u);
      setDepartments(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  async function createStaff(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (password.length < 10) {
      setError('Password must be at least 10 characters.');
      return;
    }
    try {
      const created = await api.adminCreateUser({
        name,
        email,
        password,
        role: 'staff',
        departmentId,
      });
      setUsers((prev) => [...prev, created]);
      setName('');
      setEmail('');
      setPassword('');
      setNotice(`Created staff account for ${created.name}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function toggleActive(u: SafeUser) {
    setError('');
    setNotice('');
    try {
      const updated = await api.adminUpdateUser(u.id, { active: !u.active });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setNotice(`${updated.name} is now ${updated.active ? 'active' : 'disabled'}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function changeDept(u: SafeUser, nextDeptId: string) {
    setError('');
    setNotice('');
    try {
      const updated = await api.adminUpdateUser(u.id, { departmentId: nextDeptId });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setNotice(`Updated department for ${updated.name}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="page-width admin-page">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <Users size={14} /> ADMIN · STAFF ACCOUNTS
          </div>
          <h1>Staff &amp; User Accounts</h1>
          <p>Create staff accounts (minimum 10-character password), assign departments, and manage access.</p>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}
      {notice && <div className="notice-message">{notice}</div>}

      <section className="detail-panel" style={{ marginBottom: '1.5rem' }}>
        <h3>Add staff account</h3>
        <form onSubmit={createStaff} className="admin-inline-form">
          <input required placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
          <input
            required
            type="email"
            placeholder="staff@northstar.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            required
            type="password"
            minLength={10}
            placeholder="Password (min 10 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Select
            value={departmentId}
            onValueChange={setDepartmentId}
            options={departments.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Button type="submit">
            <Plus size={15} /> Create staff
          </Button>
        </form>
      </section>

      {busy ? (
        <LoadingState message="Loading accounts…" />
      ) : (
        <section className="staff-list-panel">
          <div className="case-table-wrap">
            <table className="case-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Department / Student ID</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                    </td>
                    <td>{u.email}</td>
                    <td>
                      <span className="category-tag">{u.role}</span>
                    </td>
                    <td>
                      {u.role === 'staff' ? (
                        <Select
                          value={u.departmentId || ''}
                          onValueChange={(val) => changeDept(u, val)}
                          options={departments.map((d) => ({ value: d.id, label: d.name }))}
                        />
                      ) : (
                        u.studentId || '—'
                      )}
                    </td>
                    <td>
                      <span className={`status-pill ${u.active ? 'status-resolved' : 'status-closed'}`}>
                        {u.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={u.id === currentUser?.id}
                        onClick={() => toggleActive(u)}
                      >
                        {u.active ? 'Disable' : 'Enable'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
