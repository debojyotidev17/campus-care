import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, CircleHelp, LoaderCircle, LockKeyhole, MessageSquareText, Sparkles } from 'lucide-react';
import { api, Triage } from '../lib/api';
import { Button, UrgencyPill } from '../components/ui';

const examples = [
  'My scholarship hasn’t been credited and my fee deadline is close.',
  'I was charged for fees but the payment still shows as unpaid.',
  'My hall ticket is missing from the exam portal.',
  'I can’t log in to my student portal.',
];
const steps = ['Describe', 'A few details', 'Review route'];

export default function RequestPage() {
  const [step, setStep] = useState(0);
  const [description, setDescription] = useState('');
  const [triage, setTriage] = useState<Triage | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [caseId, setCaseId] = useState('');

  const analyze = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const a = await api.analyze(description);
      const evaluated = await api.evaluate(description, [], a.triage as Partial<Triage>);
      setTriage(evaluated);
      setAnswers(evaluated.questions.map(() => ''));
      setStep(evaluated.questions.length ? 1 : 2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not understand this request. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const continueToReview = async () => {
    setBusy(true);
    setError('');
    try {
      const evaluated = await api.evaluate(description, answers, triage || {});
      setTriage(evaluated);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete triage.');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!triage) return;
    setBusy(true);
    setError('');
    try {
      const qaPairs = triage.questions
        .map((q, i) => ({ question: q, answer: (answers[i] || '').trim() }))
        .filter((item) => item.answer.length > 0);
      const created = await api.createCase({
        description,
        summary: triage.studentSummary || triage.summary,
        category: triage.category,
        issueType: triage.issueType,
        urgency: triage.urgency,
        missingInfo: triage.missingInfo,
        answers: qaPairs,
        note: note.trim() || undefined,
      });
      setCaseId(created.id);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create request.');
    } finally {
      setBusy(false);
    }
  };

  const startOver = () => {
    setStep(0);
    setDescription('');
    setTriage(null);
    setAnswers([]);
    setNote('');
    setCaseId('');
  };

  return (
    <main className={`page-width form-page ${step === 0 ? 'form-page-initial' : ''}`}>
      <div className="request-top">
        <Link to="/" className="back-link">
          <ArrowLeft size={16} /> Back to home
        </Link>
        <span>
          <LockKeyhole size={13} /> Private until you choose to share
        </span>
      </div>
      <div className="form-layout">
        <div className="form-main">
          <div className="form-progress">
            {steps.map((s, i) => (
              <motion.div
                layout
                className={`progress-step ${i <= step && step < 3 ? 'is-active' : ''} ${i < step ? 'is-done' : ''}`}
                key={s}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              >
                <motion.span layout>{i < step ? <Check size={13} /> : i + 1}</motion.span>
                {s}
              </motion.div>
            ))}
          </div>

          {step === 0 && (
            <motion.section key="describe" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="request-card">
              <div className="eyebrow">
                <MessageSquareText size={14} /> LET’S GET YOU TO THE RIGHT TEAM
              </div>
              <h1>What do you need help with?</h1>
              <p className="form-intro">Share it in your own words. A sentence or two is enough to get started.</p>
              <form onSubmit={analyze}>
                <label className="sr-only" htmlFor="description">
                  Describe what you need help with
                </label>
                <textarea
                  id="description"
                  className="issue-textarea"
                  minLength={8}
                  maxLength={2000}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="For example, my scholarship payment hasn’t arrived and I have a fee deadline next week…"
                />
                <div className="textarea-meta">
                  <span>Only share details you’re comfortable providing.</span>
                  <span>{description.length}/2,000</span>
                </div>
                <label className="initial-examples">
                  Try an example
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setDescription(e.target.value);
                    }}
                  >
                    <option value="">Choose an example (optional)</option>
                    {examples.map((ex) => (
                      <option key={ex} value={ex}>
                        {ex}
                      </option>
                    ))}
                  </select>
                </label>
                {error && (
                  <div className="error-message" role="alert">
                    {error}
                  </div>
                )}
                <Button type="submit" size="lg" disabled={busy || description.trim().length < 8}>
                  {busy ? (
                    <>
                      <LoaderCircle className="spin" size={17} /> Looking into this
                    </>
                  ) : (
                    <>
                      Help me find support <ArrowRight size={17} />
                    </>
                  )}
                </Button>
                <a className="initial-help" href="mailto:studenthelp@northstar.edu">
                  Contact student help <ArrowRight size={13} />
                </a>
              </form>
            </motion.section>
          )}

          {step === 1 && triage && (
            <motion.section key="details" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="request-card">
              <button className="back-link inline-back" onClick={() => setStep(0)}>
                <ArrowLeft size={15} /> Edit your description
              </button>
              <div className="eyebrow">
                <Sparkles size={14} /> A COUPLE OF DETAILS
              </div>
              <h1>Let’s make your request clearer.</h1>
              <p className="form-intro">A little more context helps the right team pick this up faster.</p>
              <div className="ai-insight">
                <div className="ai-insight-icon">
                  <Sparkles size={17} />
                </div>
                <div>
                  <strong>Here’s what I understood</strong>
                  <p>{triage.studentSummary || triage.summary}</p>
                  <span className="category-tag">
                    AI suggested · {triage.category} · {triage.issueType}
                  </span>
                </div>
              </div>
              <div className="question-list">
                {(triage.questions.length ? triage.questions : triage.missingInfo.map((info) => `Could you share ${info.toLowerCase()}?`)).map(
                  (q, i) => (
                    <label key={`${q}-${i}`} className="field-label">
                      {q}
                      <input
                        value={answers[i] || ''}
                        onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
                        placeholder="Your answer (optional)"
                      />
                    </label>
                  )
                )}
              </div>
              <p className="optional-note">
                <CircleHelp size={14} /> You can leave a question blank and add the details later.
              </p>
              {error && (
                <div className="error-message" role="alert">
                  {error}
                </div>
              )}
              <Button size="lg" onClick={continueToReview} disabled={busy}>
                {busy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <>
                    Continue <ArrowRight size={17} />
                  </>
                )}
              </Button>
            </motion.section>
          )}

          {step === 2 && triage && (
            <motion.section key="review" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="request-card">
              <button className="back-link inline-back" onClick={() => setStep(triage.questions.length ? 1 : 0)}>
                <ArrowLeft size={15} /> Go back
              </button>
              <div className="eyebrow">
                <CheckCircle2 size={14} /> YOUR RECOMMENDED ROUTE
              </div>
              <h1>Does this look like the right next step?</h1>
              <p className="form-intro">Your request hasn’t been shared yet. Review the recommended team and summary before you send it.</p>
              <div className="recommendation-card">
                <div className="recommendation-top">
                  <div className="department-icon">{triage.department.name.slice(0, 1)}</div>
                  <div className="department-info">
                    <span>VERIFIED CAMPUS DIRECTORY</span>
                    <strong>{triage.department.name}</strong>
                    <small>{triage.reason}</small>
                  </div>
                </div>
                <div className="recommendation-meta">
                  <span>{triage.department.location}</span>
                  <span>{triage.department.workingHours}</span>
                  <span>{triage.department.phone}</span>
                </div>
              </div>
              <div className="field-label">
                Summary for your request
                <textarea
                  className="summary-textarea"
                  value={triage.studentSummary || triage.summary}
                  onChange={(e) => setTriage({ ...triage, studentSummary: e.target.value, summary: e.target.value })}
                />
              </div>
              <label className="field-label">
                Anything we got wrong? (optional)
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add a clarification if anything looks off"
                />
              </label>
              <div className="triage-facts">
                <span>
                  <strong>Issue</strong> {triage.category} / {triage.issueType}
                </span>
                <span>
                  <strong>Initial priority</strong> <UrgencyPill urgency={triage.urgency} />
                </span>
              </div>
              <p className="ai-disclaimer">
                This is an initial support indicator, not a promise of response time. CampusCare doesn’t make eligibility decisions.
              </p>
              {error && (
                <div className="error-message" role="alert">
                  {error}
                </div>
              )}
              <Button size="lg" onClick={submit} disabled={busy}>
                {busy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <>
                    Confirm and create request <ArrowRight size={17} />
                  </>
                )}
              </Button>
              <p className="consent-note">
                <LockKeyhole size={14} /> Selecting confirm shares your description and approved summary with the team.
              </p>
            </motion.section>
          )}

          {step === 3 && (
            <motion.section key="created" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="request-card success-card">
              <div className="success-check">
                <Check size={26} />
              </div>
              <div className="eyebrow">REQUEST CREATED</div>
              <h1>You’re on your way.</h1>
              <p className="form-intro">
                Your request is in the <strong>{triage?.department.name}</strong> queue. Keep this case ID to check for updates.
              </p>
              <div className="case-id-block">
                <span>YOUR CASE ID</span>
                <strong>{caseId}</strong>
                <button onClick={() => navigator.clipboard?.writeText(caseId)}>Copy ID</button>
              </div>
              <div className="success-next">
                <strong>What happens next?</strong>
                <p>The team will review your request. You can add information or follow its status anytime.</p>
              </div>
              <div className="success-actions">
                <Button asChild>
                  <Link to={`/student/cases/${caseId}`}>
                    Track this request <ArrowRight size={16} />
                  </Link>
                </Button>
                <Button variant="secondary" onClick={startOver}>
                  Start another request
                </Button>
              </div>
            </motion.section>
          )}
        </div>

        <motion.aside
          className="form-aside"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] } }}
        >
          <div className="aside-illustration">
            <div className="aside-ring ring-one" />
            <div className="aside-ring ring-two" />
            <div className="aside-center">
              <span>
                <Sparkles size={22} />
              </span>
              <small>
                ONE CLEAR
                <br />
                NEXT STEP
              </small>
            </div>
            <div className="aside-node node-one">
              <Check size={12} />
            </div>
            <div className="aside-node node-two">
              <MessageSquareText size={12} />
            </div>
            <div className="aside-node node-three">
              <Check size={12} />
            </div>
          </div>
          <div className="aside-copy">
            <div className="eyebrow">MADE FOR REAL STUDENT QUESTIONS</div>
            <h3>
              Not sure what to call it?
              <br />
              <em>That’s perfectly okay.</em>
            </h3>
            <p>Describe what happened. We’ll use your words to find the campus team that can help.</p>
          </div>
          <div className="aside-promise">
            <ShieldCheckIcon /> Your request stays in your hands until you confirm.
          </div>
          <div className="aside-help">
            <span>Need another way to get help?</span>
            <a href="mailto:studenthelp@northstar.edu">
              Contact student help <ArrowRight size={13} />
            </a>
          </div>
        </motion.aside>
      </div>
    </main>
  );
}

function ShieldCheckIcon() {
  return (
    <span className="mini-shield">
      <LockKeyhole size={13} />
    </span>
  );
}
