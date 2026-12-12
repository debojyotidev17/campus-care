import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Eye, Inbox } from 'lucide-react';
import { api, CaseRecord, Department, formatDate } from '../lib/api';
import { LoadingState, Select, StatusPill, UrgencyPill } from '../components/ui';

export default function AdminCasesPage() {
  const { id } = useParams();
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedCase, setSelectedCase] = useState<CaseRecord | null>(null);
  const [status, setStatus] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [urgency, setUrgency] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setBusy(true);
    setError('');
    if (id) {
      api
        .adminCase(id)
        .then((c) => setSelectedCase(c))
        .catch((e) => setError((e as Error).message))
        .finally(() => setBusy(false));
      return;
    }
    setSelectedCase(null);
    const qs = new URLSearchParams({
      ...(status ? { status } : {}),
      ...(departmentId ? { departmentId } : {}),
      ...(urgency ? { urgency } : {}),
    }).toString();
    Promise.all([api.adminCases(qs), api.adminDepartments()])
      .then(([c, d]) => {
        setCases(c);
        setDepartments(d);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  }, [id, status, departmentId, urgency]);

  if (busy) {
    return (
      <main className="page-width admin-page">
        <LoadingState message={id ? 'Loading case details…' : 'Loading cases…'} />
      </main>
    );
  }

  if (id) {
    if (!selectedCase) {
      return (
        <main className="page-width admin-page">
          <div className="error-message">{error || 'Case not found.'}</div>
          <Link to="/admin/cases" className="back-link">
            <ArrowLeft size={15} /> Back to all cases
          </Link>
        </main>
      );
    }

    return (
      <main className="page-width case-detail-page">
        <Link to="/admin/cases" className="back-link">
          <ArrowLeft size={15} /> Back to all cases
        </Link>
        <div className="case-detail-heading">
          <div>
            <div className="eyebrow">
              <Eye size={14} /> READ-ONLY CASE {selectedCase.id} · {formatDate(selectedCase.createdAt)}
            </div>
            <h1>{selectedCase.staffSummary || selectedCase.summary}</h1>
            <p>
              Student {selectedCase.studentId} · Assigned to {selectedCase.department.name}
            </p>
          </div>
          <div className="case-detail-badges">
            <StatusPill status={selectedCase.status} />
            <UrgencyPill urgency={selectedCase.urgency} />
          </div>
        </div>

        <div className="case-detail-main">
          <section className="detail-panel">
            <h3>Original description</h3>
            <div className="student-quote">“{selectedCase.description}”</div>
            <div className="detail-classification">
              <span>{selectedCase.category}</span>
              <span>{selectedCase.issueType}</span>
              <span>
                <UrgencyPill urgency={selectedCase.urgency} />
              </span>
            </div>
          </section>

          <section className="detail-panel">
            <h3>Messages ({selectedCase.messages.length})</h3>
            <div className="message-thread">
              {selectedCase.messages.map((m: any) => (
                <div key={m.id} className={`message-item message-${m.sender.toLowerCase()}`}>
                  <span className="message-avatar">{m.sender === 'Staff' ? 'T' : 'S'}</span>
                  <div>
                    <div className="message-meta">
                      <strong>{m.sender === 'Staff' ? 'Support team' : 'Student'}</strong>
                      <time>{formatDate(m.createdAt)}</time>
                    </div>
                    <p>{m.message}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="detail-panel">
            <h3>Timeline ({selectedCase.events.length})</h3>
            <div className="activity-timeline">
              {selectedCase.events.map((ev: any, i: number) => (
                <div className="timeline-event" key={ev.id || i}>
                  <span className={`timeline-dot event-${ev.eventType}`} />
                  <div>
                    <strong>{ev.description}</strong>
                    <time>{formatDate(ev.createdAt)}</time>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="page-width admin-page">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <Eye size={14} /> ADMIN · READ-ONLY CASES
          </div>
          <h1>All Support Cases</h1>
          <p>Read-only oversight of all campus requests. Admins cannot modify case status or post comments.</p>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      <section className="staff-list-panel">
        <div className="list-panel-header">
          <div>
            <div className="eyebrow">CASE DIRECTORY</div>
            <h2>
              Cases <span>{cases.length}</span>
            </h2>
          </div>
          <div className="list-filters">
            <Select
              value={departmentId}
              onValueChange={setDepartmentId}
              placeholder="All departments"
              options={[{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: d.id, label: d.name }))]}
            />
            <Select
              value={status}
              onValueChange={setStatus}
              placeholder="All statuses"
              options={[
                { value: '', label: 'All statuses' },
                ...['New', 'In Progress', 'Waiting for Student', 'Resolved', 'Closed'].map((s) => ({
                  value: s,
                  label: s,
                })),
              ]}
            />
            <Select
              value={urgency}
              onValueChange={setUrgency}
              placeholder="All priorities"
              options={[
                { value: '', label: 'All priorities' },
                ...['High', 'Medium', 'Low'].map((s) => ({ value: s, label: `${s} priority` })),
              ]}
            />
          </div>
        </div>

        {cases.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">
              <Inbox size={23} />
            </span>
            <h3>No cases match these filters.</h3>
          </div>
        ) : (
          <div className="case-table-wrap">
            <table className="case-table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th className="whitespace-nowrap">Student</th>
                  <th>Department</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th>
                    <span className="sr-only">View</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link className="case-link" to={`/admin/cases/${c.id}`}>
                        <span>{c.id}</span>
                        <strong>{c.staffSummary || c.summary}</strong>
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">{c.studentId}</td>
                    <td>{c.department.name}</td>
                    <td>
                      <UrgencyPill urgency={c.urgency} />
                    </td>
                    <td>
                      <StatusPill status={c.status} />
                    </td>
                    <td className="whitespace-nowrap">{formatDate(c.updatedAt)}</td>
                    <td>
                      <Link className="row-open" to={`/admin/cases/${c.id}`} aria-label={`Inspect ${c.id}`}>
                        <ArrowUpRight size={16} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
