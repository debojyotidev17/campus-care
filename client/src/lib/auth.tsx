import { createContext, FormEvent, ReactNode, useContext, useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, KeyRound, LoaderCircle, LockKeyhole, ShieldAlert } from 'lucide-react';
import { api, AuthMeResponse, Department, Role, SafeUser } from './api';
import { Button, LoadingState } from '../components/ui';

type AuthState = {
  user: SafeUser | null;
  department: Department | null;
  demoMode: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string, portal: Role) => Promise<AuthMeResponse>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [department, setDepartment] = useState<Department | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try {
      const [cfgRes, meRes] = await Promise.allSettled([api.authConfig(), api.me()]);
      if (cfgRes.status === 'fulfilled') setDemoMode(Boolean(cfgRes.value.demoMode));
      if (meRes.status === 'fulfilled') {
        setUser(meRes.value.user);
        setDepartment(meRes.value.department);
      } else {
        setUser(null);
        setDepartment(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const login = async (email: string, password: string, portal: Role) => {
    const res = await api.login(email, password, portal);
    setUser(res.user);
    setDepartment(res.department);
    return res;
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setDepartment(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, department, demoMode, loading, refresh, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function homeForRole(role: Role): string {
  if (role === 'staff') return '/staff/dashboard';
  if (role === 'admin') return '/admin/departments';
  return '/student/cases';
}

export function NoAccessPage({ currentRole, requiredRole }: { currentRole: Role; requiredRole: Role }) {
  return (
    <main className="page-width form-page">
      <section className="request-card no-access-card">
        <div className="eyebrow">
          <ShieldAlert size={14} /> ACCESS RESTRICTED
        </div>
        <h1>No access</h1>
        <p className="form-intro">
          You are signed in as <strong>{currentRole}</strong>, which does not have access to the{' '}
          <strong>{requiredRole}</strong> portal.
        </p>
        <div className="success-actions">
          <Button asChild>
            <Link to={homeForRole(currentRole)}>
              Go to my portal <ArrowRight size={16} />
            </Link>
          </Button>
        </div>
      </section>
    </main>
  );
}

export function RequireRole({
  role,
  loginPath,
  children,
}: {
  role: Role;
  loginPath: string;
  children: ReactNode;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="page-width">
        <LoadingState message="Checking session…" />
      </main>
    );
  }
  if (!user) {
    return <Navigate to={loginPath} replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  if (user.role !== role) {
    return <NoAccessPage currentRole={user.role} requiredRole={role} />;
  }
  return <>{children}</>;
}

const DEMO_HINTS: Record<Role, Array<{ label: string; email: string; password: string }>> = {
  student: [
    { label: 'Maya Lin (STU-1001)', email: 'maya.student@northstar.edu', password: 'Student@123' },
    { label: 'Alex Rivera (STU-1002)', email: 'alex.student@northstar.edu', password: 'Student@123' },
    { label: 'Priya Nair (STU-1003)', email: 'priya.student@northstar.edu', password: 'Student@123' },
  ],
  staff: [
    { label: 'Scholarship Dept — Sarah Chen', email: 'scholarships.staff@northstar.edu', password: 'Staff@123' },
    { label: 'Student Section — Marcus Vance', email: 'studentsection.staff@northstar.edu', password: 'Staff@123' },
    { label: 'Accounts Dept — Elena Rostova', email: 'accounts.staff@northstar.edu', password: 'Staff@123' },
    { label: 'Examinations — David Okafor', email: 'exams.staff@northstar.edu', password: 'Staff@123' },
    { label: 'IT Support — Jordan Patel', email: 'it.staff@northstar.edu', password: 'Staff@123' },
  ],
  admin: [{ label: 'System Administrator', email: 'admin@northstar.edu', password: 'Admin@123' }],
};

export function PortalLoginPage({
  role,
  title,
  subtitle,
  defaultRedirect,
}: {
  role: Role;
  title: string;
  subtitle: string;
  defaultRedirect: string;
}) {
  const { user, demoMode, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const from = (location.state as any)?.from || defaultRedirect;

  if (user && user.role === role) {
    return <Navigate to={from} replace />;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password, role);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password.');
    } finally {
      setBusy(false);
    }
  }

  const hints = DEMO_HINTS[role];

  return (
    <main className="page-width login-page">
      <section className="request-card login-card">
        <div className="eyebrow">
          <LockKeyhole size={14} /> {role.toUpperCase()} PORTAL
        </div>
        <h1>{title}</h1>
        <p className="form-intro">{subtitle}</p>
        <div className="demo-auth-banner">
          <AlertCircle size={15} />
          <span>Demo login, not institutional authentication</span>
        </div>

        <form onSubmit={onSubmit} className="login-form">
          <label className="field-label">
            Email address
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={`${role}@northstar.edu`}
            />
          </label>
          <label className="field-label">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
            />
          </label>
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
          <Button type="submit" size="lg" disabled={busy || !email.trim() || !password}>
            {busy ? (
              <>
                <LoaderCircle className="spin" size={16} /> Signing in…
              </>
            ) : (
              <>
                Sign in <ArrowRight size={16} />
              </>
            )}
          </Button>
        </form>

        {demoMode && (
          <div className="demo-accounts-box">
            <div className="demo-accounts-head">
              <KeyRound size={14} />
              <strong>Demo accounts</strong>
            </div>
            <p className="demo-accounts-note">Select any demo account to prefill credentials:</p>
            <div className="demo-account-list">
              {hints.map((h) => (
                <button
                  key={h.email}
                  type="button"
                  className="demo-account-chip"
                  onClick={() => {
                    setEmail(h.email);
                    setPassword(h.password);
                    setError('');
                  }}
                >
                  <strong>{h.label}</strong>
                  <span>
                    {h.email} · <code>{h.password}</code>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
