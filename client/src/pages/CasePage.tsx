import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, LoaderCircle, MessageSquareText, Send, UserRound } from 'lucide-react';
import { api, CaseRecord, Department, formatDate } from '../lib/api';
import { Button, LoadingState, Select, StatusPill, UrgencyPill } from '../components/ui';

const VALID_TRANSITIONS: Record<string, string[]> = {
  New: ['New', 'In Progress', 'Waiting for Student', 'Resolved'],
  'In Progress': ['In Progress', 'Waiting for Student', 'Resolved'],
  'Waiting for Student': ['Waiting for Student', 'In Progress'],
  Resolved: ['Resolved', 'Closed', 'In Progress'],
  Closed: ['Closed'],
};

export default function CasePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [record, setRecord] = useState<CaseRecord | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [status, setStatus] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    setBusy(true);
    Promise.all([api.getCase(id), api.departments()])
      .then(([c, d]) => {
        setRecord(c);
        setStatus(c.status);
        setDepartmentId(c.departmentId);
        setDepartments(d);
      })
      .catch((e) => setError(e.message || 'Could not load request.'))
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    load();
  }, [id]);

  async function saveStatus() {
    if (!record || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateCase(record.id, { status });
      setRecord(updated);
      setStatus(updated.status);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function reassign() {
    if (!record || departmentId === record.departmentId || saving) return;
    if (reason.trim().length < 3) {
      setError('Please provide a reassignment reason (at least 3 characters).');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.reassign(record.id, departmentId, reason.trim());
      navigate('/staff/dashboard', { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function addComment(e: FormEvent) {
    e.preventDefault();
    if (!record || !comment.trim() || saving) return;
    setSaving(true);
    setError('');
    const key = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    try {
      const updated = await api.addMessage(record.id, comment.trim(), key);
      setRecord(updated);
      setComment('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function requestInfo() {
    if (!record || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateCase(record.id, { status: 'Waiting for Student' });
      setRecord(updated);
      setStatus(updated.status);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (busy) {
    return (
      <main className="page-width">
        <LoadingState message="Loading case…" />
      </main>
    );
  }
  if (!record) {
    return (
      <main className="page-width form-page">
        <div className="error-message">{error || 'Case not found.'}</div>
        <Link to="/staff/dashboard" className="back-link">
          <ArrowLeft size={15} /> Return to queue
        </Link>
      </main>
    );
  }

  const allowedStatuses = VALID_TRANSITIONS[record.status] || [record.status];
  const pendingDept = departments.find((d) => d.id === departmentId);
  const canRequestInfo = VALID_TRANSITIONS[record.status]?.includes('Waiting for Student');

  return (
    <main className="page-width case-detail-page">
      <Link to="/staff/dashboard" className="back-link">
        <ArrowLeft size={15} /> Back to request queue
      </Link>
      <div className="case-detail-heading">
        <div>
          <div className="eyebrow">
            CASE {record.id} <span className="eyebrow-divider" /> RECEIVED {formatDate(record.createdAt)}
          </div>
          <h1>{record.staffSummary || record.summary}</h1>
          <p>Submitted by {record.studentId}</p>
        </div>
        <div className="case-detail-badges">
          <StatusPill status={record.status} />
          <UrgencyPill urgency={record.urgency} />
        </div>
      </div>
      {error && <div className="error-message">{error}</div>}
      <div className="case-detail-grid">
        <div className="case-detail-main">
          <section className="detail-panel">
            <div className="panel-title">
              <span className="panel-icon">
                <MessageSquareText size={15} />
              </span>
              <div>
                <h3>Student’s description</h3>
                <p>Original request, shared by the student.</p>
              </div>
            </div>
            <div className="student-quote">“{record.description}”</div>
            <div className="detail-classification">
              <span>{record.category}</span>
              <span>{record.issueType}</span>
              <span>
                <UrgencyPill urgency={record.urgency} />
              </span>
            </div>
          </section>

          <section className="detail-panel">
            <div className="panel-title">
              <span className="panel-icon">
                <UserRound size={15} />
              </span>
              <div>
                <h3>Student and team updates</h3>
                <p>Messages shared about this request.</p>
              </div>
            </div>
            <div className="message-thread">
              {record.messages.map((m: any) => (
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
            <form className="comment-form" onSubmit={addComment}>
              <label className="sr-only" htmlFor="staff-comment">
                Add a staff note
              </label>
              <textarea
                id="staff-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Write a helpful update for the student…"
                maxLength={2000}
              />
              <Button type="submit" disabled={saving || comment.trim().length < 2}>
                {saving ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <>
                    Add update <Send size={14} />
                  </>
                )}
              </Button>
            </form>
            {canRequestInfo && (
              <button className="request-info-action" onClick={requestInfo} disabled={saving}>
                <MessageSquareText size={15} /> Request more information from student
              </button>
            )}
          </section>

          <section className="detail-panel">
            <div className="panel-title">
              <span className="panel-icon">
                <Check size={15} />
              </span>
              <div>
                <h3>Activity history</h3>
                <p>Assignment, status, and message events.</p>
              </div>
            </div>
            <div className="activity-timeline">
              {record.events.map((ev: any, i) => (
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

        <aside className="case-action-panel">
          <div className="eyebrow">CASE CONTROLS</div>
          <h3>Move this request forward.</h3>
          <p>Changes are recorded in the request activity.</p>
          <label className="field-label">
            Status
            <Select
              value={status}
              onValueChange={setStatus}
              options={allowedStatuses.map((s) => ({ value: s, label: s }))}
            />
          </label>
          <Button variant="secondary" onClick={saveStatus} disabled={saving || status === record.status}>
            Save status
          </Button>
          <div className="control-separator" />
          <label className="field-label">
            Assigned team
            <Select
              value={departmentId}
              onValueChange={setDepartmentId}
              options={departments.map((d) => ({ value: d.id, label: d.name }))}
            />
          </label>
          {departmentId !== record.departmentId && pendingDept && (
            <p className="reassign-pending-note">Will move to {pendingDept.name} after you confirm.</p>
          )}
          <label className="field-label">
            Reassignment reason (required)
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this team should own it"
            />
          </label>
          <Button
            onClick={reassign}
            disabled={saving || departmentId === record.departmentId || reason.trim().length < 3}
          >
            Reassign request
          </Button>
          <div className="department-contact">
            <strong>{record.department.name}</strong>
            <span>{record.department.email}</span>
            <span>{record.department.phone}</span>
          </div>
          <p className="staff-safety-note">
            Reassigning resets status to New and moves this case out of your department queue immediately.
          </p>
        </aside>
      </div>
    </main>
  );
}
