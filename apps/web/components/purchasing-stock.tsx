'use client';

import Link from 'next/link';
import { AlertTriangle, ArrowRight, Plus } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { api } from './data';
import { Heading } from './overview';
import { timestamp, usePage, type Option } from './procurement-data';
import { ActionForm, Badge, fieldText, Options, RecordList } from './procurement-ui';
import { movementKinds, type Operation, type PurchasingContext, type Stock, type StockItem, type Warehouse } from './purchasing-data';
import { WarehousePicker } from './purchasing-orders';
import { workspacePath } from './routes';
import { Button, Field, Modal, markDialogTrigger } from './ui';

const stockPath = workspacePath('inventory');
const movementPath = workspacePath('stock-movements');
const quantityPattern = '(0|[1-9][0-9]{0,9})([.][0-9]{1,3})?';

export function WarehousesPage({ endpoint, context }: { endpoint: string; context: PurchasingContext }) {
  const [reload, setReload] = useState(0);
  const [active, setActive] = useState('');
  const [editor, setEditor] = useState<Warehouse | 'new'>();
  const path = endpoint + '/warehouses';
  const view = usePage<Warehouse>(path, reload, active ? { active } : {});
  const existing = editor === 'new' ? undefined : editor;
  const close = () => setEditor(undefined);

  function open(event: MouseEvent<HTMLButtonElement>, target: Warehouse | 'new') {
    markDialogTrigger(event.currentTarget); setEditor(target);
  }

  return <>
    <Heading title="Warehouses" detail="Manage receiving destinations and stock locations.">
      {context.warehouses && <Button variant="primary" onClick={event => open(event, 'new')}><Plus size={16} /> New warehouse</Button>}
    </Heading>
    <RecordList title="Warehouses" view={view} reload={() => setReload(reload + 1)} columns={['Address', 'Status']}
      sortLabel="Warehouse name" empty="No warehouses found" filters={<select aria-label="Filter warehouse status" value={active}
        onChange={event => { setActive(event.target.value); view.setPage(1); }}>
        <option value="">All locations</option><option value="true">Active</option><option value="false">Inactive</option>
      </select>} render={item => <>
        <td><strong>{item.name}</strong><span className="proc-caption">{item.code}</span>
          <div className="mobile-summary">{item.address} <Badge tone={item.active ? 'success' : undefined}>{item.active ? 'Active' : 'Inactive'}</Badge></div></td>
        <td className="wide-column proc-address">{item.address}</td><td className="wide-column"><Badge tone={item.active ? 'success' : undefined}>{item.active ? 'Active' : 'Inactive'}</Badge></td>
        <td><div className="proc-inline">
          <Link className="button button-ghost icon-button" href={stockPath + '?warehouse=' + item.id} aria-label={'View stock at ' + item.name}><ArrowRight size={16} /></Link>
          {context.warehouses && <Button variant="ghost" aria-label={'Edit ' + item.name} onClick={event => open(event, item)}>Edit</Button>}
        </div></td>
      </>} />
    {editor && <Modal title={existing ? 'Edit warehouse' : 'New warehouse'} detail={existing?.name ?? 'Add a location for goods receipts and transfers.'} onClose={close} side>
      <ActionForm label="Save warehouse" close={close} save={async fields => {
        await api(path + (existing ? '/' + existing.id : ''), existing ? 'PATCH' : 'POST', {
          code: fieldText(fields, 'code'), name: fieldText(fields, 'name'), address: fieldText(fields, 'address'), active: fields.get('active') === 'true'
        });
        close(); setReload(reload + 1);
      }}>
        <Field label="Warehouse name"><input name="name" required maxLength={120} defaultValue={existing?.name} autoFocus /></Field>
        <Field label="Warehouse code"><input name="code" required maxLength={25} defaultValue={existing?.code}
          pattern="[A-Za-z0-9]{1,12}([\-][A-Za-z0-9]{1,12})?" /></Field>
        <Field label="Warehouse address"><textarea name="address" rows={4} required maxLength={1000} defaultValue={existing?.address} /></Field>
        <Field label="Status"><select name="active" defaultValue={String(existing?.active ?? true)}>
          <option value="true">Active</option><option value="false">Inactive</option>
        </select></Field>
      </ActionForm>
    </Modal>}
  </>;
}

type StockAction = { kind: 'threshold' | 'transfer' | 'adjustment'; stock?: Stock };
const actionLabels = { threshold: 'Set low-stock threshold', transfer: 'Transfer stock', adjustment: 'Adjust stock' };

