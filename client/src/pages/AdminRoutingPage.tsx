import { FormEvent, useEffect, useMemo, useState } from 'react';
import { GitFork, Plus } from 'lucide-react';
import { api, Department, formatDate, RoutingRule } from '../lib/api';
import { Button, LoadingState, Select } from '../components/ui';

export default function AdminRoutingPage() {
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Quick reassign existing issue type from taxonomy
  const [selectedRuleId, setSelectedRuleId] = useState('');
  const [selectedRuleDeptId, setSelectedRuleDeptId] = useState('');

  // Add new issue type with category + keywords
  const [newIssueType, setNewIssueType] = useState('');
  const [newCategory, setNewCategory] = useState('General inquiry');
  const [newKeywords, setNewKeywords] = useState('');
  const [newDeptId, setNewDeptId] = useState('');

  const load = async () => {
    setBusy(true);
    try {
      const [r, d] = await Promise.all([api.adminRouting(), api.adminDepartments()]);
      setRules(r);
      setDepartments(d);
      const firstActive = d.find((x) => x.active);
      if (firstActive && !newDeptId) setNewDeptId(firstActive.id);
      if (r.length > 0 && !selectedRuleId) {
        setSelectedRuleId(r[0].id);
        setSelectedRuleDeptId(r[0].departmentId);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const activeDepts = useMemo(() => departments.filter((d) => d.active), [departments]);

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

  async function updateSelectedFromTaxonomy(e: FormEvent) {
    e.preventDefault();
    if (!selectedRuleId || !selectedRuleDeptId) return;
    await updateRule(selectedRuleId, selectedRuleDeptId);
  }

  async function createRule(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const kwList = newKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (kwList.length === 0) {
      setError('Enter at least one comma-separated keyword for the new issue type.');
      return;
    }
    try {
      const created = await api.adminCreateRouting({
        issueType: newIssueType.trim(),
        category: newCategory,
        keywords: kwList,
        departmentId: newDeptId,
      });
      setRules((prev) => [...prev, created]);
      setNewIssueType('');
      setNewKeywords('');
      setNotice(`Added new issue type "${created.issueType}" with keywords.`);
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
          <p>Map known issue types to active, verified campus departments or add a new issue type with keywords.</p>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}
      {notice && <div className="notice-message">{notice}</div>}

      <section className="detail-panel" style={{ marginBottom: '1.5rem' }}>
        <h3>Route known issue type</h3>
        <form onSubmit={updateSelectedFromTaxonomy} className="admin-inline-form">
          <Select
            value={selectedRuleId}
            onValueChange={(val) => {
              setSelectedRuleId(val);
              const found = rules.find((r) => r.id === val);
              if (found) setSelectedRuleDeptId(found.departmentId);
            }}
            placeholder="Select issue type"
            options={rules.map((r) => ({ value: r.id, label: `${r.issueType} (${r.category})` }))}
          />
          <Select
            value={selectedRuleDeptId}
            onValueChange={setSelectedRuleDeptId}
            placeholder="Active department"
            options={activeDepts.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Button type="submit" disabled={!selectedRuleId || !selectedRuleDeptId}>
            Save route
          </Button>
        </form>
      </section>

      <section className="detail-panel" style={{ marginBottom: '1.5rem' }}>
        <h3>Add new issue type</h3>
        <form onSubmit={createRule} className="admin-inline-form">
          <input
            required
            placeholder="Issue type (e.g. Library fine)"
            value={newIssueType}
            onChange={(e) => setNewIssueType(e.target.value)}
          />
          <Select
            value={newCategory}
            onValueChange={setNewCategory}
            options={['Scholarship', 'Finance', 'Examination', 'Technical', 'Student Administration', 'General inquiry'].map(
              (c) => ({ value: c, label: c })
            )}
          />
          <input
            required
            placeholder="Keywords (comma-separated, e.g. library fine, overdue book)"
            value={newKeywords}
            onChange={(e) => setNewKeywords(e.target.value)}
          />
          <Select
            value={newDeptId}
            onValueChange={setNewDeptId}
            placeholder="Active department"
            options={activeDepts.map((d) => ({ value: d.id, label: d.name }))}
          />
          <Button type="submit" disabled={!newIssueType.trim() || !newKeywords.trim() || !newDeptId}>
            <Plus size={15} /> Add issue type
          </Button>
        </form>
      </section>

      {busy ? (
        <LoadingState message="Loading routing rules…" />
      ) : (
        <section className="staff-list-panel">
          <div className="case-table-wrap">
            <table className="case-table">
              <thead>
                <tr>
                  <th>Issue type</th>
                  <th>Category</th>
                  <th>Keywords</th>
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
                    <td>{r.keywords.join(', ') || '—'}</td>
                    <td>
                      <Select
                        value={r.departmentId}
                        onValueChange={(val) => updateRule(r.id, val)}
                        options={activeDepts.map((d) => ({ value: d.id, label: d.name }))}
                      />
                    </td>
                    <td className="whitespace-nowrap">{formatDate(r.updatedAt)}</td>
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
