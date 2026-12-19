export const roleInfo = {
  OWNER: ['Organization Owner', 'Manage the workspace and its administrators.'],
  ADMIN: ['Administrator', 'Manage departments, invitations, employees, and workspace settings.'],
  EMPLOYEE: ['Employee', 'View the workspace directory and manage their own profile.'],
  DEPARTMENT_MANAGER: ['Department Manager', 'Identify users who are responsible for a department.'],
  PROCUREMENT_OFFICER: ['Procurement Officer', 'Identify users who work in procurement.'],
  FINANCE_OFFICER: ['Finance Officer', 'Identify users who work in finance.'],
  WAREHOUSE_OFFICER: ['Warehouse Officer', 'Identify users who work in warehouse operations.']
} as const;
export type Role = keyof typeof roleInfo;
export const allRoles = Object.keys(roleInfo) as Role[];
export type User = { id: string; name: string; email: string; verifiedAt: string | null };
export type Organization = { id: string; name: string };
export type Session = { user: User; organizations: { organization: Organization; roles: Role[] }[]; activeOrganizationId: string | null };
export type Department = { id: string; name: string; _count: { members: number } };
export type Member = { user: User; roles: Role[]; department: Pick<Department, 'id' | 'name'> | null; joinedAt: string };
export type Invitation = { id: string; email: string; roles: Role[]; createdAt: string; expiresAt: string; acceptedAt: string | null; revokedAt: string | null };
export type Page<T> = { items: T[]; total: number; page: number; limit: number; options?: Pick<Department, 'id' | 'name'>[] };
export type Summary = { organization: Organization & { createdAt: string }; members: number; departments: number; invitations: number | null; recent: Member[]; roles: Role[] };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  const multipart = data instanceof FormData;
  let response: Response;
  try {
    response = await fetch('/proxy' + path, {
      method, credentials: 'same-origin', signal, cache: 'no-store',
      headers: method === 'GET' ? undefined : { ...(multipart ? {} : { 'Content-Type': 'application/json' }), 'X-OpsFlow-Request': '1' },
      body: multipart ? data : data === undefined ? undefined : JSON.stringify(data)
    });
  } catch {
    throw new ApiError(0, 'Unable to connect to OpsFlow. Try again.');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.message;
    throw new ApiError(response.status, Array.isArray(message) ? message.join(' · ') :
      typeof message === 'string' ? message : 'The request failed. Try again.');
  }
  return payload as T;
}

export const canManage = (roles: Role[]) => roles.includes('OWNER') || roles.includes('ADMIN');
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]?.toUpperCase()).join('');
export const date = (value: string) => new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