export function StockPage({ endpoint, procurement, context, warehouseId, itemId, low }: {
  endpoint: string; procurement: string; context: PurchasingContext; warehouseId?: string; itemId?: string; low: boolean;
}) {
  const [reload, setReload] = useState(0);
  const [action, setAction] = useState<StockAction>();
  const view = usePage<Stock>(endpoint + '/inventory', reload, { ...(low ? { low: 'true' } : {}),
    ...(warehouseId ? { warehouseId } : {}), ...(itemId ? { itemId } : {}) });
  const manage = context.receive || context.warehouses;
  const close = () => setAction(undefined);

  function pick(event: MouseEvent<HTMLButtonElement>, action: StockAction) {
    markDialogTrigger(event.currentTarget); setAction(action);
  }
  const scopeQuery = new URLSearchParams({ ...(warehouseId ? { warehouse: warehouseId } : {}), ...(itemId ? { item: itemId } : {}) });
  const fullQuery = scopeQuery.size ? '?' + scopeQuery : '';
  const lowQuery = fullQuery ? fullQuery + '&low=1' : '?low=1';

  return <>
    <Heading title={low ? 'Low-stock alerts' : 'Inventory overview'}
      detail={low ? 'Review items below their replenishment threshold.' : 'View on-hand stock and replenishment thresholds by warehouse.'}>
      <div className="proc-inline">
        {manage && <Button onClick={event => pick(event, { kind: 'threshold' })}>{actionLabels.threshold}</Button>}
        {context.receive && <>
          <Button onClick={event => pick(event, { kind: 'adjustment' })}>{actionLabels.adjustment}</Button>
          <Button variant="primary" onClick={event => pick(event, { kind: 'transfer' })}>{actionLabels.transfer}</Button>
        </>}
      </div>
    </Heading>
    <div className="purchasing-tabs proc-inline">
      <Link className={'button ' + (low ? 'button-neutral' : 'button-primary')} aria-current={low ? undefined : 'page'} href={stockPath + fullQuery}>All stock</Link>
      <Link className={'button ' + (low ? 'button-primary' : 'button-neutral')} aria-current={low ? 'page' : undefined} href={stockPath + lowQuery}>
        <AlertTriangle size={15} /> Low-stock alerts
      </Link>
      {!!scopeQuery.size && <Link className="text-link" href={stockPath + (low ? '?low=1' : '')}>Clear location and item filters</Link>}
    </div>
    <RecordList title={low ? 'Low-stock items' : 'Stock balances'} view={view} reload={() => setReload(reload + 1)}
      columns={['Warehouse', 'On hand', 'Threshold', 'Status']} sortLabel="Item name" empty={low ? 'No low-stock alerts' : 'No stock balances found'}
      render={stock => <>
        <td><strong>{stock.item.name}</strong><span className="proc-caption">{stock.item.sku}</span>
          <div className="mobile-summary">{stock.warehouse.name} · {stock.quantity} {stock.item.unit} on hand
            {stock.threshold && <> · threshold {stock.threshold}</>} {stock.low && <Badge tone="pending">Low stock</Badge>}</div></td>
        <td className="wide-column">{stock.warehouse.name}</td><td className="wide-column proc-number">{stock.quantity} {stock.item.unit}</td>
        <td className="wide-column proc-number">{stock.threshold ?? '—'}</td>
        <td className="wide-column">{stock.low ? <Badge tone="pending">Low stock</Badge> : <Badge tone="success">On track</Badge>}</td>
        <td><div className="proc-inline">
          <Link className="button button-ghost icon-button" href={movementPath + '?warehouse=' + stock.warehouse.id + '&item=' + stock.item.id}
            aria-label={'View movements for ' + stock.item.name}><ArrowRight size={16} /></Link>
          {manage && stock.warehouse.active && <Button variant="ghost" aria-label={'Set threshold for ' + stock.item.name}
            onClick={event => pick(event, { kind: 'threshold', stock })}>Threshold</Button>}
        </div></td>
      </>} />
    {action && <StockEditor endpoint={endpoint} procurement={procurement} action={action} close={close} done={() => { close(); setReload(reload + 1); }} />}
  </>;
}

