export type Role = 'student' | 'staff' | 'admin';

export type SafeUser = {
  id: string;
  role: Role;
  name: string;
  email: string;
  studentId: string | null;
  departmentId: string | null;
  active: boolean;
  createdAt: string;
};

export type Department = {
  id: string;
  name: string;
  description: string;
  categories: string[];
  issueTypes: string[];
  email: string;
  phone: string;
  location: string;
  workingHours: string;
  requiredDocuments: string[];
  nextSteps: string[];
  active: boolean;
};

export type Triage = {
  category: string;
  issueType: string;
  summary: string;
  studentSummary: string;
  staffSummary: string;
  urgency: 'Low' | 'Medium' | 'High';
  missingInfo: string[];
  questions: string[];
  confidence: number;
  department: Department;
  reason: string;
};

export type CaseRecord = {
  id: string;
  studentId: string;
  description: string;
  summary: string;
  studentSummary: string;
  staffSummary: string;
  category: string;
  issueType: string;
  urgency: 'Low' | 'Medium' | 'High';
  missingInfo: string[];
  departmentId: string;
  department: Department;
  status: string;
  createdAt: string;
  updatedAt: string;
  events: any[];
  messages: any[];
  qa?: Array<{ question: string; answer: string }>;
};

export type RoutingRule = {
  id: string;
  issueType: string;
  category: string;
  keywords: string[];
  departmentId: string;
  active: boolean;
  updatedAt: string;
};

export type AuditEntry = {
  id: number;
  userId: string | null;
  userName: string | null;
  role: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  details: Record<string, any>;
  createdAt: string;
};

export type AuthMeResponse = {
  user: SafeUser;
  department: Department | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data as T;
}

export const api = {
  // Auth
  authConfig: () => request<{ demoMode: boolean }>('/api/auth/config'),
  login: (email: string, password: string, portal?: Role) =>
    request<AuthMeResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, portal }),
    }),
  logout: () => request<{ status: string }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<AuthMeResponse>('/api/auth/me'),

  // Directory & AI Triage
  departments: () => request<Department[]>('/api/departments'),
  analyze: (description: string) =>
    request<{ triage: Omit<Triage, 'department' | 'reason'>; aiMode: string }>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify({ description }),
    }),
  evaluate: (description: string, answers: string[], triage: Partial<Triage>) =>
    request<Triage>('/api/triage/evaluate', {
      method: 'POST',
      body: JSON.stringify({ description, answers, triage }),
    }),

  // Student & Staff Cases
  createCase: (payload: object) => request<CaseRecord>('/api/cases', { method: 'POST', body: JSON.stringify(payload) }),
  myCases: (params = '') => request<CaseRecord[]>(`/api/cases${params ? `?${params}` : ''}`),
  getCase: (id: string) => request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}`),
  addMessage: (id: string, message: string, idempotencyKey?: string) =>
    request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message, idempotencyKey }),
    }),
  updateCase: (id: string, payload: object) =>
    request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  reassign: (id: string, departmentId: string, reason: string) =>
    request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}/reassign`, {
      method: 'PATCH',
      body: JSON.stringify({ departmentId, reason }),
    }),

  // Staff
  staffCases: (params = '') => request<CaseRecord[]>(`/api/staff/cases${params ? `?${params}` : ''}`),
  dashboard: () => request<any>('/api/staff/dashboard'),

  // Admin
  adminDepartments: () => request<Department[]>('/api/admin/departments'),
  adminCreateDepartment: (payload: object) =>
    request<Department>('/api/admin/departments', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateDepartment: (id: string, payload: object) =>
    request<Department>(`/api/admin/departments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminRouting: () => request<RoutingRule[]>('/api/admin/routing'),
  adminCreateRouting: (payload: object) =>
    request<RoutingRule>('/api/admin/routing', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateRouting: (id: string, payload: object) =>
    request<RoutingRule>(`/api/admin/routing/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminUsers: () => request<SafeUser[]>('/api/admin/users'),
  adminCreateUser: (payload: object) =>
    request<SafeUser>('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateUser: (id: string, payload: object) =>
    request<SafeUser>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminAudit: (params = '') =>
    request<{ items: AuditEntry[]; total: number; page: number; pageSize: number }>(
      `/api/admin/audit${params ? `?${params}` : ''}`
    ),
  adminStatus: () => request<any>('/api/admin/status'),
  adminCases: (params = '') => request<CaseRecord[]>(`/api/admin/cases${params ? `?${params}` : ''}`),
  adminCase: (id: string) => request<CaseRecord>(`/api/admin/cases/${encodeURIComponent(id)}`),
};

export function formatDate(date: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(
    new Date(date)
  );
}
