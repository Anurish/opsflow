'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Clock3, Download, Plus } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { api } from './data';
import { Heading } from './overview';
import { amount, day, requestLabel, timestamp, usePage, useRead, type Option } from './procurement-data';
import { ActionForm, Badge, fieldText, Load, Options, RecordList } from './procurement-ui';
import { orderStatuses, type Eligible, type Order, type OrderDetail, type OrderStatus, type PurchasingContext, type Receipt, type Warehouse } from './purchasing-data';
import { workspacePath } from './routes';
import { ServiceAcceptance } from './service-acceptance';
import { Button, Field, Modal, markDialogTrigger } from './ui';

const route = workspacePath('purchase-orders');
export const orderLink = (id: string) => route + '?id=' + id;
const statusTone = (status: OrderStatus) => status === 'RECEIVED' || status === 'CLOSED' ? 'success'
  : status === 'PARTIALLY_RECEIVED' ? 'pending' : undefined;
const statusTag = (status: OrderStatus) => <Badge tone={statusTone(status)}>{orderStatuses[status]}</Badge>;
const qtyPattern = '(0|[1-9][0-9]{0,9})([.][0-9]{1,3})?';

export function WarehousePicker({ endpoint, value, change, label = 'Warehouse' }: {
  endpoint: string; value?: Option; change: (value?: Option) => void; label?: string;
}) {
  return <section className="proc-fieldset stack"><h3>{label}</h3>
    {value ? <div className="proc-inline"><strong>{value.name}</strong><Button onClick={() => change(undefined)} aria-label={'Change ' + label.toLowerCase()}>Change</Button></div>
      : <Options<Warehouse> endpoint={endpoint + '/warehouses'} label={label} filters={{ active: 'true' }}
        describe={item => item.code + ' · ' + item.address} select={change} />}
  </section>;
}

export function OrdersPage({ endpoint, context, id, create, supplierId }: {
  endpoint: string; context: PurchasingContext; id?: string; create: boolean; supplierId?: string;
}) {
  if (create && context.purchase) return <CreateOrder endpoint={endpoint} />;
  if (id) return <OrderScreen endpoint={endpoint} id={id} />;
  return <OrderList endpoint={endpoint} context={context} supplierId={supplierId} />;
}

