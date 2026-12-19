'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from './data';
import { Heading } from './overview';
import { amount, timestamp, usePage } from './procurement-data';
import { ActionForm, Badge, fieldText, RecordList } from './procurement-ui';
import { amountPattern, invoicePath, paymentStates, type Invoice, type Payment } from './payables-data';
import { Button, Field, Modal, markDialogTrigger } from './ui';

export function AuthorizePayment({ endpoint, invoice, close, done }: { endpoint: string; invoice: Invoice; close: () => void; done: () => void }) {
  const [requestKey] = useState(() => crypto.randomUUID());
  return <Modal title="Authorize simulated payment" detail={invoice.number + ' · Available to pay ' + amount(invoice.currency, invoice.payableBalance)} onClose={close}>
    <p className="ap-sandbox"><strong>Simulation only.</strong> This confirmation records a test settlement.</p>
    <ActionForm label="Confirm simulated payment" close={close} save={async fields => {
      await api(endpoint + '/invoices/' + invoice.id + '/payments', 'POST', {
        requestKey, amount: fieldText(fields, 'amount'), reason: fieldText(fields, 'reason'), simulateFailure: fields.get('outcome') === 'fail'
      });
      done();
    }}>
      <Field label="Payment amount"><input name="amount" pattern={amountPattern} defaultValue={invoice.payableBalance} required inputMode="decimal" autoFocus /></Field>
      <Field label="Authorization reason"><textarea name="reason" required minLength={3} maxLength={1000} rows={3} /></Field>
      <Field label="Simulator outcome"><select name="outcome"><option value="success">Successful settlement</option>
        <option value="fail">Fail the first attempt</option></select></Field>
    </ActionForm>
  </Modal>;
}

export function PaymentHistory({ endpoint, finance, invoiceId, sequence = 0, changed }: {
  endpoint: string; finance: boolean; invoiceId?: string; sequence?: number; changed?: () => void;
}) {
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<Payment>();
  const [action, setAction] = useState<'retry' | 'reconcile'>();
  const view = usePage<Payment>(endpoint + '/payments', reload + sequence, {
    ...(status ? { status } : {}), ...(invoiceId ? { invoiceId } : {})
  }, 'desc');
  const waiting = view.result?.data?.items.some(item => item.status === 'PENDING' || item.status === 'PROCESSING') ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => { setReload(value => value + 1); changed?.(); }, 2300);
    return () => clearTimeout(timer);
  }, [waiting, reload, changed]);
  function reset() { setAction(undefined); setSelected(undefined); }
  const retry = action === 'retry';

  return <section className="ap-history" aria-label="Simulated supplier payments">
    {!invoiceId ? <Heading title="Supplier payments" detail="Review simulator outcomes, retry failures and reconcile transaction records.">
      <Button onClick={() => setReload(reload + 1)}>Refresh transactions</Button>
    </Heading> : <div className="proc-section-head ap-subhead"><h2>Payment history</h2><Button onClick={() => {
      setReload(reload + 1); changed?.();
    }}>Refresh payments</Button></div>}
    {!invoiceId && <p className="ap-sandbox"><strong>Simulation only.</strong> Transactions on this screen use the local payment simulator.</p>}
    <RecordList title="Simulated payments" view={view} reload={() => setReload(reload + 1)}
      columns={['Supplier invoice', 'Amount', 'Status']} sortLabel="Transaction date" empty="No simulated payments found"
      filters={<select aria-label="Filter payment status" value={status} onChange={event => { setStatus(event.target.value); view.setPage(1); }}>
        <option value="">All statuses</option>{Object.entries(paymentStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>}
      render={payment => <><td><strong>Simulated</strong><span className="proc-caption">{timestamp(payment.createdAt)}</span>
        <span className="proc-caption ap-break">{payment.attempts[0]?.reference}</span>
        <div className="mobile-summary">{payment.invoice.number} · {amount(payment.currency, payment.amount)} <PaymentState payment={payment} /></div></td>
        <td className="wide-column"><Link className="text-link" href={invoicePath(payment.invoiceId)}>{payment.invoice.number}</Link>
          <span className="proc-caption">{payment.invoice.order.supplierName}</span></td>
        <td className="wide-column proc-number">{amount(payment.currency, payment.amount)}</td>
        <td className="wide-column"><PaymentState payment={payment} /></td>
        <td><Button variant="ghost" aria-label={'View simulated transaction for ' + payment.invoice.number} onClick={event => {
          markDialogTrigger(event.currentTarget); setSelected(payment);
        }}>View</Button></td></>} />
    {selected && <Modal title={action ? retry ? 'Retry simulated payment' : 'Reconcile simulated payment' : 'Simulated payment detail'}
      detail={selected.invoice.number + ' · ' + amount(selected.currency, selected.amount)} onClose={reset} side>
      {action ? <ActionForm label={retry ? 'Retry simulation' : 'Reconcile transaction'} close={() => setAction(undefined)} save={async fields => {
        const payment = await api<Payment>(endpoint + '/payments/' + selected.id + '/' + action, 'POST',
          retry ? { attemptId: selected.attempts[0]?.id, reason: fieldText(fields, 'reason') } : undefined);
        setAction(undefined); setSelected(payment); setReload(reload + 1); changed?.();
      }}>
        {retry ? <Field label="Retry reason"><textarea name="reason" required minLength={3} maxLength={1000} rows={3} /></Field> :
          <p className="muted">Compare the latest attempt with the simulator record for its reference, amount, currency and outcome.</p>}
      </ActionForm> : <>
        <div className="proc-inline"><PaymentState payment={selected} /><Link className="text-link" href={invoicePath(selected.invoiceId)}>Open invoice</Link></div>
        <p className="proc-comment">{selected.authorization}</p>
        <ul className="proc-info-list ap-attempts">{selected.attempts.map(attempt => <li key={attempt.id}>
          <strong>Attempt {attempt.sequence} · {paymentStates[attempt.status]}</strong>
          <span className="proc-caption ap-break">{attempt.reference}</span><span className="proc-caption">{timestamp(attempt.createdAt)}</span>
          {attempt.simulator && <span>Simulator record · {paymentStates[attempt.simulator.status]} · {amount(attempt.simulator.currency, attempt.simulator.amount)}</span>}
          {attempt.sequence > 1 && <p className="proc-comment">{attempt.reason}</p>}
        </li>)}</ul>
        {finance && <div className="proc-inline ap-attempts">
          {selected.status === 'FAILED' && <Button variant="primary" onClick={() => setAction('retry')}>Retry payment</Button>}
          {!selected.reconciledAt && <Button onClick={() => setAction('reconcile')}>Reconcile payment</Button>}
        </div>}
      </>}
    </Modal>}
  </section>;
}

function PaymentState({ payment }: { payment: Payment }) {
  return <span className="proc-inline"><Badge tone={payment.status === 'SUCCESSFUL' ? 'success' : payment.status === 'FAILED' ? 'danger' : 'pending'}>
    {paymentStates[payment.status]}</Badge>{payment.reconciledAt && <Badge tone="success">Reconciled</Badge>}</span>;
}
