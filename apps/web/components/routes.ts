export const workspaceHome = '/app';
export const workspaceSections = ['onboarding', 'employees', 'departments', 'invitations', 'roles', 'profile', 'settings'];

export function workspacePath(section: string) {
  return section === 'dashboard' ? workspaceHome : workspaceHome + '/' + section;
}

export function signInDestination(next: string | null) {
  if (!next || next.includes('#')) return workspaceHome;
  const path = next.split('?')[0];
  return path === workspaceHome || workspaceSections.some(section => path === workspacePath(section)) ? next : workspaceHome;
}
