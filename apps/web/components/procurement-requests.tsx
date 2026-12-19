'use client';

import Link from 'next/link';
import { useNotifications } from './notifications-live';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Clock3, Plus } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { api, roleInfo, type Page } from './data';
import { Heading } from './overview';
import { amount, day, requestLabel, statuses, timestamp, usePage, useRead, type Context, type Decision, type Item, type Line,
  type Notice, type Option, type RequestDetail, type RequestRow, type Run, type Status, type SupplierRow } from './procurement-data';
import { ActionForm, AmountInput, Badge, Confirm, CurrencyInput, DepartmentInput, fieldText, Load, Options, quantityPattern, RecordList } from './procurement-ui';
import { workspacePath } from './routes';
import { Button, Empty, ErrorBox, Field, Modal, Pagination, markDialogTrigger } from './ui';

const requestsPath = workspacePath('requisitions');
const requestPath = (id: string) => requestsPath + '?id=' + id;
const decisionLabels: Record<Decision, string> = { APPROVE: 'Approve', REJECT: 'Reject', REQUEST_CHANGES: 'Request changes' };
const decidedLabels: Record<Decision, string> = { APPROVE: 'Approved', REJECT: 'Rejected', REQUEST_CHANGES: 'Changes requested' };
const statusTone = (status: Status) => status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'danger' :
  status === 'PENDING_APPROVAL' || status === 'CHANGES_REQUESTED' ? 'pending' : undefined;
const StatusBadge = ({ status }: { status: Status }) => <Badge tone={statusTone(status)}>{statuses[status]}</Badge>;

export function Requests({ endpoint, context, id, inbox, creating }: {
  endpoint: string; context: Context; id?: string; inbox: boolean; creating: boolean;
}) {
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState('');
  const refresh = () => setReload(value => value + 1);
  const path = endpoint + '/requisitions';
  const view = usePage<RequestRow>(inbox ? endpoint + '/approvals' : path, reload, status ? { status } : {}, 'desc');
  const request = useRead<RequestDetail>(id && !inbox ? path + '/' + id : undefined, reload);
  const router = useRouter();

  if (creating && !inbox) return <>
    <Link className="text-link proc-back" href={requestsPath}><ArrowLeft size={15} /> Purchase requisitions</Link>
    <Heading title="New purchase request" detail="Add purchase details and save a draft for review." />
    {context.departmentId || context.managesWorkflows ? <section className="panel proc-panel proc-editor">
      <RequestEditor endpoint={endpoint} context={context} done={item => router.push(requestPath(item.id))} />
    </section> : <div className="panel"><Empty title="Department assignment required" detail="Ask a workspace administrator to assign you to a department." /></div>}
  </>;
  if (id && !inbox) return request?.data ? <RequestDetails item={request.data} endpoint={endpoint} context={context} refresh={refresh} /> :
    <><Link className="text-link proc-back" href={requestsPath}><ArrowLeft size={15} /> Purchase requisitions</Link>
      <Heading title="Purchase request" /><Load error={request?.error} retry={refresh} /></>;

  const title = inbox ? 'Pending approvals' : 'Purchase requisitions';
  return <>
    <Heading title={title} detail={inbox ? 'Review purchase requests awaiting a decision from your role.' : 'Create, submit and track purchase requests.'}>
      {!inbox && <Link className="button button-primary" href={requestsPath + '?new=1'}><Plus size={16} /> New purchase request</Link>}
    </Heading>
    <RecordList title={title} view={view} reload={refresh} columns={['Department', 'Estimated total', 'Status']} sortLabel="Request date"
      empty={inbox ? 'No requests awaiting your approval' : 'No purchase requests found'}
      filters={!inbox && <select aria-label="Request status filter" value={status} onChange={event => { setStatus(event.target.value); view.setPage(1); }}>
        <option value="">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>}
      render={item => <><td><strong>{item.supplier.name}</strong><span className="proc-caption">{requestLabel(item.id)} · {item.requesterName}</span>
        <div className="mobile-summary"><span>{item.department.name} · {amount(item.currency, item.total)}</span><StatusBadge status={item.status} /></div></td>
        <td className="wide-column">{item.department.name}</td><td className="wide-column proc-number">{amount(item.currency, item.total)}</td>
        <td className="wide-column"><StatusBadge status={item.status} /></td>
        <td><Link className="button button-ghost icon-button" href={requestPath(item.id)} aria-label={'View ' + requestLabel(item.id)}><ArrowRight size={16} /></Link></td></>}
    />
  </>;
}

