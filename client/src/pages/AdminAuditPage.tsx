import { useEffect, useState } from 'react';
import { Activity, Cpu, LoaderCircle, ShieldCheck } from 'lucide-react';
import { api, AuditEntry, CaseRecord, formatDate } from '../lib/api';
import { StatusPill, UrgencyPill } from '../components/ui';

export default function AdminAuditPage() {
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [status, setStatus] = useState<any>(null);
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setBusy(true);
    Promise.all([api.adminAudit(), api.adminStatus(), api.adminCases()])
      .then(([a, s, c]) => {
        setAudit(a);
        setStatus(s);
        setCases(c);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  }, []);

  return (
    <main className="page-width admin-page">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <Activity size={14} /> ADMIN · AUDIT &amp; SYSTEM STATUS
          </div>
          <h1>Audit Log &amp; System Status</h1>
          <p>Monitor AI configuration, login activity, administrative changes, and read-only case overview.</p>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {busy ? (
        <div className="loading-state">
          <LoaderCircle className="spin" /> Loading audit log…
        </div>
      ) : (
        <>
          {status && (
            <div className="metric-grid" style={{ marginBottom: '1.5rem' }}>
              <article className="metric-card">
                <span className="metric-icon metric-total">
                  <Cpu size={17} />
                </span>
                <span className="metric-value" style={{ fontSize: '1.1rem' }}>
                  {status.aiMode}
                </span>
                <span className="metric-label">AI Mode ({status.aiModel})</span>
              </article>
              <article className="metric-card">
                <span className="metric-icon metric-new">
                  <ShieldCheck size={17} />
                </span>
                <span className="metric-value">
                  {status.activeDepartments} / {status.totalDepartments}
                </span>
                <span className="metric-label">Active departments</span>
              </article>
              <article className="metric-card">
                <span className="metric-icon metric-progress">
                  <Activity size={17} />
                </span>
                <span className="metric-value">{status.totalUsers}</span>
                <span className="metric-label">Seeded &amp; staff users</span>
              </article>
              <article className="metric-card">
                <span className="metric-icon metric-resolved">
                  <Activity size={17} />
                </span>
                <span className="metric-value">{status.totalCases}</span>
                <span className="metric-label">Total cases (read-only)</span>
              </article>
            </div>
          )}

          <section className="staff-list-panel" style={{ marginBottom: '1.5rem' }}>
            <div className="list-panel-header">
              <div>
                <div className="eyebrow">SECURITY &amp; ADMIN TRAIL</div>
                <h2>
                  Audit log <span>{audit.length}</span>
                </h2>
              </div>
            </div>
            <div className="case-table-wrap">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Role</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((entry) => (
                    <tr key={entry.id}>
                      <td>{formatDate(entry.createdAt)}</td>
                      <td>
                        <strong>{entry.action}</strong>
                      </td>
                      <td>{entry.role || '—'}</td>
                      <td>
                        {entry.entity} {entry.entityId ? `(${entry.entityId})` : ''}
                      </td>
                      <td>
                        <code>{JSON.stringify(entry.details)}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="staff-list-panel">
            <div className="list-panel-header">
              <div>
                <div className="eyebrow">READ-ONLY CASE OVERVIEW</div>
                <h2>
                  All cases <span>{cases.length}</span>
                </h2>
              </div>
            </div>
            <div className="case-table-wrap">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>Case ID</th>
                    <th>Student</th>
                    <th>Department</th>
                    <th>Priority</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.id}</strong>
                      </td>
                      <td>{c.studentId}</td>
                      <td>{c.department.name}</td>
                      <td>
                        <UrgencyPill urgency={c.urgency} />
                      </td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
