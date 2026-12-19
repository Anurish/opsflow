'use client';

import { useState } from 'react';
import { api } from './data';
import { qtyPattern } from './payables-data';
import { day } from './procurement-data';
import { ActionForm, fieldText } from './procurement-ui';
import type { OrderDetail } from './purchasing-data';
import { Button, Field, Modal, markDialogTrigger } from './ui';

export function ServiceAcceptance({ endpoint, order, changed }: { endpoint: string; order: OrderDetail; changed: () => void }) {
  const [open, setOpen] = useState(false);
  const lines = order.lines.filter(line => line.kind === 'SERVICE');
  const close = () => setOpen(false);
  if (!lines.length) return null;
  return <section className="panel proc-panel ap-subhead"><div className="proc-section-head"><h2>Service acceptance</h2>
    {order.permissions.acceptService && <Button variant="primary" onClick={event => {
      markDialogTrigger(event.currentTarget); setOpen(true);
    }}>Record service acceptance</Button>}</div>
    {order.serviceAcceptances.length ? <ul className="proc-info-list">{order.serviceAcceptances.map(record => <li key={record.id}>
      <strong>{record.reference} · {lines.find(line => line.position === record.position)?.name}</strong>
      <span>{record.quantity} accepted · {day(record.acceptedOn)}</span><span className="proc-caption">{record.reason}</span>
    </li>)}</ul> : <p className="muted">Record completion before matching a service invoice.</p>}
    {open && <Modal title="Record service acceptance" detail={order.number + ' · Confirm completed work against a service line.'} onClose={close}>
      <ActionForm label="Confirm service acceptance" close={close} save={async fields => {
        await api(endpoint + '/orders/' + order.id + '/service-acceptances', 'POST', {
          position: Number(fieldText(fields, 'position')), quantity: fieldText(fields, 'quantity'), reference: fieldText(fields, 'reference'),
          acceptedOn: fieldText(fields, 'acceptedOn'), reason: fieldText(fields, 'reason')
        });
        close(); changed();
      }}>
        <Field label="Service line"><select name="position">{lines.map(line => <option key={line.position} value={line.position}>{line.name} · {line.sku}</option>)}</select></Field>
        <Field label="Accepted quantity"><input name="quantity" inputMode="decimal" pattern={qtyPattern} required /></Field>
        <Field label="Acceptance reference"><input name="reference" maxLength={120} required /></Field>
        <Field label="Acceptance date"><input type="date" name="acceptedOn" required defaultValue={new Date().toISOString().slice(0, 10)} /></Field>
        <Field label="Evidence or reason"><textarea name="reason" minLength={3} maxLength={1000} required rows={3} /></Field>
      </ActionForm>
    </Modal>}
  </section>;
}
