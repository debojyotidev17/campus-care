import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Cpu, ShieldCheck } from 'lucide-react';
import { api, AuditEntry, formatDate } from '../lib/api';
import { Button, LoadingState, Select } from '../components/ui';

const ACTION_LABELS: Record<string, string> = {
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  logout: 'Signed out',
  department_created: 'Department created',
  department_updated: 'Department updated',
  department_deactivated: 'Department deactivated',
  routing_created: 'Routing rule added',
  routing_updated: 'Routing rule updated',
  staff_created: 'Staff account created',
  staff_disabled: 'Account disabled',
  staff_enabled: 'Account enabled',
  staff_department_changed: 'Staff department changed',
  user_updated: 'User updated',
  case_status_changed: 'Case status changed',
  case_info_requested: 'Information requested',
  case_comment: 'Staff comment added',
  case_student_update: 'Student update added',
  case_reassigned: 'Case reassigned',
  case_reassessed: 'Case reassessed',
};

function formatAuditDetails(entry: AuditEntry): string {
  const d = entry.details || {};
  if (entry.action === 'login') return `Signed in (${d.email || entry.entityId || ''})`;
  if (entry.action === 'login_failed') return `Rejected sign-in for ${d.email || entry.entityId || 'unknown'} (${d.reason || 'invalid'})`;
  if (entry.action === 'department_updated' && d.changes) {
    const parts = Object.entries(d.changes).map(([k, v]: [string, any]) => `${k}: ${v.before} -> ${v.after}`);
    return parts.length ? `${d.department}: ${parts.join('; ')}` : `Updated ${d.department || entry.entityId}`;
  }
  if (entry.action === 'routing_updated' && d.before && d.after) {
    return `${d.issueType}: ${d.before.departmentId} -> ${d.after.departmentId}`;
  }
  if (entry.action === 'routing_created') {
    return `${d.issueType} (${d.category}) -> ${d.departmentId}`;
  }
  if (d.before && d.after) {
    const target = d.targetName ? `${d.targetName}: ` : '';
    const changes: string[] = [];
    if (d.before.departmentId !== d.after.departmentId) changes.push(`department ${d.before.departmentId || 'none'} -> ${d.after.departmentId}`);
    if (d.before.active !== d.after.active) changes.push(`active ${d.before.active} -> ${d.after.active}`);
    return `${target}${changes.join(', ') || 'updated'}`;
  }
  if (d.from && d.to) return `Status: ${d.from} -> ${d.to}`;
  if (d.fromDepartment && d.toDepartment) {
    return `${d.fromDepartment} -> ${d.toDepartment}${d.reason ? ` (${d.reason})` : ''}`;
  }
  if (d.message) return `"${d.message}"`;
  if (d.name && d.email) return `${d.name} (${d.email})`;
  return Object.entries(d)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(', ') || '—';
}

export default function AdminAuditPage() {
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [actionFilter, setActionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [status, setStatus] = useState<any>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setBusy(true);
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      ...(actionFilter ? { action: actionFilter } : {}),
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
    }).toString();
    Promise.all([api.adminAudit(qs), api.adminStatus()])
      .then(([a, s]) => {
        setAudit(a.items);
        setTotal(a.total);
        setStatus(s);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  }, [page, actionFilter, roleFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const aiStatus = status?.aiStatus;
  const aiLabel = aiStatus?.online
    ? `AI online (${aiStatus.model})`
    : `Offline fallback (${aiStatus?.reason || 'No API key'})`;

  return (
    <main className="page-width admin-page">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <Activity size={14} /> ADMIN · AUDIT &amp; SYSTEM STATUS
          </div>
          <h1>Audit Log &amp; System Status</h1>
          <p>Monitor AI status, authentication activity, administrative changes, and case events.</p>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {busy && !status ? (
        <LoadingState message="Loading audit log…" />
      ) : (
        <>
          {status && (
            <div className="metric-grid" style={{ marginBottom: '1.5rem' }}>
              <article className="metric-card">
                <span className="metric-icon metric-total">
                  <Cpu size={17} />
                </span>
                <span className="metric-value" style={{ fontSize: '15px', lineHeight: 1.3 }}>
                  {aiLabel}
                </span>
                <span className="metric-label">AI status</span>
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
                <span className="metric-label">Users</span>
              </article>
              <Link to="/admin/cases" className="metric-card metric-card-link">
                <span className="metric-icon metric-resolved">
                  <Activity size={17} />
                </span>
                <span className="metric-value">{status.totalCases}</span>
                <span className="metric-label">Total cases (view all →)</span>
              </Link>
            </div>
          )}

          <section className="staff-list-panel">
            <div className="list-panel-header">
              <div>
                <div className="eyebrow">SECURITY &amp; ADMIN TRAIL</div>
                <h2>
                  Audit log <span>{total}</span>
                </h2>
              </div>
              <div className="list-filters">
                <Select
                  value={actionFilter}
                  onValueChange={(v) => {
                    setActionFilter(v);
                    setPage(1);
                  }}
                  placeholder="All actions"
                  options={[
                    { value: '', label: 'All actions' },
                    ...Object.entries(ACTION_LABELS).map(([k, v]) => ({ value: k, label: v })),
                  ]}
                />
                <Select
                  value={roleFilter}
                  onValueChange={(v) => {
                    setRoleFilter(v);
                    setPage(1);
                  }}
                  placeholder="All roles"
                  options={[
                    { value: '', label: 'All roles' },
                    { value: 'student', label: 'Student' },
                    { value: 'staff', label: 'Staff' },
                    { value: 'admin', label: 'Admin' },
                  ]}
                />
                <input
                  type="date"
                  aria-label="From date"
                  className="audit-date-input"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                />
                <input
                  type="date"
                  aria-label="To date"
                  className="audit-date-input"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
            </div>

            {busy ? (
              <LoadingState message="Loading audit entries…" />
            ) : (
              <div className="case-table-wrap">
                <table className="case-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>User</th>
                      <th>Role</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map((entry) => (
                      <tr key={entry.id}>
                        <td className="whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                        <td>
                          <strong>{entry.userName || 'Anonymous / Unknown'}</strong>
                        </td>
                        <td>{entry.role || '—'}</td>
                        <td>{ACTION_LABELS[entry.action] || entry.action}</td>
                        <td>
                          {entry.entity} {entry.entityId ? `· ${entry.entityId}` : ''}
                        </td>
                        <td>{formatAuditDetails(entry)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="audit-pagination">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="audit-page-btns">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
