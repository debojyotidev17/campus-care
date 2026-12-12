import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, FileText, LoaderCircle, MessageSquareText, RefreshCw, Search, Send, ShieldCheck } from 'lucide-react';
import { api, CaseRecord, formatDate } from '../lib/api';
import { Button, LoadingState, StatusPill, UrgencyPill } from '../components/ui';

export default function TrackPage() {
  const { id: routeId } = useParams();
  const [params] = useSearchParams();
  const initialId = routeId || params.get('id') || '';
  const [id, setId] = useState(initialId);
  const [record, setRecord] = useState<CaseRecord | null>(null);
  const [myCases, setMyCases] = useState<CaseRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const loadList = async () => {
    setLoadingList(true);
    try {
      setMyCases(await api.myCases());
    } catch {
      setMyCases([]);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    const target = routeId || params.get('id') || '';
    if (target) {
      setId(target);
      load(target);
    } else {
      setRecord(null);
    }
  }, [routeId, params]);

  async function load(caseId = id) {
    if (!caseId.trim()) return;
    setLoading(true);
    setError('');
    try {
      const result = await api.getCase(caseId.trim());
      setRecord(result);
      setId(result.id);
    } catch (err) {
      setRecord(null);
      setError(err instanceof Error ? err.message : 'Could not load this request.');
    } finally {
      setLoading(false);
    }
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    await load();
  }

  async function sendUpdate(e: FormEvent) {
    e.preventDefault();
    if (!record || !message.trim() || sending) return;
    setSending(true);
    setError('');
    const key = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    try {
      const result = await api.addMessage(record.id, message.trim(), key);
      setRecord(result);
      setMessage('');
      loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your update.');
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="page-width track-page">
      <div className="eyebrow">
        <FileText size={14} /> MY SUPPORT REQUESTS
      </div>
      <h1>
        Keep your requests
        <br />
        <em>in view.</em>
      </h1>
      <p className="page-lede">Select one of your requests below or look up a request by its Case ID.</p>

      <form className="track-search" onSubmit={search}>
        <label className="sr-only" htmlFor="case-id">
          Case ID
        </label>
        <Search size={18} />
        <input
          id="case-id"
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="For example, CC-1025"
        />
        <Button type="submit" disabled={loading || !id.trim()}>
          {loading ? <LoaderCircle size={16} className="spin" /> : 'Find request'}
        </Button>
      </form>

      {error && (
        <div className="error-message track-error" role="alert">
          {error}
        </div>
      )}

      {!record && (
        <section className="my-cases-panel">
          <div className="panel-title">
            <div>
              <h3>Your submitted requests ({myCases.length})</h3>
              <p>Only requests created under your student account are shown here.</p>
            </div>
            <Button asChild size="sm">
              <Link to="/student/new">
                New request <ArrowRight size={14} />
              </Link>
            </Button>
          </div>
          {loadingList ? (
            <LoadingState message="Loading your requests…" />
          ) : myCases.length === 0 ? (
            <div className="empty-state">
              <h3>No requests yet.</h3>
              <p>Start a new support request to get connected with a campus team.</p>
            </div>
          ) : (
            <div className="case-table-wrap">
              <table className="case-table">
                <thead>
                  <tr>
                    <th>Request</th>
                    <th>Team</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Updated</th>
                    <th>
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {myCases.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link className="case-link" to={`/student/cases/${c.id}`}>
                          <span>{c.id}</span>
                          <strong>{c.studentSummary || c.summary}</strong>
                        </Link>
                      </td>
                      <td>{c.department.name}</td>
                      <td>
                        <UrgencyPill urgency={c.urgency} />
                      </td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                      <td>{formatDate(c.updatedAt)}</td>
                      <td>
                        <Link className="row-open" to={`/student/cases/${c.id}`} aria-label={`Open ${c.id}`}>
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
      )}

      {record && (
        <section className="tracking-board">
          <div className="tracking-head">
            <div>
              <span className="case-kicker">CASE {record.id}</span>
              <h2>{record.studentSummary || record.summary}</h2>
              <span className="created-at">Created {formatDate(record.createdAt)}</span>
            </div>
            <StatusPill status={record.status} />
          </div>
          <div className="tracking-summary">
            <div>
              <span>Assigned team</span>
              <strong>{record.department.name}</strong>
              <small>{record.department.email}</small>
            </div>
            <div>
              <span>Initial priority</span>
              <UrgencyPill urgency={record.urgency} />
            </div>
            <div>
              <span>Issue category</span>
              <strong>
                {record.category} <small>/ {record.issueType}</small>
              </strong>
            </div>
          </div>

          {record.qa && record.qa.length > 0 && (
            <div className="qa-section">
              <h3>Details you provided</h3>
              <ul>
                {record.qa.map((item, idx) => (
                  <li key={idx}>
                    <strong>{item.question}</strong> {item.answer}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="tracking-columns">
            <div className="timeline-panel">
              <div className="panel-title">
                <span className="panel-icon">
                  <RefreshCw size={15} />
                </span>
                <div>
                  <h3>Request activity &amp; updates</h3>
                  <p>See every status change, staff comment, and student update.</p>
                </div>
              </div>
              <div className="activity-timeline">
                {record.events.map((event: any, i) => (
                  <div className="timeline-event" key={event.id || i}>
                    <span className={`timeline-dot event-${event.eventType}`} />
                    <div>
                      <strong>{event.description}</strong>
                      <time>{formatDate(event.createdAt)}</time>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="update-panel">
              <div className="panel-title">
                <span className="panel-icon">
                  <MessageSquareText size={15} />
                </span>
                <div>
                  <h3>Add an update</h3>
                  <p>Share a new detail with the support team.</p>
                </div>
              </div>
              {record.status === 'Closed' ? (
                <div className="waiting-banner">
                  <MessageSquareText size={17} />
                  <div>
                    <strong>This request is closed.</strong>
                    <span>Please start a new request if you need additional help.</span>
                  </div>
                </div>
              ) : (
                <form onSubmit={sendUpdate}>
                  <label className="sr-only" htmlFor="case-update">
                    New information
                  </label>
                  <textarea
                    id="case-update"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Add information that may help the team…"
                    maxLength={2000}
                  />
                  <div className="update-guidance">
                    <ShieldCheck size={14} /> New details may change which team is best suited to help.
                  </div>
                  <Button type="submit" disabled={sending || message.trim().length < 2}>
                    {sending ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : (
                      <>
                        Send update <Send size={14} />
                      </>
                    )}
                  </Button>
                </form>
              )}
              <div className="contact-card">
                <strong>Need to contact the team directly?</strong>
                <a href={`mailto:${record.department.email}`}>
                  {record.department.email} <ArrowRight size={13} />
                </a>
                <span>{record.department.phone}</span>
              </div>
            </div>
          </div>
          {record.status === 'Waiting for Student' && (
            <div className="waiting-banner">
              <MessageSquareText size={17} />
              <div>
                <strong>The team needs a little more information.</strong>
                <span>Add an update above and your request will return to In Progress.</span>
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
