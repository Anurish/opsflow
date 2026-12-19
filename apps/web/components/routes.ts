export const workspaceHome = '/app';
export const procurementSections = ['suppliers', 'catalogue', 'budgets', 'requisitions', 'approvals', 'workflows', 'notifications'];
export const purchasingSections = ['purchase-orders', 'warehouses', 'inventory', 'stock-movements'];
export const payablesSections = ['accounts-payable', 'supplier-invoices', 'supplier-payments', 'matching-policies'];
export const workspaceSections = ['onboarding', 'reports', 'audit-history', 'employees', 'departments', 'invitations', 'roles', 'profile', 'settings', ...procurementSections, ...purchasingSections, ...payablesSections];

export function workspacePath(section: string) {
  return section === 'dashboard' ? workspaceHome : workspaceHome + '/' + section;
}

export function signInDestination(next: string | null) {
  if (!next || next.includes('#')) return workspaceHome;
  const path = next.split('?')[0];
  return path === workspaceHome || workspaceSections.some(section => path === workspacePath(section)) ? next : workspaceHome;
}
