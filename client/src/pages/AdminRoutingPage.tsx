import { FormEvent, useEffect, useState } from 'react';
import { GitFork, LoaderCircle, Plus } from 'lucide-react';
import { api, Department, formatDate, RoutingRule } from '../lib/api';
import { Button, Select } from '../components/ui';

export default function AdminRoutingPage() {
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [issueType, setIssueType] = useState('');
  const [category, setCategory] = useState('General inquiry');
  const [departmentId, setDepartmentId] = useState('');

  const load = async () => {
    setBusy(true);
    try {
      const [r, d] = await Promise.all([api.adminRouting(), api.adminDepartments()]);
      setRules(r);
      setDepartments(d);
      const firstActive = d.find((x) => x.active);
      if (firstActive && !departmentId) setDepartmentId(firstActive.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const activeDepts = departments.filter((d) => d.active);

  async function updateRule(ruleId: string, nextDeptId: string) {
    setError('');
    setNotice('');
    try {
      const updated = await api.adminUpdateRouting(ruleId, { departmentId: nextDeptId });
      setRules((prev) => prev.map((r) => (r.id === ruleId ? updated : r)));
      setNotice(`Updated routing rule for "${updated.issueType}".`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function createRule(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const created = await api.adminCreateRouting({ issueType, category, departmentId });
      setRules((prev) => [...prev, created]);
      setIssueType('');
      setNotice(`Created routing rule for "${created.issueType}".`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="page-width admin-page">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <GitFork size={14} /> ADMIN · ROUTING RULES
          </div>
          <h1>Issue-to-Department Routing</h1>
          <p>Map issue types to active, verified campus departments.</p>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}
      {notice && <div className="notice-message">{notice}</div>}

      <section className="detail-panel" style={{ marginBottom: '1.5rem' }}>
        <h3>Add routing rule</h3>
        <form onSubmit={createRule} className="admin-inline-form">
          <input
            required
            placeholder="Issue type (e.g. Library fine)"
            value={issueType}
            onChange={(e) => setIssueType(e.target.value)}
          />
          <Select
            value={category}
            onValueChange={setCategory}
            options={['Scholarship', 'Finance', 'Examination', 'Technical', 'Student Administration', 'General inquiry'].map(
              (c) => ({ value: c, label: c })
            )}
          />
          <Select
            value={departmentId}
            onValueChange={setDepartmentId}
            placeholder="Active department"
            options={activeDepts.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Button type="submit" disabled={!issueType.trim() || !departmentId}>
            <Plus size={15} /> Add rule
          </Button>
        </form>
      </section>

      {busy ? (
        <div className="loading-state">
          <LoaderCircle className="spin" /> Loading routing rules…
        </div>
      ) : (
        <section className="staff-list-panel">
          <div className="case-table-wrap">
            <table className="case-table">
              <thead>
                <tr>
                  <th>Issue type</th>
                  <th>Category</th>
                  <th>Assigned department (active only)</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.issueType}</strong>
                    </td>
                    <td>{r.category}</td>
                    <td>
                      <Select
                        value={r.departmentId}
                        onValueChange={(val) => updateRule(r.id, val)}
                        options={activeDepts.map((d) => ({ value: d.id, label: d.name }))}
                      />
                    </td>
                    <td>{formatDate(r.updatedAt)}</td>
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
