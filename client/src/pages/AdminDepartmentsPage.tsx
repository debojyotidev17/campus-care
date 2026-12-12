import { FormEvent, useEffect, useState } from 'react';
import { Building2, Check, LoaderCircle, Plus } from 'lucide-react';
import { api, Department } from '../lib/api';
import { Button } from '../components/ui';

export default function AdminDepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selected, setSelected] = useState<Department | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [form, setForm] = useState({
    id: '',
    name: '',
    description: '',
    email: '',
    phone: '',
    location: '',
    workingHours: '',
    requiredDocuments: '',
    nextSteps: '',
    active: true,
  });

  const load = async () => {
    setBusy(true);
    try {
      const list = await api.adminDepartments();
      setDepartments(list);
      if (!selected && list.length > 0 && !creating) {
        selectDept(list[0]);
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

  function selectDept(d: Department) {
    setCreating(false);
    setSelected(d);
    setNotice('');
    setError('');
    setForm({
      id: d.id,
      name: d.name,
      description: d.description,
      email: d.email,
      phone: d.phone,
      location: d.location,
      workingHours: d.workingHours,
      requiredDocuments: d.requiredDocuments.join(', '),
      nextSteps: d.nextSteps.join('\n'),
      active: d.active,
    });
  }

  function startCreate() {
    setCreating(true);
    setSelected(null);
    setNotice('');
    setError('');
    setForm({
      id: '',
      name: '',
      description: '',
      email: '',
      phone: '',
      location: '',
      workingHours: 'Mon–Fri, 9:00 AM–4:30 PM',
      requiredDocuments: 'Student ID',
      nextSteps: 'Submit your request with relevant details.',
      active: true,
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    const payload = {
      id: form.id,
      name: form.name,
      description: form.description,
      email: form.email,
      phone: form.phone,
      location: form.location,
      workingHours: form.workingHours,
      requiredDocuments: form.requiredDocuments
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      nextSteps: form.nextSteps
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      active: form.active,
    };
    try {
      const saved = creating
        ? await api.adminCreateDepartment(payload)
        : await api.adminUpdateDepartment(selected!.id, payload);
      setNotice(creating ? `Created ${saved.name}.` : `Saved changes to ${saved.name}.`);
      const list = await api.adminDepartments();
      setDepartments(list);
      selectDept(saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="page-width admin-page">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <Building2 size={14} /> ADMIN · DIRECTORY
          </div>
          <h1>Verified Campus Departments</h1>
          <p>Manage department contact details, hours, required documents, and active status.</p>
        </div>
        <Button onClick={startCreate}>
          <Plus size={16} /> Add department
        </Button>
      </div>

      {busy ? (
        <div className="loading-state">
          <LoaderCircle className="spin" /> Loading departments…
        </div>
      ) : (
        <div className="admin-split">
          <aside className="admin-list">
            {departments.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`admin-list-item ${selected?.id === d.id && !creating ? 'is-selected' : ''}`}
                onClick={() => selectDept(d)}
              >
                <div>
                  <strong>{d.name}</strong>
                  <span>{d.phone}</span>
                </div>
                <span className={`status-pill ${d.active ? 'status-resolved' : 'status-closed'}`}>
                  {d.active ? 'Verified' : 'Inactive'}
                </span>
              </button>
            ))}
          </aside>

          <section className="detail-panel admin-editor">
            <h3>{creating ? 'Create department' : `Edit ${selected?.name}`}</h3>
            {error && <div className="error-message">{error}</div>}
            {notice && (
              <div className="notice-message">
                <Check size={15} /> {notice}
              </div>
            )}
            <form onSubmit={save} className="admin-form">
              {creating && (
                <label className="field-label">
                  Department ID (slug)
                  <input
                    required
                    value={form.id}
                    onChange={(e) => setForm({ ...form, id: e.target.value })}
                    placeholder="e.g. housing"
                  />
                </label>
              )}
              <label className="field-label">
                Name
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="field-label">
                Description
                <textarea
                  required
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </label>
              <div className="admin-form-row">
                <label className="field-label">
                  Email
                  <input required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </label>
                <label className="field-label">
                  Phone
                  <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </label>
              </div>
              <div className="admin-form-row">
                <label className="field-label">
                  Location
                  <input
                    required
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                  />
                </label>
                <label className="field-label">
                  Working hours
                  <input
                    required
                    value={form.workingHours}
                    onChange={(e) => setForm({ ...form, workingHours: e.target.value })}
                  />
                </label>
              </div>
              <label className="field-label">
                Required documents (comma-separated)
                <input
                  value={form.requiredDocuments}
                  onChange={(e) => setForm({ ...form, requiredDocuments: e.target.value })}
                />
              </label>
              <label className="field-label">
                Next steps (one per line)
                <textarea value={form.nextSteps} onChange={(e) => setForm({ ...form, nextSteps: e.target.value })} />
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                <span>Active &amp; verified in student directory</span>
              </label>
              <Button type="submit" disabled={saving}>
                {saving ? <LoaderCircle size={15} className="spin" /> : 'Save department'}
              </Button>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