type DraftLine = Omit<Line, 'total'> & { key: string };
function RequestEditor({ endpoint, context, item, done, close }: {
  endpoint: string; context: Context; item?: RequestDetail; done: (item: RequestRow) => void; close?: () => void;
}) {
  const [supplier, setSupplier] = useState<Option | undefined>(item?.supplier);
  const [currency, setCurrency] = useState(item?.currency ?? '');
  const [lines, setLines] = useState<DraftLine[]>(() => item?.lines.map((line, index) => ({ ...line, key: String(index) })) ?? []);
  const lineChange = (index: number, values: Partial<DraftLine>) => setLines(lines.map((line, position) => position === index ? { ...line, ...values } : line));
  return <ActionForm label="Save draft" close={close} save={async fields => {
    if (!supplier || !lines.length) throw new Error('Select a supplier and add at least one line item.');
    const result = await api<RequestRow>(endpoint + '/requisitions' + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', {
      departmentId: fieldText(fields, 'departmentId'), supplierId: supplier.id, currency, justification: fieldText(fields, 'justification'),
      deliveryDate: fieldText(fields, 'deliveryDate'), ...(item ? { revision: item.revision } : {}),
      lines: lines.map(({ itemId, quantity, unitPrice }) => ({ itemId, quantity, unitPrice }))
    });
    done(result);
  }}>
    <div className="proc-form-grid three">
      <DepartmentInput departments={context.departments} initial={item?.department.id ?? context.departmentId} frozen={!context.managesWorkflows} />
      <CurrencyInput value={currency} onChange={setCurrency} />
      <Field label="Required delivery date"><input type="date" name="deliveryDate" required defaultValue={item?.deliveryDate.slice(0, 10)} /></Field>
    </div>
    <section className="proc-fieldset stack">
      <h3>Supplier</h3>
      {supplier && <div className="proc-inline"><strong>{supplier.name}</strong>
        <Button disabled={lines.length > 0} onClick={() => setSupplier(undefined)}>Change supplier</Button></div>}
      {!supplier && <Options<SupplierRow> endpoint={endpoint + '/suppliers'} label="Active suppliers" filters={{ status: 'ACTIVE' }} select={setSupplier} />}
      {lines.length > 0 && <p className="muted">Remove line items before choosing a different supplier.</p>}
    </section>
    <Field label="Business justification"><textarea name="justification" rows={4} required maxLength={2000} defaultValue={item?.justification} /></Field>
    <section className="stack">
      <h3>Line items</h3>
      {!lines.length && <p className="muted">{supplier && currency.length === 3 ? 'Choose an item from this supplier.' : 'Select a supplier and enter a currency to find catalogue items.'}</p>}
      {lines.map((line, index) => <fieldset className="proc-fieldset proc-line-editor" key={line.key}>
        <legend>Line {index + 1}</legend>
        <div><strong>{line.name}</strong><span className="proc-caption">{line.sku} · {line.unit}</span></div>
        <Field label={'Quantity for line ' + (index + 1)}><input required inputMode="decimal" pattern={quantityPattern} value={line.quantity}
          onChange={event => lineChange(index, { quantity: event.target.value })} /></Field>
        <Field label={'Estimated unit price for line ' + (index + 1)}><AmountInput value={line.unitPrice} onChange={unitPrice => lineChange(index, { unitPrice })} /></Field>
        <Button onClick={() => setLines(lines.filter(value => value.key !== line.key))}>Remove line {index + 1}</Button>
      </fieldset>)}
      {supplier && currency.length === 3 && lines.length < 30 &&
        <Options<Item> key={supplier.id + currency} endpoint={endpoint + '/catalogue'} label="Catalogue items"
          filters={{ active: 'true', supplierId: supplier.id, currency }} describe={value => value.sku + ' · ' + amount(value.currency, value.unitPrice)}
          select={value => setLines([...lines, { key: crypto.randomUUID(), itemId: value.id, name: value.name, sku: value.sku,
            unit: value.unit, unitPrice: value.unitPrice, quantity: '1' }])} />}
    </section>
  </ActionForm>;
}

