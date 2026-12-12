import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, GraduationCap, LogOut, Menu, ShieldCheck, UserRound, X } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import HomePage from './pages/HomePage';
import RequestPage from './pages/RequestPage';
import TrackPage from './pages/TrackPage';
import StaffPage from './pages/StaffPage';
import CasePage from './pages/CasePage';
import AdminDepartmentsPage from './pages/AdminDepartmentsPage';
import AdminRoutingPage from './pages/AdminRoutingPage';
import AdminStaffPage from './pages/AdminStaffPage';
import AdminAuditPage from './pages/AdminAuditPage';
import AdminCasesPage from './pages/AdminCasesPage';
import { AuthProvider, PortalLoginPage, RequireRole, useAuth } from './lib/auth';
import './styles.css';

function RouteScrollReset() {
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);
  return null;
}

function StudentHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="site-header">
      <Link to="/" className="brand" onClick={() => setMobileOpen(false)}>
        <span className="brand-mark">
          <GraduationCap size={19} />
        </span>
        <span>
          campus<span className="brand-care">care</span>
        </span>
      </Link>
      <nav className={`main-nav ${mobileOpen ? 'nav-open' : ''}`} aria-label="Student navigation">
        {(user?.role === 'student'
          ? [
              { to: '/', label: 'Home', end: true },
              { to: '/student/new', label: 'New request' },
              { to: '/student/cases', label: 'My requests' },
            ]
          : [{ to: '/', label: 'Home', end: true }]
        ).map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} onClick={() => setMobileOpen(false)}>
            {({ isActive }) => (
              <>
                <span className="nav-label">{item.label}</span>
                {isActive && (
                  <motion.span
                    layoutId="nav-active-pill"
                    className="nav-active-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  />
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="header-right">
        {user && user.role === 'student' ? (
          <div className="account-menu">
            <span className="campus-chip">
              <UserRound size={13} /> {user.name} · {user.studentId}
            </span>
            <button
              type="button"
              className="logout-btn"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
            >
              <LogOut size={14} /> Logout
            </button>
          </div>
        ) : (
          <Link to="/student/login" className="campus-chip">
            <span className="pulse-dot" /> Student sign in
          </Link>
        )}
        <button
          className="menu-toggle"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}

function StaffHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, department, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="site-header portal-header-staff">
      <Link to="/staff/dashboard" className="brand" onClick={() => setMobileOpen(false)}>
        <span className="brand-mark">
          <GraduationCap size={19} />
        </span>
        <span>
          campus<span className="brand-care">care</span> <small className="portal-badge">Staff</small>
        </span>
      </Link>
      <nav className={`main-nav ${mobileOpen ? 'nav-open' : ''}`} aria-label="Staff navigation">
        {user?.role === 'staff' && (
          <NavLink to="/staff/dashboard" onClick={() => setMobileOpen(false)}>
            {({ isActive }) => (
              <>
                <span className="nav-label">Dashboard</span>
                {isActive && (
                  <motion.span
                    layoutId="staff-nav-pill"
                    className="nav-active-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  />
                )}
              </>
            )}
          </NavLink>
        )}
      </nav>
      <div className="header-right">
        {user?.role === 'staff' ? (
          <div className="account-menu">
            <span className="campus-chip">
              <span className="pulse-dot" /> {department?.name || user.departmentId} · {user.name}
            </span>
            <button
              type="button"
              className="logout-btn"
              onClick={async () => {
                await logout();
                navigate('/staff/login');
              }}
            >
              <LogOut size={14} /> Logout
            </button>
          </div>
        ) : (
          <span className="campus-chip">Staff Portal</span>
        )}
        <button
          className="menu-toggle"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}

function AdminHeader() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="site-header portal-header-admin">
      <Link to="/admin/departments" className="brand" onClick={() => setMobileOpen(false)}>
        <span className="brand-mark">
          <GraduationCap size={19} />
        </span>
        <span>
          campus<span className="brand-care">care</span> <small className="portal-badge">Admin</small>
        </span>
      </Link>
      <nav className={`main-nav ${mobileOpen ? 'nav-open' : ''}`} aria-label="Admin navigation">
        {user?.role === 'admin' &&
          [
            { to: '/admin/departments', label: 'Departments' },
            { to: '/admin/routing', label: 'Routing' },
            { to: '/admin/staff', label: 'Staff' },
            { to: '/admin/cases', label: 'Cases' },
            { to: '/admin/audit', label: 'Audit' },
          ].map((item) => (
            <NavLink key={item.to} to={item.to} onClick={() => setMobileOpen(false)}>
              {({ isActive }) => (
                <>
                  <span className="nav-label">{item.label}</span>
                  {isActive && (
                    <motion.span
                      layoutId="admin-nav-pill"
                      className="nav-active-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    />
                  )}
                </>
              )}
            </NavLink>
          ))}
      </nav>
      <div className="header-right">
        {user?.role === 'admin' ? (
          <div className="account-menu">
            <span className="campus-chip">
              <span className="pulse-dot" /> {user.name}
            </span>
            <button
              type="button"
              className="logout-btn"
              onClick={async () => {
                await logout();
                navigate('/admin/login');
              }}
            >
              <LogOut size={14} /> Logout
            </button>
          </div>
        ) : (
          <span className="campus-chip">Admin Portal</span>
        )}
        <button
          className="menu-toggle"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}

function Shell() {
  const location = useLocation();
  const isStaff = location.pathname.startsWith('/staff');
  const isAdmin = location.pathname.startsWith('/admin');

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        {isAdmin ? <AdminHeader /> : isStaff ? <StaffHeader /> : <StudentHeader />}
        <AnimatePresence mode="wait">
          <motion.div
            className="route-transition"
            key={`${location.pathname}${location.search}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.14, ease: 'easeIn' } }}
          >
            <RouteScrollReset />
            <Routes location={location}>
              {/* Student Portal */}
              <Route path="/" element={<HomePage />} />
              <Route
                path="/student/login"
                element={
                  <PortalLoginPage
                    role="student"
                    title="Student sign in"
                    subtitle="Sign in to submit support requests and track updates."
                    defaultRedirect="/student/cases"
                  />
                }
              />
              <Route
                path="/student/new"
                element={
                  <RequireRole role="student" loginPath="/student/login">
                    <RequestPage />
                  </RequireRole>
                }
              />
              <Route
                path="/student/cases"
                element={
                  <RequireRole role="student" loginPath="/student/login">
                    <TrackPage />
                  </RequireRole>
                }
              />
              <Route
                path="/student/cases/:id"
                element={
                  <RequireRole role="student" loginPath="/student/login">
                    <TrackPage />
                  </RequireRole>
                }
              />
              <Route path="/request" element={<Navigate to="/student/new" replace />} />
              <Route path="/track" element={<Navigate to="/student/cases" replace />} />

              {/* Staff Portal */}
              <Route path="/staff" element={<Navigate to="/staff/dashboard" replace />} />
              <Route
                path="/staff/login"
                element={
                  <PortalLoginPage
                    role="staff"
                    title="Staff sign in"
                    subtitle="Sign in to view and manage your department's support queue."
                    defaultRedirect="/staff/dashboard"
                  />
                }
              />
              <Route
                path="/staff/dashboard"
                element={
                  <RequireRole role="staff" loginPath="/staff/login">
                    <StaffPage />
                  </RequireRole>
                }
              />
              <Route
                path="/staff/cases/:id"
                element={
                  <RequireRole role="staff" loginPath="/staff/login">
                    <CasePage />
                  </RequireRole>
                }
              />

              {/* Admin Portal */}
              <Route path="/admin" element={<Navigate to="/admin/departments" replace />} />
              <Route
                path="/admin/login"
                element={
                  <PortalLoginPage
                    role="admin"
                    title="Admin sign in"
                    subtitle="Sign in to manage campus departments, routing rules, staff accounts, and audit logs."
                    defaultRedirect="/admin/departments"
                  />
                }
              />
              <Route
                path="/admin/departments"
                element={
                  <RequireRole role="admin" loginPath="/admin/login">
                    <AdminDepartmentsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/routing"
                element={
                  <RequireRole role="admin" loginPath="/admin/login">
                    <AdminRoutingPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/staff"
                element={
                  <RequireRole role="admin" loginPath="/admin/login">
                    <AdminStaffPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/audit"
                element={
                  <RequireRole role="admin" loginPath="/admin/login">
                    <AdminAuditPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/cases"
                element={
                  <RequireRole role="admin" loginPath="/admin/login">
                    <AdminCasesPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/cases/:id"
                element={
                  <RequireRole role="admin" loginPath="/admin/login">
                    <AdminCasesPage />
                  </RequireRole>
                }
              />

              <Route
                path="*"
                element={
                  <main className="page">
                    <h1>We can’t find that page.</h1>
                    <Link to="/" className="text-link">
                      Go to CampusCare <ArrowRight size={16} />
                    </Link>
                  </main>
                }
              />
            </Routes>
          </motion.div>
        </AnimatePresence>
        <footer className="site-footer">
          <div className="footer-brand">
            <span className="brand-mark">
              <GraduationCap size={17} />
            </span>{' '}
            CampusCare
          </div>
          <span>Student support, made easier.</span>
          <span className="footer-safe">
            <ShieldCheck size={15} /> Your request stays in your control
          </span>
        </footer>
      </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </BrowserRouter>
  );
}
