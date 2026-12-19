'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Download, Plus } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { api } from './data';
import { Heading } from './overview';
import { amount, day, timestamp, usePage, useRead } from './procurement-data';
import { ActionForm, Badge, fieldText, Load, Options, RecordList } from './procurement-ui';
import { amountPattern, discrepancies, invoicePath, invoiceStates, qtyPattern, type Context, type Invoice, type InvoiceRow, type InvoiceState, type Order, type OrderOption } from './payables-data';
import { AuthorizePayment, PaymentHistory } from './payables-payments';
import { Button, Field, Modal, markDialogTrigger } from './ui';

const directory = '/app/supplier-invoices';
const dateInput = () => new Date().toISOString().slice(0, 10);
const actions = { edit: 'Edit invoice', match: 'Run three-way matching', resolve: 'Resolve discrepancies',
  approve: 'Approve for payment', cancel: 'Cancel invoice', reverse: 'Reverse approval', pay: 'Authorize simulated payment', upload: 'Attach PDF' } as const;
type Action = keyof typeof actions;

function State({ status }: { status: InvoiceState }) {
  return <Badge tone={status === 'DISPUTED' ? 'danger' : status === 'MATCHED' || status === 'PAID' ? 'success'
    : status === 'APPROVED' || status === 'PARTIALLY_PAID' ? 'pending' : undefined}>{invoiceStates[status]}</Badge>;
}

export function InvoicePage({ endpoint, context, id, create, overdue }: { endpoint: string; context: Context; id?: string; create: boolean; overdue: boolean }) {
  if (id) return <InvoiceDetail endpoint={endpoint} id={id} context={context} />;
  if (create) return <InvoiceCreation endpoint={endpoint} />;
  return <InvoiceDirectory endpoint={endpoint} overdue={overdue} />;
}