function RequestDetails({ item, endpoint, context, refresh }: { item: RequestDetail; endpoint: string; context: Context; refresh: () => void }) {
  const [action, setAction] = useState<'edit' | 'submit' | 'cancel' | 'decision'>();
  const [decision, setDecision] = useState<Decision>('APPROVE');
  const close = () => setAction(undefined);
  const done = () => { close(); refresh(); };
  const path = endpoint + '/requisitions/' + item.id;
  function open(event: MouseEvent<HTMLButtonElement>, value: typeof action) {
    markDialogTrigger(event.currentTarget); setDecision('APPROVE'); setAction(value);
  }
  const permissions = item.permissions;

  return <>
    <Link className="text-link proc-back" href={requestsPath}><ArrowLeft size={15} /> Purchase requisitions</Link>
    <Heading title={requestLabel(item.id)} detail={item.supplier.name + ' · Requested by ' + item.requesterName}>
      <div className="proc-inline"><StatusBadge status={item.status} />
        {permissions.edit && <Button onClick={event => open(event, 'edit')}>Edit draft</Button>}
        {permissions.submit && <Button variant="primary" onClick={event => open(event, 'submit')}>Submit request</Button>}
        {permissions.decide && <Button variant="primary" onClick={event => open(event, 'decision')}>Review decision</Button>}
      </div>
    </Heading>
    <div className="proc-layout proc-request-layout">
      <div className="proc-stack">
        <section className="panel proc-panel"><h2>Purchase details</h2><dl className="proc-facts proc-form-grid three">
          <div><dt>Department</dt><dd>{item.department.name}</dd></div>
          <div><dt>Required delivery</dt><dd>{day(item.deliveryDate)}</dd></div>
          <div><dt>Estimated total</dt><dd className="proc-available">{amount(item.currency, item.total)}</dd></div>
        </dl><h3>Business justification</h3><p className="proc-copy">{item.justification}</p>
          {permissions.cancel && <div><Button onClick={event => open(event, 'cancel')}>Cancel request</Button></div>}
        </section>
        <section className="panel directory-panel"><div className="panel-heading"><h2>Line items</h2></div>
          <LineTable lines={item.lines} currency={item.currency} /></section>
      </div>
      <section className="panel proc-panel"><h2>Approval timeline</h2>
        {item.submissions.length ? item.submissions.map(run => <Timeline key={run.round} run={run} />) :
          <p className="muted">Approval history will appear after submission.</p>}
      </section>
    </div>
    {action === 'edit' && <Modal title="Edit purchase request" detail={requestLabel(item.id)} onClose={close} side>
      <RequestEditor endpoint={endpoint} context={context} item={item} done={done} close={close} />
    </Modal>}
    {action === 'submit' && <Modal title="Submit purchase request" detail={'Submitting ' + requestLabel(item.id) + ' reserves ' + amount(item.currency, item.total) + ' and starts approval.'} onClose={close}>
      <ActionForm label="Submit for approval" close={close} save={async () => {
        await api(path + '/submit', 'POST', { revision: item.revision }); done();
      }} />
    </Modal>}
    {action === 'cancel' && <Confirm title="Cancel purchase request" description={'Cancel ' + requestLabel(item.id) + '? Any pending reservation will be released.'}
      label="Confirm cancellation" close={close} save={async () => { await api(path + '/cancel', 'POST', { revision: item.revision }); done(); }} />}
    {action === 'decision' && <Modal title="Record approval decision" detail={requestLabel(item.id) + ' · ' + amount(item.currency, item.total)} onClose={close}>
      <ActionForm label="Record decision" close={close} save={async fields => {
        await api(path + '/decision', 'POST', { revision: item.revision, stageId: permissions.decide, decision, comment: fieldText(fields, 'comment') });
        done();
      }}>
        <Field label="Decision"><select value={decision} onChange={event => setDecision(event.target.value as Decision)}>
          {Object.entries(decisionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></Field>
        <Field label="Approval comment"><textarea name="comment" maxLength={2000} rows={4} required={decision !== 'APPROVE'} /></Field>
      </ActionForm>
    </Modal>}
  </>;
}

function LineTable({ lines, currency }: { lines: Line[]; currency: string }) {
  return <table className="proc-line-table"><thead><tr><th scope="col">Item</th><th className="wide-column" scope="col">Quantity</th>
    <th className="wide-column" scope="col">Unit price</th><th scope="col">Line total</th></tr></thead>
    <tbody>{lines.map((line, index) => <tr key={index}><td><strong>{line.name}</strong><span className="proc-caption">{line.sku}</span>
      <div className="mobile-summary"><span>{line.quantity} {line.unit} × {amount(currency, line.unitPrice)}</span></div></td>
      <td className="wide-column">{line.quantity} {line.unit}</td><td className="wide-column">{amount(currency, line.unitPrice)}</td>
      <td className="proc-number">{amount(currency, line.total)}</td></tr>)}</tbody>
  </table>;
}

function Timeline({ run }: { run: Run }) {
  const snapshot = run.snapshot;
  return <article className="proc-run">
    <div className="proc-section-head"><h3>Submission {run.round}</h3>{run.outcome && <StatusBadge status={run.outcome} />}</div>
    <p className="proc-caption">Workflow version {run.workflow.version} · {timestamp(run.submittedAt)}</p>
    <ol className="proc-timeline">{run.stages.map(stage => {
      const current = Boolean(stage.openedAt) && !stage.decision && !run.resolvedAt;
      return <li key={stage.id}>
        <span className={'proc-stage-icon' + (current ? ' procurement-pending' : '')}>{stage.decision === 'APPROVE' ? <Check size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />}</span>
        <div><strong>{stage.label}</strong><p className="proc-caption">{roleInfo[stage.role][0]} · {stage.scope === 'DEPARTMENT' ? 'Request department' : 'Organization'}</p>
          <p className="proc-caption">{stage.decision ? decidedLabels[stage.decision] : run.resolvedAt ? 'Closed without decision' : current ? 'Awaiting decision' : 'Queued'}
            {stage.decidedByName ? ' · ' + stage.decidedByName : ''}{stage.decidedAt ? ' · ' + timestamp(stage.decidedAt) : ''}</p>
          {stage.comment && <p className="proc-comment">{stage.comment}</p>}</div>
      </li>;
    })}</ol>
    <details className="proc-snapshot"><summary>View submitted details</summary>
      <p>{snapshot.supplier.name} · {snapshot.department.name} · {day(snapshot.deliveryDate)}</p><p>{snapshot.justification}</p>
      <ul>{snapshot.lines.map((line, index) => <li key={index}>{line.name} · {line.quantity} {line.unit} · {amount(snapshot.currency, line.total)}</li>)}</ul>
      <strong>{amount(snapshot.currency, run.amount)}</strong>
    </details>
  </article>;
}

const notices: Record<string, string> = {
  approval_required: 'Approval required', pending_approval: 'Request submitted', stage_approved: 'Approval stage completed',
  order_issued: 'Purchase order issued', order_partially_received: 'Partial delivery confirmed', order_received: 'Final delivery confirmed',
  service_accepted: 'Service acceptance recorded', invoice_disputed: 'Invoice discrepancy', payment_successful: 'Simulated payment settled', payment_failed: 'Simulated payment failed',
  order_closed: 'Purchase order closed', order_cancelled: 'Purchase order cancelled', low_stock: 'Low-stock alert',
  approved: 'Request approved', rejected: 'Request rejected', changes_requested: 'Changes requested', cancelled: 'Request cancelled'
};

export function Notifications({ endpoint }: { endpoint: string }) {
  const [reload, setReload] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const path = endpoint + '/notifications';
  const live = useNotifications();
  const result = useRead<Page<Notice> & { unread: number }>(path + '?page=' + page + '&limit=10', reload + live.revision, true);
  const data = result?.data;

  return <>
    <Heading title="Notifications" detail="Approvals, deliveries, invoice discrepancies, simulated payments and inventory alerts.">
      <Button onClick={() => setReload(reload + 1)}>Refresh</Button>
    </Heading>
    <ErrorBox message={error} />
    <section className="panel directory-panel" aria-label="Notifications">
      {!data ? <Load error={result?.error} retry={() => setReload(reload + 1)} /> : <>
        <div className="panel-heading"><p aria-live="polite">{data.unread} unread</p><span className="status" role="status">{live.connected ? 'Live updates' : 'Syncing periodically'}</span></div>
        {!data.items.length ? <Empty title="No notifications yet" detail="Request updates and new approvals will appear here." /> :
          <ul className="proc-notifications">{data.items.map(item => <li key={item.eventId}>
            <div>{item.linkAllowed ? <Link className="text-link" href={item.purchaseOrderId ? workspacePath('purchase-orders') + '?id=' + item.purchaseOrderId
              : item.invoiceId ? workspacePath('supplier-invoices') + '?id=' + item.invoiceId
              : item.inventoryItemId ? workspacePath('inventory') + '?low=1&item=' + item.inventoryItemId
                : item.requisitionId ? requestPath(item.requisitionId) : workspacePath('notifications')}>{notices[item.action] ?? 'Request updated'}</Link> : <strong>{notices[item.action] ?? 'Request updated'}</strong>}
              <span className="proc-caption">{item.linkAllowed && item.requisitionId && requestLabel(item.requisitionId) + ' \u00b7 '}{timestamp(item.createdAt)}</span></div>
            {item.readAt ? <Badge>Read</Badge> : <Button disabled={Boolean(busy)} onClick={async () => {
              setBusy(item.eventId); setError('');
              try { await api(path + '/' + item.eventId + '/read', 'POST'); live.refresh(); }
              catch (failure) { setError((failure as Error).message); }
              finally { setBusy(''); }
            }}>{busy === item.eventId ? 'Saving…' : 'Mark as read'}</Button>}
          </li>)}</ul>}
        {data.total > data.limit && <Pagination page={data.page} total={data.total} limit={data.limit} change={setPage} />}
      </>}
    </section>
  </>;
}