function OrderList({ endpoint, context, supplierId }: { endpoint: string; context: PurchasingContext; supplierId?: string }) {
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState('');
  const view = usePage<Order>(endpoint + '/orders', reload, {
    ...(supplierId ? { supplierId } : {}), ...(status ? { status } : {})
  }, 'desc');
  return <>
    <Heading title="Purchase orders" detail="Track supplier orders, deliveries and remaining commitments.">
      {context.purchase && <Link href={route + '?new=1'} className="button button-primary"><Plus size={16} /> New purchase order</Link>}
    </Heading>
    <RecordList title="Purchase orders" view={view} reload={() => setReload(reload + 1)} columns={['Supplier', 'Order total', 'Status']}
      sortLabel="Order date" empty="No purchase orders found" filters={<>
        <select aria-label="Filter order status" value={status} onChange={event => { setStatus(event.target.value); view.setPage(1); }}>
          <option value="">All statuses</option>{Object.entries(orderStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {supplierId && <Link className="button button-neutral" href={route}>Clear supplier filter</Link>}
      </>} render={order => <>
        <td><strong>{order.number}</strong><span className="proc-caption">{day(order.createdAt)} · {order.departmentName}</span>
          <div className="mobile-summary">{order.supplierName} · {amount(order.currency, order.total)} {statusTag(order.status)}</div></td>
        <td className="wide-column">{order.supplierName}</td><td className="wide-column proc-number">{amount(order.currency, order.total)}</td>
        <td className="wide-column">{statusTag(order.status)}</td>
        <td><Link href={orderLink(order.id)} className="button button-ghost icon-button" aria-label={'View ' + order.number}><ArrowRight size={16} /></Link></td>
      </>} />
  </>;
}

function CreateOrder({ endpoint }: { endpoint: string }) {
  const [requisition, setRequisition] = useState<Eligible>();
  const [warehouse, setWarehouse] = useState<Option>();
  const router = useRouter();
  return <>
    <Link className="text-link proc-back" href={route}><ArrowLeft size={15} /> Purchase orders</Link>
    <Heading title="New purchase order" detail="Choose an approved requisition and a delivery warehouse." />
    <section className="panel proc-panel proc-editor">
      <ActionForm label="Create draft order" save={async () => {
        if (!requisition || !warehouse) throw new Error('Select a requisition and destination warehouse.');
        const order = await api<Order>(endpoint + '/orders', 'POST', { requisitionId: requisition.id, warehouseId: warehouse.id });
        router.push(orderLink(order.id));
      }}>
        <section className="proc-fieldset stack"><h3>Approved requisition</h3>
          {requisition ? <div className="proc-inline"><strong>{requestLabel(requisition.id)} · {requisition.supplier.name}</strong>
            <Badge>{amount(requisition.currency, requisition.total)}</Badge>
            <Button onClick={() => setRequisition(undefined)}>Change requisition</Button></div>
            : <Options<Eligible> endpoint={endpoint + '/eligible'} label="Approved requisitions"
              title={item => requestLabel(item.id) + ' · ' + item.supplier.name}
              describe={item => item.department.name + ' · ' + item.requesterName + ' · ' + amount(item.currency, item.total)} select={setRequisition} />}
        </section>
        <WarehousePicker endpoint={endpoint} value={warehouse} change={setWarehouse} label="Destination warehouse" />
      </ActionForm>
    </section>
  </>;
}

const eventLabels: Record<string, string> = { order_created: 'Draft order created', order_issued: 'Order issued',
  order_partially_received: 'Partial delivery confirmed', order_received: 'Final delivery confirmed', order_closed: 'Order closed', order_cancelled: 'Order cancelled', service_accepted: 'Service accepted' };
const actions = { issue: 'Issue order', close: 'Close order', cancel: 'Cancel order', receive: 'Record goods receipt' } as const;
type Action = keyof typeof actions;

function OrderScreen({ endpoint, id }: { endpoint: string; id: string }) {
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState<Action>();
  const path = endpoint + '/orders/' + id;
  const result = useRead<OrderDetail>(path, revision);
  const order = result?.data;
  const retry = () => setRevision(value => value + 1);
  const close = () => setAction(undefined);
  function open(event: MouseEvent<HTMLButtonElement>, action: Action) {
    markDialogTrigger(event.currentTarget);
    setAction(action);
  }
  const done = () => { close(); retry(); };

  return <>
    <Link className="text-link proc-back" href={route}><ArrowLeft size={15} /> Purchase orders</Link>
    <Heading title={order?.number ?? 'Purchase order'} detail={order && order.supplierName + ' · ' + order.departmentName}>
      {order && <div className="proc-inline">
        {statusTag(order.status)}
        <a href={'/api' + path + '/pdf'} className="button button-neutral" download><Download size={15} /> Download PDF</a>
        {(['issue', 'receive'] as const).map(value => order.permissions[value] && (value !== 'receive' || order.lines.some(line => line.kind !== 'SERVICE' && line.outstanding !== '0')) && <Button key={value} variant="primary"
          onClick={event => open(event, value)}>{actions[value]}</Button>)}
      </div>}
    </Heading>
    {!order ? <Load error={result?.error} retry={retry} /> : <>
      <div className="proc-layout proc-request-layout">
        <div className="proc-stack">
          <section className="panel proc-panel"><h2>Order details</h2>
            <dl className="proc-facts proc-form-grid three">
              <div><dt>Order total</dt><dd>{amount(order.currency, order.total)}</dd></div>
              <div><dt>Accepted value</dt><dd className="proc-available">{amount(order.currency, order.receivedValue)}</dd></div>
              <div><dt>Released commitment</dt><dd>{amount(order.currency, order.releasedValue)}</dd></div>
              <div><dt>Required delivery</dt><dd>{day(order.deliveryDate)}</dd></div>
              <div><dt>Ship to</dt><dd>{order.shipToName}</dd><dd className="proc-address">{order.shipToAddress}</dd></div>
              <div><dt>Payment terms</dt><dd>{order.paymentTerms || '—'}</dd></div>
            </dl>
            <div className="proc-inline">
              <Link className="text-link" href={workspacePath('requisitions') + '?id=' + order.requisitionId}>{requestLabel(order.requisitionId)}</Link>
              {order.permissions.close && <Button onClick={event => open(event, 'close')}>{actions.close}</Button>}
              {order.permissions.cancel && <Button onClick={event => open(event, 'cancel')}>{actions.cancel}</Button>}
            </div>
          </section>
          <section className="panel directory-panel"><div className="panel-heading"><h2>Order lines</h2></div><LineTable order={order} /></section>
        </div>
        <section className="panel proc-panel"><h2>Order timeline</h2>
          <ol className="proc-timeline">{order.history.map(event => <li key={event.id}>
            <span className="proc-stage-icon"><Clock3 size={15} aria-hidden="true" /></span><div>
              <strong>{eventLabels[event.action] ?? event.action}</strong><p className="proc-caption">{timestamp(event.createdAt)}</p>
              {(event.details.reference || event.details.reason) && <p className="proc-comment">{event.details.reference || event.details.reason}</p>}
            </div>
          </li>)}</ol>
        </section>
      </div>
      <div className="purchasing-receipts"><ServiceAcceptance endpoint={endpoint.replace(/\/purchasing$/, '/payables')} order={order} changed={retry} /></div>
      <ReceiptHistory path={path} revision={revision} />
      {action === 'receive' && <ReceiptEditor endpoint={endpoint} order={order} path={path} close={close} done={done} />}
      {action && action !== 'receive' && <Modal title={actions[action]} detail={action === 'close'
        ? 'Close ' + order.number + ' and release the unused commitment.' : action === 'cancel'
          ? 'Cancel ' + order.number + ' and release its commitment.' : 'Issue ' + order.number + ' and open it for warehouse receipt.'} onClose={close}>
        <ActionForm label={actions[action]} close={close} danger={action === 'cancel'} save={async fields => {
          await api(path + '/transition', 'POST', { action, revision: order.revision, reason: fieldText(fields, 'reason') });
          done();
        }}>{action !== 'issue' && <Field label="Reason"><textarea name="reason" rows={3} required maxLength={1000} /></Field>}</ActionForm>
      </Modal>}
    </>}
  </>;
}

function LineTable({ order }: { order: OrderDetail }) {
  return <div className="table-scroll" role="region" tabIndex={0} aria-label="Order lines table">
    <table className="order-line-table"><thead><tr><th scope="col">Item</th><th className="wide-column" scope="col">Ordered</th>
      <th className="wide-column" scope="col">Accepted</th><th className="wide-column" scope="col">Damaged</th><th className="wide-column" scope="col">Rejected</th>
      <th scope="col">Outstanding</th></tr></thead>
      <tbody>{order.lines.map(line => <tr key={line.position}><td><strong>{line.name}</strong>
        <span className="proc-caption">{line.sku} · {amount(order.currency, line.unitPrice)} / {line.unit} · {line.stockTracked ? 'Stock item' : 'Non-stock'}</span>
        <div className="mobile-summary">{line.quantity} ordered · {line.accepted} accepted · {line.damaged} damaged · {line.rejected} rejected</div></td>
        <td className="wide-column">{line.quantity}</td><td className="wide-column">{line.accepted}</td><td className="wide-column">{line.damaged}</td>
        <td className="wide-column">{line.rejected}</td><td className="proc-number">{line.outstanding} {line.unit}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function ReceiptEditor({ endpoint, order, path, close, done }: {
  endpoint: string; order: OrderDetail; path: string; close: () => void; done: () => void;
}) {
  const [warehouse, setWarehouse] = useState<Option | undefined>({ id: order.warehouseId, name: order.shipToName });
  const [requestKey] = useState(() => crypto.randomUUID());
  const lines = order.lines.filter(line => line.kind !== 'SERVICE' && line.outstanding !== '0');
  const today = new Date().toISOString().slice(0, 10);
  return <Modal title="Record goods receipt" detail={order.number} onClose={close} side>
    <ActionForm label="Confirm receipt" close={close} save={async fields => {
      if (!warehouse) throw new Error('Select the receiving warehouse.');
      const receiptLines = lines.map(({ position }) => ({ position, accepted: fieldText(fields, 'a' + position) || '0',
        damaged: fieldText(fields, 'd' + position) || '0', rejected: fieldText(fields, 'r' + position) || '0' }))
        .filter(line => /[1-9]/.test(line.accepted + line.damaged + line.rejected));
      if (!receiptLines.length) throw new Error('Enter delivered quantities on at least one line.');
      await api(path + '/receipts', 'POST', { requestKey, warehouseId: warehouse.id, reference: fieldText(fields, 'reference'),
        receiptDate: fieldText(fields, 'receiptDate'), notes: fieldText(fields, 'notes'), lines: receiptLines });
      done();
    }}>
      <Field label="Delivery reference"><input name="reference" required maxLength={120} autoFocus /></Field>
      <Field label="Receipt date"><input name="receiptDate" type="date" required defaultValue={today} min={order.issuedAt?.slice(0, 10)} max={today} /></Field>
      <WarehousePicker endpoint={endpoint} value={warehouse} change={setWarehouse} label="Receiving warehouse" />
      {lines.map(line => <fieldset className="proc-fieldset stack" key={line.position}><legend>{line.name} · {line.sku}</legend>
        <p className="muted">{line.outstanding} {line.unit} outstanding</p>
        <div className="proc-form-grid three">{(['Accepted', 'Damaged', 'Rejected'] as const).map(label =>
          <Field key={label} label={label + ' for ' + line.sku + ' (line ' + (line.position + 1) + ')'}>
            <input name={label[0].toLowerCase() + line.position} inputMode="decimal" pattern={qtyPattern} placeholder="0" />
          </Field>)}</div>
      </fieldset>)}
      <Field label="Receipt notes"><textarea name="notes" rows={3} maxLength={1000} /></Field>
    </ActionForm>
  </Modal>;
}

function ReceiptHistory({ path, revision }: { path: string; revision: number }) {
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<Receipt>();
  const view = usePage<Receipt>(path + '/receipts', revision + reload, {}, 'desc');
  return <div className="purchasing-receipts">
    <RecordList title="Goods receipts" view={view} reload={() => setReload(reload + 1)} columns={['Warehouse', 'Confirmed by']} sortLabel="Goods receipt history"
      empty="No goods receipts recorded" render={receipt => <>
        <td><strong>{receipt.reference}</strong><span className="proc-caption">{day(receipt.receiptDate)} · {receipt.lines.length} line{receipt.lines.length === 1 ? '' : 's'}</span>
          <div className="mobile-summary">{receipt.warehouseName} · {receipt.receivedBy}</div></td>
        <td className="wide-column">{receipt.warehouseName}</td><td className="wide-column">{receipt.receivedBy}</td>
        <td><Button variant="ghost" aria-label={'View receipt ' + receipt.reference} onClick={event => {
          markDialogTrigger(event.currentTarget); setSelected(receipt);
        }}>View</Button></td>
      </>} />
    {selected && <Modal title={'Receipt ' + selected.reference} detail={day(selected.receiptDate) + ' · ' + selected.warehouseName}
      onClose={() => setSelected(undefined)} side>
      <p className="muted">Confirmed by {selected.receivedBy}</p>
      <ul className="proc-info-list purchasing-receipt-lines">{selected.lines.map(line => <li key={line.position}>
        <strong>{line.orderLine.name}</strong><span className="proc-caption">{line.orderLine.sku} · {line.orderLine.unit}</span>
        <span>{line.accepted} accepted · {line.damaged} damaged · {line.rejected} rejected</span>
      </li>)}</ul>
      {selected.notes && <p className="proc-comment">{selected.notes}</p>}
    </Modal>}
  </div>;
}
