'use client';

import Link from 'next/link';
import { ArrowRight, Building2, CalendarDays, CircleCheck, Mail, Settings, ShieldCheck, Users, Workflow } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { allRoles, api, date, roleInfo, type Organization, type Role, type Summary, type User } from './data';
import { Executive } from './analytics';
import { workspacePath } from './routes';
import { Avatar, Button, Empty, ErrorBox, Field, RoleTags, Skeleton } from './ui';

export function Heading({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{detail && <p className="muted">{detail}</p>}</div>{children && <div className="heading-actions">{children}</div>}</header>;
}

export function Dashboard({ base, name, firstName, manager }: { base: string; name: string; firstName: string; manager: boolean }) {
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    api<Summary>(base, 'GET', undefined, request.signal).then(setData).catch(failure => {
      if (!request.signal.aborted) setError(failure.message);
    });
    return () => request.abort();
  }, [base, attempt]);
  const metrics = data ? [
    { label: 'Employees', value: data.members, icon: Users, description: 'Workspace members', href: workspacePath('employees') },
    { label: 'Departments', value: data.departments, icon: Workflow, description: 'Teams in this organization', href: workspacePath('departments') },
    ...(data.invitations === null ? [] : [{ label: 'Pending invitations', value: data.invitations, icon: Mail, description: 'Awaiting acceptance', href: workspacePath('invitations') }])
  ] : [];
  const tasks = [
    { title: 'Employee directory', detail: 'Find people and see their workspace roles.', href: workspacePath('employees'), icon: Users },
    { title: 'Departments', detail: 'See how your teams are organized.', href: workspacePath('departments'), icon: Workflow },
    manager ? { title: 'Organization settings', detail: 'Manage your workspace details.', href: workspacePath('settings'), icon: Settings } :
      { title: 'My profile', detail: 'Manage your account details.', href: workspacePath('profile'), icon: Settings }
  ];
  return <>
    <div className="section-label"><span className="section-dot" /> Workspace overview</div>
    <Heading title={'Welcome back, ' + firstName} detail={'Operations and workspace activity for ' + name + '.'}>
      {manager && <Button asChild variant="primary"><Link href={workspacePath('invitations') + '?new=1'}><Mail size={16} /> Invite employee</Link></Button>}
    </Heading>
    <Executive base={base} />
    {error ? <div className="panel retry-panel"><ErrorBox message={error} /><Button onClick={() => { setError(''); retry(attempt + 1); }}>Retry</Button></div> : !data ? <Skeleton /> :
      <>
        <div className={'metric-grid' + (metrics.length === 2 ? ' two-metrics' : '')}>{metrics.map(({ label, value, icon: Icon, description, href }) =>
          <Link className="panel metric" href={href} key={label}><div className="metric-top"><span className="metric-icon"><Icon size={17} /></span><ArrowRight size={16} className="metric-arrow" /></div>
            <div className="metric-value">{value}</div><strong>{label}</strong><small>{description}</small>
          </Link>)}</div>
        <div className="overview-grid">
          <section className="panel overview-panel"><div className="panel-heading"><div><h2>Recently joined</h2><p className="muted">Latest members of this organization</p></div>
            <Link className="text-link view-all" href={workspacePath('employees')}>View directory <ArrowRight size={14} /></Link></div>
            {data.recent.length ? <ul className="recent-list">{data.recent.map(item => <li key={item.user.id}><Avatar name={item.user.name} /><div className="recent-name"><strong>{item.user.name}</strong><small>{item.user.email}</small></div>
              <RoleTags roles={item.roles} /><time dateTime={item.joinedAt}>{date(item.joinedAt)}</time></li>)}</ul> :
              <Empty title="No recent members" detail="New workspace members appear here." />}
          </section>
          <section className="panel overview-panel quick-panel"><div className="panel-heading"><div><h2>Workspace tools</h2><p className="muted">Go directly to a workspace area</p></div></div>
            <ul className="quick-list">{tasks.map(({ title, detail, href, icon: Icon }) => <li key={href}><Link href={href}><span className="quick-icon"><Icon size={17} /></span><span><strong>{title}</strong><small>{detail}</small></span><ArrowRight className="quick-arrow" size={15} /></Link></li>)}</ul>
            <div className="workspace-note"><ShieldCheck size={18} /><div><strong>Your access</strong><RoleTags roles={data.roles} /></div></div>
          </section>
        </div>
        <p className="overview-foot"><CalendarDays size={14} /> Workspace created <time dateTime={data.organization.createdAt}>{date(data.organization.createdAt)}</time></p>
      </>}
  </>;
}

export function Preferences({ route, base, organization, user, refresh }: { route: string; base: string; organization: Organization; user: User; refresh: () => Promise<void> }) {
  const profile = route === 'profile';
  const [name, setName] = useState(profile ? user.name : organization.name);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setSuccess(false);
    try { await api(profile ? '/auth/profile' : base, profile ? 'POST' : 'PATCH', { name }); await refresh(); setSuccess(true); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <><Heading title={profile ? 'My profile' : 'Organization settings'} detail={profile ? 'Manage your personal details.' : 'Manage the identity of this workspace.'} />
    <section className="panel form-panel"><div className="panel-heading"><div><h2>{profile ? 'Personal details' : 'General information'}</h2></div>{profile ? <Avatar name={name} /> : <Building2 size={21} />}</div>
      <form className="stack inset" onSubmit={submit}>
        <ErrorBox message={error} />{success && <p className="success" role="status"><CircleCheck size={16} /> Changes saved.</p>}
        <Field label={profile ? 'Full name' : 'Organization name'}><input value={name} onChange={event => { setName(event.target.value); setSuccess(false); }} minLength={2} maxLength={100} required /></Field>
        {profile && <Field label="Work email" hint="Your sign-in email is verified."><input value={user.email} readOnly /></Field>}
        <div><Button variant="primary" type="submit" disabled={busy || name.trim() === (profile ? user.name : organization.name)}>{busy ? 'Saving…' : 'Save changes'}</Button></div>
      </form>
    </section>
  </>;
}

export function Roles({ roles, manager }: { roles: Role[]; manager: boolean }) {
  return <><Heading title="Roles & permissions" detail="See what workspace roles can access." />
    <section className="panel roles-panel"><div className="panel-heading"><div><h2>Your workspace access</h2><p className="muted">Roles assigned to your membership</p></div><RoleTags roles={roles} /></div></section>
    <section className="panel roles-panel"><div className="panel-heading"><div><h2>Available roles</h2><p className="muted">Workspace permissions and team responsibilities</p></div>{manager && <Link className="text-link" href={workspacePath('employees')}>Manage employee roles <ArrowRight size={14} /></Link>}</div>
      <ul className="role-list">{allRoles.map(role => <li key={role}><span className="quick-icon"><ShieldCheck size={16} /></span><div><strong>{roleInfo[role][0]}</strong><p className="muted">{roleInfo[role][1]}</p></div></li>)}</ul>
    </section>
  </>;
}
