'use client';

import Link from 'next/link';
import { Brand } from './brand';
import { useRouter } from 'next/navigation';
import { ArrowDownUp, ArrowLeftRight, ArrowRight, Bell, Building2, ClipboardList, Inbox, Package, Store, Wallet, Warehouse, Boxes, ReceiptText, CircleDollarSign, FileText, ListChecks, HandCoins, ChevronRight, CircleHelp, Command, LayoutDashboard, LogOut, Mail, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, ShieldCheck, UserRound, Users, Workflow, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, canManage, roleInfo, type Session } from './data';
import { AuthView, ThemeButton } from './auth-view';
import { Avatar, Button, ErrorBox, Field, Modal, Skeleton, markDialogTrigger } from './ui';
import { AuditLog, Reports } from './analytics';
import { NotificationBell, NotificationsProvider } from './notifications-live';
import { Dashboard, Preferences, Roles } from './overview';
import { Directory } from './directory';
import { payablesSections, procurementSections, purchasingSections, workspaceHome, workspacePath } from './routes';
import { Purchasing, type PurchasingQuery } from './purchasing';
import { Payables } from './payables';
import { Procurement } from './procurement';

const authRoutes = ['login', 'register', 'forgot', 'reset', 'verify'];
const navigation = [
  { route: 'dashboard', title: 'Overview', icon: LayoutDashboard, group: 'Workspace' },
  { route: 'reports', title: 'Reports', icon: FileText, group: 'Workspace' },
  { route: 'audit-history', title: 'Audit history', icon: ShieldCheck, group: 'Workspace', manage: true },
  { route: 'notifications', title: 'Notifications', icon: Bell, group: 'Workspace' },
  { route: 'requisitions', title: 'Purchase requisitions', icon: ClipboardList, group: 'Procurement' },
  { route: 'approvals', title: 'Pending approvals', icon: Inbox, group: 'Procurement' },
  { route: 'suppliers', title: 'Supplier directory', icon: Store, group: 'Procurement' },
  { route: 'catalogue', title: 'Catalogue', icon: Package, group: 'Procurement' },
  { route: 'budgets', title: 'Department budgets', icon: Wallet, group: 'Procurement' },
  { route: 'workflows', title: 'Approval workflows', icon: Workflow, group: 'Procurement', manage: true },
  { route: 'purchase-orders', title: 'Purchase orders', icon: ReceiptText, group: 'Purchasing' },
  { route: 'inventory', title: 'Inventory', icon: Boxes, group: 'Purchasing', inventory: true },
  { route: 'warehouses', title: 'Warehouses', icon: Warehouse, group: 'Purchasing', inventory: true },
  { route: 'stock-movements', title: 'Stock movements', icon: ArrowLeftRight, group: 'Purchasing', inventory: true },
  { route: 'accounts-payable', title: 'Payables overview', icon: CircleDollarSign, group: 'Accounts payable', payables: true },
  { route: 'supplier-invoices', title: 'Supplier invoices', icon: FileText, group: 'Accounts payable', payables: true },
  { route: 'supplier-payments', title: 'Supplier payments', icon: HandCoins, group: 'Accounts payable', payables: true },
  { route: 'matching-policies', title: 'Matching policies', icon: ListChecks, group: 'Accounts payable', payables: true },
  { route: 'employees', title: 'Employees', icon: Users, group: 'People' },
  { route: 'departments', title: 'Departments', icon: Workflow, group: 'People' },
  { route: 'invitations', title: 'Invitations', icon: Mail, group: 'People', manage: true },
  { route: 'roles', title: 'Roles & permissions', icon: ShieldCheck, group: 'People' },
  { route: 'settings', title: 'Organization settings', icon: Settings, group: 'Settings', manage: true },
  { route: 'profile', title: 'My profile', icon: UserRound, group: 'Settings' }
];