function InvoiceDirectory({ endpoint, overdue }: { endpoint: string; overdue: boolean }) {
  const [status, setStatus] = useState('');
  const [reload, setReload] = useState(0);
  const view = usePage<InvoiceRow>(endpoint + '/invoices', reload, { ...(status ? { status } : {}), ...(overdue ? { overdue: 'true' } : {}) });
  return <>
    <Heading title="Supplier invoices" detail="Track matching, outstanding balances and due dates.">
      <Link href={directory + '?new=1'} className="button button-primary"><Plus size={16} /> New supplier invoice</Link>
    </Heading>
    <RecordList title="Invoices" view={view} reload={() => setReload(reload + 1)} columns={['Supplier', 'Total', 'Outstanding', 'Status']}
      sortLabel="Due date" empty="No supplier invoices found" filters={<>
        <select aria-label="Filter invoice status" value={status} onChange={event => { setStatus(event.target.value); view.setPage(1); }}>
          <option value="">All statuses</option>{Object.entries(invoiceStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <Link href={directory + (overdue ? '' : '?overdue=1')} className="button button-neutral" aria-current={overdue ? 'page' : undefined}>
          {overdue ? 'Show all invoices' : 'Overdue only'}
        </Link>
      </>}
      render={invoice => <><td><strong>{invoice.number}</strong><span className="proc-caption">Due {day(invoice.dueDate)} · {invoice.order.number}</span>
        <div className="mobile-summary">{invoice.order.supplierName} · {amount(invoice.currency, invoice.total)} <State status={invoice.status} />
          {invoice.overdue && <Badge tone="danger">Overdue</Badge>}</div></td>
        <td className="wide-column">{invoice.order.supplierName}</td><td className="wide-column proc-number">{amount(invoice.currency, invoice.total)}</td>
        <td className="wide-column proc-number">{amount(invoice.currency, invoice.outstanding)}</td>
        <td className="wide-column"><span className="proc-inline"><State status={invoice.status} />{invoice.overdue && <Badge tone="danger">Overdue</Badge>}</span></td>
        <td><Link href={invoicePath(invoice.id)} className="button button-ghost icon-button" aria-label={'View invoice ' + invoice.number}><ArrowRight size={16} /></Link></td>
      </>} />
  </>;
}

function InvoiceCreation({ endpoint }: { endpoint: string }) {
  const [order, setOrder] = useState<OrderOption>();
  const [reload, setReload] = useState(0);
  const result = useRead<Order>(order ? endpoint + '/orders/' + order.id : undefined, reload);
  const router = useRouter();
  return <>
    <Link className="text-link proc-back" href={directory}><ArrowLeft size={15} /> Supplier invoices</Link>
    <Heading title="New supplier invoice" detail="Select an issued purchase order and enter the supplier's billed quantities and prices." />
    <div className="ap-stack proc-editor">
      <section className="panel proc-panel"><h2>Purchase order</h2>
        {order ? <div className="proc-inline"><strong>{order.number} · {order.supplierName}</strong><Button onClick={() => setOrder(undefined)}>Change order</Button></div>
          : <Options<OrderOption> endpoint={endpoint + '/orders'} label="Issued orders" title={item => item.number + ' · ' + item.supplierName}
            describe={item => item.currency} select={setOrder} />}
      </section>
      {order && (result?.data ? <section className="panel proc-panel"><InvoiceForm key={order.id} endpoint={endpoint} order={result.data}
        done={id => router.push(invoicePath(id))} /></section> : <Load error={result?.error} retry={() => setReload(reload + 1)} />)}
    </div>
  </>;
}

function InvoiceForm({ endpoint, order, invoice, close, done }: {
  endpoint: string; order: Order; invoice?: Invoice; close?: () => void; done: (id: string) => void;
}) {
  return <ActionForm label="Save draft invoice" close={close} save={async fields => {
    const lines = order.lines.map(line => ({ position: line.position, quantity: fieldText(fields, 'qty' + line.position),
      unitPrice: fieldText(fields, 'price' + line.position) })).filter(line => line.quantity !== '');
    if (!lines.length) throw new Error('Enter a billed quantity for at least one line.');
    const draft = { orderId: order.id, number: fieldText(fields, 'number'), invoiceDate: fieldText(fields, 'invoiceDate'),
      dueDate: fieldText(fields, 'dueDate'), currency: order.currency, tax: fieldText(fields, 'tax'), discount: fieldText(fields, 'discount'), lines };
    const saved = await api<InvoiceRow>(endpoint + '/invoices' + (invoice ? '/' + invoice.id : ''), invoice ? 'PATCH' : 'POST',
      invoice ? { revision: invoice.revision, invoice: draft } : draft);
    done(saved.id);
  }}>
    <div className="proc-form-grid"><Field label="Supplier invoice number"><input name="number" required maxLength={120} defaultValue={invoice?.number} autoFocus /></Field>
      <Field label="Currency"><input value={order.currency} readOnly /></Field>
      <Field label="Invoice date"><input name="invoiceDate" type="date" required defaultValue={invoice?.invoiceDate.slice(0, 10) ?? dateInput()} /></Field>
      <Field label="Due date"><input name="dueDate" type="date" required defaultValue={invoice?.dueDate.slice(0, 10)} /></Field>
      <Field label="Invoice tax"><input name="tax" required inputMode="decimal" pattern={amountPattern} defaultValue={invoice?.tax ?? '0'} /></Field>
      <Field label="Invoice discount"><input name="discount" required inputMode="decimal" pattern={amountPattern} defaultValue={invoice?.discount ?? '0'} /></Field>
    </div>
    <h3>Billed lines</h3>
    <p className="muted">Leave quantity blank for lines outside this invoice.</p>
    {order.lines.map(line => {
      const billed = invoice?.lines.find(row => row.position === line.position);
      return <fieldset className="proc-fieldset stack" key={line.position}><legend>{line.name} · {line.sku}</legend>
        <p className="proc-caption">{line.quantity} ordered · {amount(order.currency, line.unitPrice)} per unit</p>
        <div className="proc-form-grid">
          <Field label={'Billed quantity for ' + line.sku + ' line ' + (line.position + 1)}>
            <input name={'qty' + line.position} inputMode="decimal" pattern={qtyPattern} defaultValue={billed?.quantity} /></Field>
          <Field label={'Billed unit price for ' + line.sku + ' line ' + (line.position + 1)}>
            <input name={'price' + line.position} required inputMode="decimal" pattern={amountPattern} defaultValue={billed?.unitPrice ?? line.unitPrice} /></Field>
        </div>
      </fieldset>;
    })}
  </ActionForm>;
}

function InvoiceDetail({ endpoint, id, context }: { endpoint: string; id: string; context: Context }) {
  const [reload, setReload] = useState(0);
  const [action, setAction] = useState<Action>();
  const path = endpoint + '/invoices/' + id;
  const result = useRead<Invoice>(path, reload);
  const invoice = result?.data;
  const refresh = () => setReload(value => value + 1);
  const close = () => setAction(undefined);
  const done = () => { close(); refresh(); };
  function open(event: MouseEvent<HTMLButtonElement>, next: Action) {
    markDialogTrigger(event.currentTarget); setAction(next);
  }

  return <>
    <Link href={directory} className="text-link proc-back"><ArrowLeft size={15} /> Supplier invoices</Link>
    <Heading title={invoice?.number ?? 'Supplier invoice'} detail={invoice && invoice.order.supplierName + ' · ' + invoice.order.number}>
      {invoice && <div className="proc-inline"><State status={invoice.status} />
        {invoice.overdue && <Badge tone="danger">Overdue</Badge>}
        {invoice.permissions.pay && <Button variant="primary" onClick={event => open(event, 'pay')}>{actions.pay}</Button>}
        {invoice.permissions.approve && <Button variant="primary" onClick={event => open(event, 'approve')}>{actions.approve}</Button>}
      </div>}
    </Heading>
    {!invoice ? <Load error={result?.error} retry={refresh} /> : <div className="ap-stack">
      <div className="proc-layout proc-request-layout">
        <section className="panel proc-panel"><h2>Invoice details</h2>
          <dl className="proc-facts proc-form-grid three">
            <div><dt>Invoice total</dt><dd>{amount(invoice.currency, invoice.total)}</dd></div>
            <div><dt>Outstanding</dt><dd className="proc-available">{amount(invoice.currency, invoice.outstanding)}</dd></div>
            <div><dt>Paid · simulated</dt><dd>{amount(invoice.currency, invoice.paid)}</dd></div>
            <div><dt>Tax</dt><dd>{amount(invoice.currency, invoice.tax)}</dd></div>
            <div><dt>Discount</dt><dd>{amount(invoice.currency, invoice.discount)}</dd></div>
            <div><dt>Pending settlement</dt><dd>{amount(invoice.currency, invoice.held)}</dd></div>
            <div><dt>Invoice date</dt><dd>{day(invoice.invoiceDate)}</dd></div>
            <div><dt>Due date</dt><dd>{day(invoice.dueDate)}</dd></div>
            <div><dt>Purchase order</dt><dd><Link className="text-link" href={'/app/purchase-orders?id=' + invoice.orderId}>{invoice.order.number}</Link></dd></div>
          </dl>
          <div className="proc-inline">{(['match', 'edit', 'resolve', 'cancel', 'reverse'] as const).map(value =>
            invoice.permissions[value] && <Button key={value} onClick={event => open(event, value)}>{actions[value]}</Button>)}</div>
        </section>
        <div className="ap-stack">
          <section className="panel proc-panel"><h2>Invoice PDFs</h2>
            {invoice.attachments.length ? <ul className="proc-info-list">{invoice.attachments.map(file => <li key={file.id}>
              <a className="text-link proc-inline ap-break" href={'/api' + path + '/attachments/' + file.id} download>
                <Download size={14} />{file.name}</a>
            </li>)}</ul> : <p className="muted">No PDFs attached.</p>}
            {invoice.permissions.edit && <div><Button onClick={event => open(event, 'upload')}>{actions.upload}</Button></div>}
          </section>
          {invoice.postings.length > 0 && <section className="panel proc-panel"><h2>Budget postings</h2><ul className="proc-info-list">
            {invoice.postings.map(post => <li key={post.kind}><strong>{post.kind === 'RECOGNITION' ? 'Expenditure recognized' : 'Expenditure reversed'}</strong>
              <span>{amount(invoice.currency, post.expenditureDelta)} · {day(post.createdAt)}</span>
              <span className="proc-caption">Commitment change {amount(invoice.currency, post.committedDelta)}</span>
            </li>)}
          </ul></section>}
        </div>
      </div>
      <Comparison invoice={invoice} />
      <PaymentHistory endpoint={endpoint} invoiceId={id} finance={context.finance} sequence={reload} changed={refresh} />
      <section className="panel proc-panel"><h2>Invoice activity</h2><ol className="proc-info-list">
        {invoice.history.map(event => <li key={event.id}><strong>{activity[event.action] ?? event.action}</strong>
          <span className="proc-caption">{timestamp(event.createdAt)}</span>{event.details.reason && <span>{event.details.reason}</span>}
        </li>)}</ol>
      </section>
      {action === 'edit' && <Modal title={actions.edit} detail={invoice.order.number} onClose={close} side>
        <InvoiceForm endpoint={endpoint} invoice={invoice} order={{ ...invoice.order, id: invoice.orderId, currency: invoice.currency }} close={close} done={done} />
      </Modal>}
      {action === 'pay' && <AuthorizePayment endpoint={endpoint} invoice={invoice} close={close} done={done} />}
      {action === 'upload' && <Modal title={actions.upload} detail={invoice.number + ' · PDF up to 4 MB'} onClose={close}>
        <ActionForm label="Upload invoice PDF" close={close} save={async fields => { await api(path + '/attachments', 'POST', fields); done(); }}>
          <Field label="Invoice PDF"><input name="file" type="file" accept="application/pdf,.pdf" required autoFocus /></Field>
        </ActionForm>
      </Modal>}
      {action && action !== 'edit' && action !== 'pay' && action !== 'upload' &&
        <Modal title={actions[action]} detail={action === 'resolve' ? 'Finance can authorize a price or tax variance. Quantity and acceptance requirements still apply.'
          : action === 'approve' ? 'Approval recognizes expenditure and opens this invoice for payment.' : invoice.number} onClose={close}>
          <ActionForm label={actions[action]} close={close} danger={action === 'cancel' || action === 'reverse'} save={async fields => {
            await api(path + '/action', 'POST', { action, reason: fieldText(fields, 'reason'), revision: invoice.revision }); done();
          }}>{action !== 'match' && <Field label="Reason"><textarea name="reason" required minLength={3} maxLength={1000} rows={3} /></Field>}</ActionForm>
        </Modal>}
    </div>}
  </>;
}

const activity: Record<string, string> = {
  invoice_created: 'Invoice recorded', invoice_edited: 'Draft updated', invoice_pending_matching: 'Matching started',
  invoice_matched: 'Invoice matched', invoice_disputed: 'Discrepancy detected', invoice_approved: 'Approved for payment',
  invoice_cancelled: 'Invoice cancelled', invoice_reversed: 'Expenditure reversed', invoice_attachment_added: 'PDF attached',
  payment_authorized: 'Simulated payment authorized', payment_processing: 'Simulator started', payment_successful: 'Simulation settled',
  payment_failed: 'Simulation failed', payment_retried: 'Simulation retried', payment_reconciled: 'Simulator record reconciled'
};

function Comparison({ invoice }: { invoice: Invoice }) {
  const report = invoice.matchReport;
  return <section className="panel ap-comparison" aria-label="Three-way matching">
    <div className="panel-heading"><h2>Three-way matching</h2>{report && <Badge tone={report.matched || invoice.reviewReason ? 'success' : 'danger'}>
      {report.matched ? 'Within policy' : invoice.reviewReason ? 'Finance reviewed' : 'Discrepancies'}
    </Badge>}</div>
    {!report ? <div className="inset"><p className="muted">Run matching to compare the invoice against the order and accepted delivery.</p>
      <ul className="proc-info-list ap-attempts">{invoice.lines.map(line => <li key={line.position}>
        <strong>{invoice.order.lines.find(ordered => ordered.position === line.position)?.name}</strong>
        <span>{line.quantity} billed · {amount(invoice.currency, line.unitPrice)} per unit · {amount(invoice.currency, line.total)} line total</span>
      </li>)}</ul></div> : <>
      {(report.issues.length > 0 || invoice.reviewReason) && <div className="inset">
        {report.issues.map(issue => <Badge key={issue} tone="danger">{discrepancies[issue]}</Badge>)}
        {invoice.reviewReason && <p className="proc-comment">{invoice.reviewReason}</p>}
      </div>}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Matching comparison table">
        <table><thead><tr><th scope="col">Item</th><th scope="col" className="wide-column">Order</th><th scope="col" className="wide-column">Accepted</th>
          <th scope="col" className="wide-column">Invoice</th><th scope="col" className="ap-result">Result</th></tr></thead>
          <tbody>{report.rows.map(row => <tr key={row.position}>
            <td><strong>{row.name}</strong><span className="proc-caption">{row.sku} · {row.kind === 'SERVICE' ? 'Service acceptance' : 'Goods receipt'}</span>
              <div className="mobile-summary">{row.ordered} ordered · {row.received} accepted<br />{row.previouslyBilled} claimed · {row.billed} billed
                <br />{amount(invoice.currency, row.orderedPrice)} PO unit price<br />{amount(invoice.currency, row.billedPrice)} invoice unit price</div></td>
            <td className="wide-column">{row.ordered} · {amount(invoice.currency, row.orderedPrice)}</td>
            <td className="wide-column">{row.received}<span className="proc-caption">{row.previouslyBilled} on other invoices</span></td>
            <td className="wide-column">{row.billed} · {amount(invoice.currency, row.billedPrice)}</td>
            <td>{row.issues.length ? <ul className="ap-issues">{row.issues.map(issue =>
              <li key={issue}>{discrepancies[issue]}</li>)}</ul> : <Badge tone="success">Matched</Badge>}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>;
}