function StockEditor({ endpoint, procurement, action, close, done }: {
  endpoint: string; procurement: string; action: StockAction; close: () => void; done: () => void;
}) {
  const [item, setItem] = useState<Option | undefined>(action.stock?.item);
  const [warehouse, setWarehouse] = useState<Option | undefined>(action.stock?.warehouse);
  const [destination, setDestination] = useState<Option>();
  const [requestKey] = useState(() => crypto.randomUUID());
  const transfer = action.kind === 'transfer';
  const threshold = action.kind === 'threshold';
  return <Modal title={actionLabels[action.kind]} detail={action.stock?.item.name ?? (threshold
    ? 'Configure the minimum on-hand quantity for one warehouse.' : 'Record the item, location and reason for the change.')} onClose={close} side>
    <ActionForm label={threshold ? 'Save threshold' : transfer ? 'Confirm transfer' : 'Record adjustment'} close={close} save={async fields => {
      if (!item || !warehouse || (transfer && !destination)) throw new Error('Select the stock item and warehouse locations.');
      if (threshold) {
        await api(endpoint + '/thresholds', 'POST', { itemId: item.id, warehouseId: warehouse.id, threshold: fieldText(fields, 'threshold') || null });
      } else {
        const data = { itemId: item.id, requestKey, quantity: fieldText(fields, 'quantity'), reason: fieldText(fields, 'reason') };
        if (transfer) await api(endpoint + '/transfers', 'POST', { ...data, from: warehouse.id, to: destination!.id });
        else await api(endpoint + '/adjustments', 'POST', { ...data, warehouseId: warehouse.id, direction: fieldText(fields, 'direction') });
      }
      done();
    }}>
      <section className="proc-fieldset stack"><h3>Stock item</h3>
        {item ? <div className="proc-inline"><strong>{item.name}</strong><Button onClick={() => setItem(undefined)}>Change item</Button></div> :
          <Options<StockItem> endpoint={procurement + '/catalogue'} label="Stock items" filters={{ stockTracked: 'true' }}
            describe={value => value.sku + ' · ' + value.unit} select={setItem} />}
      </section>
      <WarehousePicker endpoint={endpoint} value={warehouse} change={setWarehouse} label={transfer ? 'Source warehouse' : 'Warehouse'} />
      {transfer && <WarehousePicker endpoint={endpoint} value={destination} change={setDestination} label="Destination warehouse" />}
      {threshold ? <Field label="Low-stock threshold" hint="Leave empty to turn off alerts for this item and warehouse.">
        <input name="threshold" defaultValue={action.stock?.threshold ?? ''} inputMode="decimal" pattern={quantityPattern} />
      </Field> : <>
        {!transfer && <Field label="Adjustment direction"><select name="direction"><option value="increase">Increase stock</option>
          <option value="decrease">Decrease stock</option></select></Field>}
        <Field label="Quantity"><input name="quantity" required inputMode="decimal" pattern={quantityPattern} /></Field>
        <Field label="Reason"><textarea name="reason" rows={3} required maxLength={1000} /></Field>
      </>}
    </ActionForm>
  </Modal>;
}

export function MovementsPage({ endpoint, warehouseId, itemId }: { endpoint: string; warehouseId?: string; itemId?: string }) {
  const [reload, setReload] = useState(0);
  const [kind, setKind] = useState('');
  const [selected, setSelected] = useState<Operation>();
  const view = usePage<Operation>(endpoint + '/movements', reload, { ...(kind ? { kind } : {}),
    ...(warehouseId ? { warehouseId } : {}), ...(itemId ? { itemId } : {}) }, 'desc');
  return <>
    <Heading title="Stock movements" detail="Trace stock receipts, transfers and adjustments." />
    <RecordList title="Stock movements" view={view} reload={() => setReload(reload + 1)}
      columns={['Recorded by', 'Reason', 'Entries']} sortLabel="Movement date" empty="No movements found" filters={<>
        <select aria-label="Filter movement type" value={kind} onChange={event => { setKind(event.target.value); view.setPage(1); }}>
          <option value="">All movements</option>{Object.entries(movementKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {(itemId || warehouseId) && <Link className="text-link" href={movementPath}>Clear location and item filters</Link>}
      </>} render={operation => <>
        <td><strong>{movementKinds[operation.kind]}</strong><span className="proc-caption">{timestamp(operation.createdAt)}</span>
          <div className="mobile-summary">{operation.actorName} · {operation.reason}</div></td>
        <td className="wide-column">{operation.actorName}</td><td className="wide-column proc-copy">{operation.reason}</td>
        <td className="wide-column">{operation.movements.length}</td>
        <td><Button variant="ghost" aria-label={'View ' + movementKinds[operation.kind] + ' entries'} onClick={event => {
          markDialogTrigger(event.currentTarget); setSelected(operation);
        }}>View</Button></td>
      </>} />
    {selected && <Modal title={movementKinds[selected.kind]} detail={selected.actorName + ' · ' + timestamp(selected.createdAt)}
      onClose={() => setSelected(undefined)} side>
      <p className="proc-comment">{selected.reason}</p>
      <ul className="proc-info-list purchasing-receipt-lines">{selected.movements.map(move => <li key={move.balance.warehouse.id + '/' + move.balance.item.id}>
        <strong>{move.balance.item.name} · {move.balance.item.sku}</strong>
        <span>{move.balance.warehouse.name} · {move.delta.startsWith('-') ? '' : '+'}{move.delta} {move.balance.item.unit}</span>
        <span className="proc-caption">{move.balanceAfter} {move.balance.item.unit} after movement</span>
      </li>)}</ul>
    </Modal>}
  </>;
}
