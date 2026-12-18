'use client';

import { ArrowRight, Pencil, Plus, Search, Send, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { allRoles, api, canManage, date, roleInfo, type Department, type Invitation, type Member, type Page, type Role } from './data';
import Link from 'next/link';
import { Heading } from './overview';
import { workspacePath } from './routes';
import { Avatar, Button, Empty, ErrorBox, Field, Modal, Pagination, RoleField, RoleTags, Skeleton, SortHeading, markDialogTrigger } from './ui';

type Entry = Department | Invitation | Member;
type Editor = { kind: 'save' | 'remove'; entry?: Entry };
const descriptions: Record<string, [string, string]> = {
  employees: ['Employees', 'Find workspace members and manage their department and access.'],
  departments: ['Departments', 'Organize employees into teams within this workspace.'],
  invitations: ['Invitations', 'Invite new employees and track their access requests.']
};
const statuses = ['Pending', 'Accepted', 'Expired', 'Revoked'];
const statusOf = (entry: Invitation) => entry.acceptedAt ? 'Accepted' : entry.revokedAt ? 'Revoked' : new Date(entry.expiresAt) <= new Date() ? 'Expired' : 'Pending';
const entryName = (entry: Entry) => 'user' in entry ? entry.user.name : 'email' in entry ? entry.email : entry.name;
const entryId = (entry: Entry) => 'user' in entry ? entry.user.id : entry.id;

export function Directory({ base, route, roles }: { base: string; route: string; roles: Role[] }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [sequence, reload] = useState(0);
  const [data, setData] = useState<Page<Entry>>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const employees = route === 'employees';
  const invitations = route === 'invitations';
  const manager = canManage(roles);
  const owner = roles.includes('OWNER');
  const endpoint = base + '/' + (employees ? 'members' : route);
  const [title, detail] = descriptions[route];

  useEffect(() => {
    if (!invitations || !manager || new URLSearchParams(location.search).get('new') !== '1') return;
    history.replaceState(null, '', workspacePath('invitations'));
    setEditor({ kind: 'save' });
  }, [invitations, manager]);

  useEffect(() => {
    const request = new AbortController();
    const query = new URLSearchParams({ page: String(page), limit: '10', order });
    if (search.trim()) query.set('search', search.trim());
    if (filter) query.set(employees ? 'role' : 'status', filter);
    const timeout = setTimeout(() => {
      api<Page<Entry>>(endpoint + '?' + query, 'GET', undefined, request.signal).then(result => {
        if (request.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(result.total / result.limit));
        if (page > lastPage) setPage(lastPage);
        else { setData(result); setError(''); }
      }).catch(failure => { if (!request.signal.aborted) setError(failure.message); });
    }, search ? 180 : 0);
    return () => { request.abort(); clearTimeout(timeout); };
  }, [search, filter, order, page, endpoint, employees, sequence]);

  function open(event: React.MouseEvent<HTMLButtonElement>, kind: Editor['kind'], entry?: Entry) {
    markDialogTrigger(event.currentTarget);
    setNotice('');
    setEditor({ kind, entry });
  }

  function mayEdit(entry: Entry) {
    if (!manager) return false;
    if ('user' in entry) return !entry.roles.includes('OWNER') && (owner || !entry.roles.includes('ADMIN'));
    if ('email' in entry) return statusOf(entry) !== 'Accepted' && (owner || !entry.roles.includes('ADMIN'));
    return true;
  }

  return <>
    <Heading title={title} detail={detail}>
      {manager && (employees ? <Link className="button button-primary" href={workspacePath('invitations') + '?new=1'}><Plus size={16} /> Invite employee</Link> :
        <Button variant="primary" onClick={event => open(event, 'save')}><Plus size={16} />{invitations ? 'Invite employee' : 'New department'}</Button>)}
    </Heading>
    {notice && <p className="success directory-notice" role="status">{notice}</p>}
    <section className="panel directory-panel" aria-label={title}>
      <div className="table-tools">
        <label className="table-search"><Search size={16} /><input aria-label={'Search ' + title.toLowerCase()} placeholder={'Search ' + title.toLowerCase() + '…'} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        {(employees || invitations) && <select aria-label={employees ? 'Filter by role' : 'Filter by status'} value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
          <option value="">{employees ? 'All roles' : 'All statuses'}</option>
          {employees ? allRoles.map(role => <option key={role} value={role}>{roleInfo[role][0]}</option>) :
            statuses.map(status => <option key={status} value={status.toLowerCase()}>{status}</option>)}
        </select>}
        <span className="table-total" aria-live="polite">{data ? data.total + (data.total === 1 ? ' result' : ' results') : ''}</span>
      </div>
      {error ? <div className="retry-panel"><ErrorBox message={error} /><Button onClick={() => { setError(''); reload(sequence + 1); }}>Retry</Button></div> : !data ? <Skeleton /> : data.items.length === 0 ?
        <Empty title={search || filter ? 'No matching results' : 'No ' + title.toLowerCase() + ' yet'} detail={search || filter ? 'Try a different search or filter.' : invitations ? 'Send an invitation to add someone to this workspace.' : 'Records will appear here as they are added.'} /> :
        <>
          <div className="table-scroll" role="region" aria-label={title + ' table'} tabIndex={0}><table>
            <thead><tr><SortHeading label={invitations ? 'Email address' : 'Name'} order={order} onSort={() => { setOrder(order === 'asc' ? 'desc' : 'asc'); setPage(1); }} />
              {employees && <><th className="wide-column" scope="col">Department</th><th className="wide-column" scope="col">Roles</th><th className="wide-column" scope="col">Joined</th></>}
              {invitations && <><th className="wide-column" scope="col">Roles</th><th className="wide-column" scope="col">Status</th><th className="wide-column" scope="col">Sent</th></>}
              {!employees && !invitations && <th className="department-count" scope="col">Employees</th>}
              {manager && <th className="actions-column" scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{data.items.map(entry => <tr key={entryId(entry)}>
              {'user' in entry ? <><td><div className="table-person"><Avatar name={entry.user.name} /><span><strong>{entry.user.name}</strong><small>{entry.user.email}</small>
                  <span className="mobile-summary"><small>{entry.department?.name ?? 'Unassigned'}</small><RoleTags roles={entry.roles} /><small>Joined {date(entry.joinedAt)}</small></span>
                </span></div></td>
                <td className="wide-column">{entry.department?.name ?? 'Unassigned'}</td><td className="wide-column"><RoleTags roles={entry.roles} /></td><td className="wide-column">{date(entry.joinedAt)}</td></> :
              'email' in entry ? <><td><strong>{entry.email}</strong><span className="mobile-summary"><RoleTags roles={entry.roles} /><small>{statusOf(entry)} · Sent {date(entry.createdAt)}</small></span></td><td className="wide-column"><RoleTags roles={entry.roles} /></td>
                <td className="wide-column"><span className={'status status-' + statusOf(entry).toLowerCase()}>{statusOf(entry)}</span></td><td className="wide-column">{date(entry.createdAt)}</td></> :
                <><td><strong>{entry.name}</strong></td><td>{entry._count.members}</td></>}
              {manager && <td><div className="row-actions">
                {mayEdit(entry) && <Button variant="ghost" className="icon-button" aria-label={(invitations ? 'Resend ' : 'Edit ') + entryName(entry)} title={invitations ? 'Resend' : 'Edit'} onClick={event => open(event, 'save', entry)}>{invitations ? <Send size={16} /> : <Pencil size={16} />}</Button>}
                {mayEdit(entry) && (!('email' in entry) || !entry.revokedAt) && <Button variant="ghost" className="icon-button" aria-label={(invitations ? 'Revoke ' : 'Remove ') + entryName(entry)} title={invitations ? 'Revoke' : 'Remove'} onClick={event => open(event, 'remove', entry)}><Trash2 size={16} /></Button>}
              </div></td>}
            </tr>)}</tbody>
          </table></div>
          <Pagination page={page} total={data.total} limit={data.limit} change={setPage} />
        </>}
    </section>
    {editor && <DirectoryEditor key={editor.entry ? entryId(editor.entry) : 'new'} editor={editor} route={route} endpoint={endpoint} owner={owner} departments={data?.options ?? []} close={() => setEditor(undefined)}
      done={message => { setEditor(undefined); setNotice(message); reload(sequence + 1); }} />}
  </>;
}

function DirectoryEditor({ editor, route, endpoint, owner, departments, close, done }: {
  editor: Editor; route: string; endpoint: string; owner: boolean; departments: Pick<Department, 'id' | 'name'>[]; close: () => void; done: (message: string) => void;
}) {
  const { entry, kind } = editor;
  const invitations = route === 'invitations';
  const employees = route === 'employees';
  const removing = kind === 'remove';
  const [selected, setSelected] = useState<Role[]>(entry && 'roles' in entry ? entry.roles : ['EMPLOYEE']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const label = removing ? invitations ? 'Revoke invitation' : employees ? 'Remove employee' : 'Delete department' :
    invitations ? entry ? 'Resend invitation' : 'Invite employee' : employees ? 'Edit employee' : entry ? 'Edit department' : 'New department';
  const detail = removing ? 'Confirm this change for ' + (entry ? entryName(entry) : '') + '.' :
    invitations ? 'Send a team invitation to a work email address.' : employees ? 'Update access and department assignment for ' + (entry ? entryName(entry) : '') + '.' : 'Choose a name your team will recognize.';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const existing = entry ? endpoint + '/' + entryId(entry) : endpoint;
    setError(''); setBusy(true);
    try {
      if (removing) { await api(existing, 'DELETE'); done(invitations ? 'Invitation revoked.' : employees ? 'Employee removed.' : 'Department deleted.'); }
      else if (invitations) { await api(endpoint, 'POST', { email: fields.get('email'), roles: selected }); done('Invitation sent.'); }
      else if (employees) { await api(existing, 'PATCH', { roles: selected, departmentId: fields.get('department') || null }); done('Employee updated.'); }
      else { await api(existing, entry ? 'PATCH' : 'POST', { name: fields.get('name') }); done(entry ? 'Department updated.' : 'Department created.'); }
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <Modal title={label} detail={detail} onClose={() => { if (!busy) close(); }} side={!removing}>
    <form className="stack editor" onSubmit={submit}><ErrorBox message={error} />
      {removing ? <label className="confirm"><input type="checkbox" checked={confirmation} onChange={event => setConfirmation(event.target.checked)} /> Confirm {invitations ? 'revocation' : 'removal'}</label> :
        <>
          {invitations && <Field label="Work email"><input name="email" type="email" required maxLength={254} defaultValue={entry && 'email' in entry ? entry.email : undefined} readOnly={Boolean(entry)} /></Field>}
          {employees && <Field label="Department"><select name="department" defaultValue={entry && 'user' in entry ? entry.department?.id ?? '' : ''}>
            <option value="">Unassigned</option>{departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
          </select></Field>}
          {(employees || invitations) && <RoleField selected={selected} change={setSelected} owner={owner} />}
          {!employees && !invitations && <Field label="Department name"><input name="name" required minLength={2} maxLength={100} defaultValue={entry && 'name' in entry ? entry.name : undefined} /></Field>}
        </>}
      <div className="editor-actions"><Button onClick={close} disabled={busy}>Cancel</Button><Button variant={removing ? 'danger' : 'primary'} type="submit" disabled={busy || (removing ? !confirmation : (employees || invitations) && !selected.length)}>
        {busy ? 'Saving…' : removing ? label : invitations ? 'Send invitation' : entry ? 'Save changes' : 'Create department'}{!removing && <ArrowRight size={15} />}
      </Button></div>
    </form>
  </Modal>;
}
