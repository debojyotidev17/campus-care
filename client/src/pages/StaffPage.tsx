import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BriefcaseBusiness, CheckCircle2, Clock3, FileCheck2, Inbox, Lock, MessageCircleQuestion, Search } from 'lucide-react';
import { api, CaseRecord } from '../lib/api';
import { useAuth } from '../lib/auth';
import { LoadingState, Select, StatusPill, UrgencyPill } from '../components/ui';

function getGreeting(name?: string | null): string {
  const hour = new Date().getHours();
  const timeWord = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = name?.split(' ')[0] || 'team';
  return `${timeWord}, ${first}.`;
}

export default function StaffPage() {
  const { user, department } = useAuth();
  const [status, setStatus] = useState('');
  const [urgency, setUrgency] = useState('');
  const [query, setQuery] = useState('');
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [dashboard, setDashboard] = useState<any>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setBusy(true);
    Promise.all([
      api.dashboard(),
      api.staffCases(new URLSearchParams({ ...(status ? { status } : {}), ...(urgency ? { urgency } : {}) }).toString()),
    ])
      .then(([d, c]) => {
        setDashboard(d);
        setCases(c);
        setError('');
      })
      .catch((e) => setError(e.message || 'Could not load staff dashboard.'))
      .finally(() => setBusy(false));
  }, [status, urgency]);

  const visible = useMemo(
    () =>
      cases.filter((c) =>
        `${c.id} ${c.staffSummary || c.summary} ${c.studentId} ${c.department.name}`
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [cases, query]
  );

  return (
    <main className="staff-page page-width">
      <div className="staff-welcome">
        <div>
          <div className="eyebrow">
            <BriefcaseBusiness size={14} /> {department?.name || 'STAFF WORKSPACE'}
          </div>
          <h1>{getGreeting(user?.name)}</h1>
          <p>
            Viewing requests assigned to <strong>{department?.name || 'your department'}</strong>.
          </p>
        </div>
        <span className="workspace-mark">
          <Inbox size={21} />
        </span>
      </div>

      <div className="metric-grid metric-grid-6">
        {[
          { label: 'All requests', value: dashboard?.total ?? '—', icon: Inbox, kind: 'total' },
          { label: 'New', value: dashboard?.new ?? '—', icon: FileCheck2, kind: 'new' },
          { label: 'In progress', value: dashboard?.inProgress ?? '—', icon: Clock3, kind: 'progress' },
          { label: 'Waiting for Student', value: dashboard?.waiting ?? '—', icon: MessageCircleQuestion, kind: 'waiting' },
          { label: 'Resolved', value: dashboard?.resolved ?? '—', icon: CheckCircle2, kind: 'resolved' },
          { label: 'Closed', value: dashboard?.closed ?? '—', icon: Lock, kind: 'closed' },
        ].map((m) => (
          <article key={m.kind} className="metric-card">
            <span className={`metric-icon metric-${m.kind}`}>
              <m.icon size={17} />
            </span>
            <span className="metric-value">{m.value}</span>
            <span className="metric-label">{m.label}</span>
          </article>
        ))}
      </div>

      <section className="staff-list-panel">
        <div className="list-panel-header">
          <div>
            <div className="eyebrow">THE REQUEST QUEUE</div>
            <h2>
              Department requests <span>{visible.length}</span>
            </h2>
          </div>
          <div className="list-filters">
            <label className="staff-search">
              <Search size={15} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search requests" />
            </label>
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

        {busy ? (
          <LoadingState message="Loading the request queue…" />
        ) : error ? (
          <div className="error-message">{error}</div>
        ) : visible.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">
              <Inbox size={23} />
            </span>
            <h3>No requests match this view.</h3>
            <p>Try clearing a filter to see all department requests.</p>
          </div>
        ) : (
          <div className="case-table-wrap">
            <table className="case-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th className="whitespace-nowrap">Student</th>
                  <th>Priority</th>
                  <th>Assigned team</th>
                  <th>Status</th>
                  <th>Received</th>
                  <th>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false} mode="popLayout">
                  {visible.map((c) => (
                    <motion.tr
                      layout
                      key={c.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: 0.18 } }}
                      exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
                    >
                      <td>
                        <Link className="case-link" to={`/staff/cases/${c.id}`}>
                          <span>{c.id}</span>
                          <strong>{c.staffSummary || c.summary}</strong>
                        </Link>
                      </td>
                      <td className="whitespace-nowrap student-id-cell">{c.studentId}</td>
                      <td>
                        <UrgencyPill urgency={c.urgency} />
                      </td>
                      <td>{c.department.name}</td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                      <td className="whitespace-nowrap">
                        {new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(c.createdAt))}
                      </td>
                      <td>
                        <Link className="row-open" to={`/staff/cases/${c.id}`} aria-label={`Open ${c.id}`}>
                          <ArrowUpRight size={16} />
                        </Link>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="staff-footnote">
        Student information in this prototype is simulated. Scoped to {department?.name || 'your department'}.
      </p>
    </main>
  );
}