export function Application({ route, id, creating = false, purchasingQuery = {}, overdue = false }: { route: string; id?: string; creating?: boolean; purchasingQuery?: PurchasingQuery; overdue?: boolean }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>();
  const [error, setError] = useState('');
  const [theme, setTheme] = useState('system');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuClose = useRef<HTMLButtonElement>(null);
  const [overlay, setOverlay] = useState<'switch' | 'command'>();
  const [command, setCommand] = useState('');
  const [switching, setSwitching] = useState(false);
  const [overlayError, setOverlayError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try { setSession(await api<Session>('/auth/me')); }
    catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) setSession(null);
      else { setError((failure as Error).message); throw failure; }
    }
  }, []);

  const auth = authRoutes.includes(route);
  useEffect(() => {
    if (!auth) void refresh().catch(() => {});
  }, [auth, refresh]);

  useEffect(() => {
    setTheme(localStorage.getItem('opsflow-theme') ?? 'system');
    setCollapsed(localStorage.getItem('opsflow-sidebar') === 'collapsed');
  }, []);

  function toggleTheme() {
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('opsflow-theme', next);
    document.documentElement.dataset.theme = next;
  }

  useEffect(() => {
    if (auth || route === 'invite' || session === undefined) return;
    if (!session) router.replace('/login?next=' + encodeURIComponent(location.pathname + location.search));
    else if (!session.user.verifiedAt) router.replace('/verify?email=' + encodeURIComponent(session.user.email));
    else if (!session.activeOrganizationId && route !== 'onboarding') router.replace(workspacePath('onboarding'));
  }, [auth, route, router, session]);

  const workspace = session?.organizations.find(item => item.organization.id === session.activeOrganizationId);
  const workspaceRoles = workspace?.roles ?? [];
  const inventory = canManage(workspaceRoles) || workspaceRoles.some(role => ['WAREHOUSE_OFFICER', 'PROCUREMENT_OFFICER', 'FINANCE_OFFICER'].includes(role));
  const payables = canManage(workspaceRoles) || workspaceRoles.includes('FINANCE_OFFICER');
  const allowed = navigation.filter(item => (!item.manage || canManage(workspaceRoles)) && (!item.inventory || inventory) && (!item.payables || payables));
  const usable = !auth && Boolean(workspace) && route !== 'onboarding' && route !== 'invite';

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key === 'Escape' && !overlay && mobileOpen) closeMobileMenu();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && usable) {
        event.preventDefault();
        setCommand('');
        setOverlay(current => current === 'command' ? undefined : 'command');
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [usable, overlay, mobileOpen]);

  function closeMobileMenu() {
    setMobileOpen(false);
    requestAnimationFrame(() => menuTrigger.current?.focus());
  }

  useEffect(() => {
    if (!mobileOpen) return;
    menuClose.current?.focus();
    const media = matchMedia('(max-width:960px)');
    const onResize = () => { if (!media.matches) setMobileOpen(false); };
    media.addEventListener('change', onResize);
    return () => media.removeEventListener('change', onResize);
  }, [mobileOpen]);

  function openOverlay(kind: 'switch' | 'command', trigger: HTMLElement) {
    markDialogTrigger(trigger);
    setCommand('');
    setOverlayError('');
    setOverlay(kind);
  }

  async function changeOrganization(id: string) {
    setOverlayError('');
    setSwitching(true);
    try {
      await api('/organizations/' + id + '/switch', 'POST');
      await refresh();
      setOverlay(undefined);
      setMobileOpen(false);
      router.push(workspaceHome);
    } catch (failure) { setOverlayError((failure as Error).message); }
    finally { setSwitching(false); }
  }

  async function logout() {
    try {
      await api('/auth/logout', 'POST');
      router.replace('/login');
    } catch (failure) { setError((failure as Error).message); }
  }

  if (auth) return <AuthView key={route} route={route} theme={theme} toggle={toggleTheme} refresh={refresh} />;
  if (route === 'invite') return <InviteLanding session={session} refresh={refresh} />;
  if (error && !session) return <main id="main" className="standalone"><Brand /><ErrorBox message={error} /><Button onClick={() => void refresh().catch(() => {})}>Retry</Button></main>;
  if (!session?.user.verifiedAt || (!workspace && route !== 'onboarding')) {
    return <main id="main" className="standalone"><Brand /><Skeleton /></main>;
  }
  if (route === 'onboarding') return <Onboarding existing={Boolean(workspace)} refresh={refresh} logout={logout} />;

  const { organization, roles } = workspace!;
  const current = allowed.find(item => item.route === route);
  const base = '/organizations/' + organization.id;
  const manager = canManage(roles);

  return <NotificationsProvider key={base} organizationId={organization.id}><div className={'app-shell' + (collapsed ? ' collapsed' : '')}>
    {mobileOpen && <button className="mobile-backdrop" aria-label="Close navigation" tabIndex={-1} onClick={closeMobileMenu} />}
    <aside className={'sidebar' + (mobileOpen ? ' mobile-open' : '')} aria-label="Workspace sidebar" role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen || undefined}>
      <div className="sidebar-top"><Link href={workspaceHome} onClick={() => setMobileOpen(false)} aria-label="OpsFlow overview"><Brand /></Link><Button variant="ghost" className="icon-button collapse-button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => {
        localStorage.setItem('opsflow-sidebar', collapsed ? 'expanded' : 'collapsed'); setCollapsed(!collapsed);
      }}>{collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</Button>
        <Button variant="ghost" className="icon-button close-nav" aria-label="Close menu" ref={menuClose} onClick={closeMobileMenu}><X size={17} /></Button></div>
      <Button className="workspace-picker" onClick={event => openOverlay('switch', event.currentTarget)}>
        <Avatar name={organization.name} square /><span className="workspace-label"><strong>{organization.name}</strong><small>Organization</small></span><ArrowDownUp className="picker-icon" size={14} aria-hidden="true" /><span className="sr-only">Switch organization</span>
      </Button>
      <Button variant="ghost" className="search-command" onClick={event => openOverlay('command', event.currentTarget)}><Search size={16} /><span className="search-label">Find a page…</span><kbd aria-hidden="true">Ctrl K</kbd></Button>
      <nav className="sidebar-nav" aria-label="Primary">
        {['Workspace', 'Procurement', 'Purchasing', 'Accounts payable', 'People', 'Settings'].filter(group => allowed.some(item => item.group === group)).map(group => <div className="nav-group" key={group}><p>{group}</p>
          {allowed.filter(item => item.group === group).map(({ route: key, title, icon: Icon }) => <Link className={'nav-link' + (route === key ? ' selected' : '')} href={workspacePath(key)} key={key} onClick={() => setMobileOpen(false)} aria-current={route === key ? 'page' : undefined} aria-label={title}><Icon size={17} /><span>{title}</span></Link>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom"><Link className="profile-link" href={workspacePath('profile')} onClick={() => setMobileOpen(false)}>
        <Avatar name={session.user.name} /><span className="profile-label"><strong>{session.user.name}</strong><small>{roleInfo[roles[0]][0]}</small></span><span className="sr-only">My profile</span>
      </Link><Button variant="ghost" className="icon-button logout" aria-label="Sign out" title="Sign out" onClick={() => void logout()}><LogOut size={16} /></Button></div>
    </aside>
    <div className="app-body" inert={mobileOpen}>
      <header className="topbar">
        <Button variant="ghost" className="icon-button open-nav" aria-label="Open navigation" ref={menuTrigger} aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}><Menu size={20} /></Button>
        <nav className="crumbs" aria-label="Breadcrumb"><Link href={workspaceHome}>{organization.name}</Link><ChevronRight size={13} /><span aria-current="page">{current?.title ?? 'Workspace'}</span></nav>
        <div className="top-actions"><Button variant="ghost" className="icon-button top-search" aria-label="Search pages" onClick={event => openOverlay('command', event.currentTarget)}><Search size={18} /></Button><NotificationBell /><ThemeButton theme={theme} toggle={toggleTheme} /></div>
      </header>
      <main id="main" className="content">
        <ErrorBox message={error} />
        {!current ? <div className="panel restricted"><CircleHelp size={24} /><h1>Access restricted</h1><p className="muted">Your role does not have access to this page.</p><Link className="button button-neutral" href={workspaceHome}>Return to overview</Link></div> :
          route === 'dashboard' ? <Dashboard key={base} base={base} name={organization.name} firstName={session.user.name.split(' ')[0]} manager={manager} /> :
          route === 'reports' ? <Reports key={base} base={base} /> :
          route === 'audit-history' ? <AuditLog key={base} base={base} /> :
          route === 'roles' ? <Roles roles={roles} manager={manager} /> :
          route === 'settings' || route === 'profile' ? <Preferences key={base + route} base={base} route={route} organization={organization} user={session.user} refresh={refresh} /> :
          procurementSections.includes(route) ? <Procurement key={base + route} base={base} route={route} id={id} creating={creating} /> :
          purchasingSections.includes(route) ? <Purchasing key={base + route + JSON.stringify([id, creating, purchasingQuery])} base={base}
            route={route} id={id} creating={creating} query={purchasingQuery} /> :
          payablesSections.includes(route) ? <Payables key={base + route + String(id) + creating + overdue} base={base} route={route}
            id={id} creating={creating} overdue={overdue} /> :
          <Directory key={base + route} base={base} route={route} roles={roles} />}
      </main>
    </div>
    {overlay === 'switch' && <Modal title="Switch organization" detail="Choose an organization to open its workspace." onClose={() => setOverlay(undefined)}>
      <ErrorBox message={overlayError} />
      <div className="command-results">{session.organizations.map(item => <Button disabled={switching} variant="ghost" className="command-item" key={item.organization.id} onClick={() => void changeOrganization(item.organization.id)}>
        <Avatar name={item.organization.name} square /><span>{item.organization.name}</span>{item.organization.id === organization.id ? <small>Current</small> : <ArrowLeftRight size={15} />}
      </Button>)}</div>
      <Link className="button button-neutral full" href={workspacePath('onboarding')} onClick={() => setOverlay(undefined)}><Plus size={16} /> Create organization</Link>
    </Modal>}
    {overlay === 'command' && <Modal title="Find a page" detail="Search pages available in your workspace." onClose={() => setOverlay(undefined)}>
      <Field label="Search pages"><input autoFocus value={command} onChange={event => setCommand(event.target.value)} placeholder="Search by page name…" /></Field>
      <div className="command-results">{allowed.filter(item => item.title.toLowerCase().includes(command.toLowerCase())).map(item => <Link className="command-item button button-ghost" href={workspacePath(item.route)} onClick={() => { setOverlay(undefined); setMobileOpen(false); }} key={item.route}><item.icon size={16} /><span>{item.title}</span><ArrowRight size={15} /></Link>)}
        {!allowed.some(item => item.title.toLowerCase().includes(command.toLowerCase())) && <p className="muted">No pages match your search.</p>}
      </div><p className="command-help"><Command size={13} /> Ctrl/⌘ + K to open · Esc to close</p>
    </Modal>}
  </div></NotificationsProvider>;
}

function Onboarding({ refresh, existing, logout }: { refresh: () => Promise<void>; existing: boolean; logout: () => Promise<void> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    setBusy(true);
    setError('');
    try { await api('/organizations', 'POST', { name }); await refresh(); router.replace(workspaceHome); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <main id="main" className="standalone"><Brand /><section className="panel standalone-panel"><span className="auth-icon"><Building2 size={22} /></span><h1>Create an organization</h1>
    <p className="muted">Set up a workspace for your team. You’ll be its organization owner.</p>
    <ErrorBox message={error} /><form className="stack" onSubmit={submit}><Field label="Organization name"><input name="name" autoComplete="organization" required minLength={2} maxLength={100} placeholder="Northline Supply" /></Field>
      <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create organization'}<ArrowRight size={16} /></Button></form>
    {existing ? <Link className="text-link" href={workspaceHome}>Return to workspace</Link> : <Button variant="ghost" onClick={() => void logout()}>Sign out</Button>}
  </section></main>;
}

function InviteLanding({ session, refresh }: { session?: Session | null; refresh: () => Promise<void> }) {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const value = new URLSearchParams(location.search).get('token') ?? sessionStorage.getItem('opsflow-invite') ?? '';
    setToken(value);
    if (value) sessionStorage.setItem('opsflow-invite', value);
  }, []);
  async function accept() {
    setError('');
    setBusy(true);
    try { await api('/organizations/accept-invitation', 'POST', { token }); sessionStorage.removeItem('opsflow-invite'); await refresh(); router.replace(workspaceHome); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <main id="main" className="standalone"><Brand /><section className="panel standalone-panel"><span className="auth-icon"><Mail size={22} /></span><h1>Workspace invitation</h1><ErrorBox message={error} />
    {!token ? <p className="muted">Open the invitation link from your email to continue.</p> : session === undefined ? <Skeleton /> : !session ? <>
      <p className="muted">Sign in or create an account with the email address that was invited.</p>
      <Link className="button button-primary" href="/login">Sign in<ArrowRight size={16} /></Link><Link className="text-link" href="/register">Create an account</Link>
    </> : !session.user.verifiedAt ? <Link className="button button-primary" href={'/verify?email=' + encodeURIComponent(session.user.email)}>Verify your email</Link> : <>
      <p className="muted">You’re signed in as {session.user.email}.</p>
      <Button variant="primary" disabled={busy} onClick={() => void accept()}>{busy ? 'Joining…' : 'Accept invitation'}<ArrowRight size={16} /></Button>
      <Button variant="ghost" disabled={busy} onClick={async () => {
        try { await api('/auth/logout', 'POST'); router.push('/login'); }
        catch (failure) { setError((failure as Error).message); }
      }}>Use another account</Button>
    </>}
  </section></main>;
}
