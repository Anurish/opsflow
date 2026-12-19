'use client';

import Link from 'next/link';
import { ArrowRight, CircleDollarSign, Clock3 } from 'lucide-react';
import { useState } from 'react';
import { api } from './data';
import { Heading } from './overview';
import { amount, useRead } from './procurement-data';
import { ActionForm, fieldText, Load } from './procurement-ui';
import { amountPattern, type Context, type Overview, type Policy } from './payables-data';
import { InvoicePage } from './payables-invoices';
import { PaymentHistory } from './payables-payments';
import { Button, Empty, Field, Modal, markDialogTrigger } from './ui';
import './payables.css';

export function Payables({ base, route, id, creating, overdue }: { base: string; route: string; id?: string; creating: boolean; overdue: boolean }) {
  const endpoint = base + '/payables';
  const [reload, setReload] = useState(0);
  const result = useRead<Context>(endpoint + '/context', reload);
  if (!result?.data) return <Load error={result?.error} retry={() => setReload(reload + 1)} />;
  if (route === 'supplier-invoices') return <InvoicePage endpoint={endpoint} context={result.data} id={id} create={creating} overdue={overdue} />;
  if (route === 'supplier-payments') return <PaymentHistory endpoint={endpoint} finance={result.data.finance} />;
  if (route === 'matching-policies') return <Policies endpoint={endpoint} configure={result.data.configure} />;
  return <PayableOverview endpoint={endpoint} />;
}

function PayableOverview({ endpoint }: { endpoint: string }) {
  const [reload, setReload] = useState(0);
  const result = useRead<Overview>(endpoint + '/overview', reload);
  const data = result?.data;
  return <>
    <Heading title="Accounts payable" detail="Track recognized supplier balances, due dates and simulated settlements.">
      <Link className="button button-primary" href="/app/supplier-invoices?new=1">New supplier invoice</Link>
    </Heading>
    {!data ? <Load error={result?.error} retry={() => setReload(reload + 1)} /> : <div className="ap-stack">
      <section className="panel proc-panel"><div className="proc-section-head"><h2>Outstanding by currency</h2>
        <Link className="text-link proc-inline" href="/app/supplier-invoices?overdue=1">Overdue invoices <ArrowRight size={15} /></Link></div>
        {!data.currencies.length ? <Empty title="No open payables" detail="Approved invoices with a remaining balance will appear here." /> :
          <div className="ap-currencies">{data.currencies.map(row => <article className="ap-currency" key={row.currency}>
            <h3>{row.currency}</h3>
            <dl className="proc-facts"><div><dt>Outstanding</dt><dd className="metric-value">{amount(row.currency, row.outstanding)}</dd></div>
              <div><dt>Pending settlement</dt><dd>{amount(row.currency, row.held)}</dd></div>
              <div><dt>Overdue</dt><dd>{amount(row.currency, row.overdue)} · {row.overdueCount} invoices</dd></div>
              <div><dt>Open invoices</dt><dd>{row.openCount}</dd></div>
            </dl>
          </article>)}</div>}
      </section>
      <div className="ap-currencies">
        <Link className="panel metric" href="/app/supplier-invoices"><span className="metric-icon"><Clock3 size={17} aria-hidden="true" /></span>
          <strong>Supplier invoices</strong><span>{data.disputed} disputed</span>
        </Link>
        <Link className="panel metric" href="/app/supplier-payments"><span className="metric-icon"><CircleDollarSign size={17} aria-hidden="true" /></span>
          <strong>Transaction history</strong><span>Simulated payments and reconciliation</span>
        </Link>
      </div>
    </div>}
  </>;
}

function Policies({ endpoint, configure }: { endpoint: string; configure: boolean }) {
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<Policy | 'new'>();
  const result = useRead<Policy[]>(endpoint + '/policies', reload);
  const close = () => setEditing(undefined);
  const item = editing === 'new' ? undefined : editing;
  return <>
    <Heading title="Matching policies" detail="Set allowable unit price variance and tax per currency. Quantity and acceptance rules apply to every invoice.">
      {configure && <Button variant="primary" onClick={event => { markDialogTrigger(event.currentTarget); setEditing('new'); }}>Set currency policy</Button>}
    </Heading>
    {!result?.data ? <Load error={result?.error} retry={() => setReload(reload + 1)} /> :
      <section className="panel proc-panel" aria-label="Currency policies">
        {!result.data.length ? <Empty title="No currency policies" detail="The default requires exact prices and zero tax." /> :
          <ul className="proc-info-list">{result.data.map(policy => <li key={policy.currency}><div className="proc-section-head">
            <div><strong>{policy.currency}</strong><p className="proc-caption">Unit price variance {policy.priceTolerance} · Maximum tax {policy.taxTolerance}</p></div>
            {configure && <Button onClick={event => { markDialogTrigger(event.currentTarget); setEditing(policy); }}>Edit {policy.currency}</Button>}
          </div></li>)}</ul>}
      </section>}
    {editing && <Modal title="Matching policy" detail="Values are absolute amounts in the selected currency." onClose={close}>
      <ActionForm label="Save matching policy" close={close} save={async fields => {
        await api(endpoint + '/policies', 'POST', { currency: fieldText(fields, 'currency'),
          priceTolerance: fieldText(fields, 'price'), taxTolerance: fieldText(fields, 'tax') });
        close(); setReload(reload + 1);
      }}>
        <Field label="Currency code"><input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} defaultValue={item?.currency} readOnly={Boolean(item)} /></Field>
        <Field label="Maximum unit price variance"><input name="price" required pattern={amountPattern} inputMode="decimal" defaultValue={item?.priceTolerance ?? '0'} /></Field>
        <Field label="Maximum invoice tax"><input name="tax" required pattern={amountPattern} inputMode="decimal" defaultValue={item?.taxTolerance ?? '0'} /></Field>
      </ActionForm>
    </Modal>}
  </>;
}
