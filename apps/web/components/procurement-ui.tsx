'use client';

import { Search } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Page } from './data';
import { usePage, type Option } from './procurement-data';
import { Button, Empty, ErrorBox, Field, Modal, Pagination, Skeleton, SortHeading } from './ui';

export function Load({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div className="retry-panel"><ErrorBox message={error} /><Button onClick={retry}>Retry</Button></div> : <Skeleton />;
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'success' | 'pending' | 'danger' }) {
  return <span className={'status procurement-badge' + (tone ? ' procurement-' + tone : '')}>{children}</span>;
}

export function RecordList<T extends { id: string }>({ title, view, reload, filters, columns, sortLabel, render, empty, sortHeading = true }: {
  title: string; view: ReturnType<typeof usePage<T>>; reload: () => void; filters?: ReactNode; columns: string[];
  sortLabel: string; sortHeading?: boolean; render: (item: T) => ReactNode; empty: string;
}) {
  const data = view.result?.data;
  return <section className="panel directory-panel procurement-list" aria-label={title}>
    <div className="table-tools">
      <label className="table-search"><Search size={16} aria-hidden="true" />
        <input aria-label={'Search ' + title.toLowerCase()} placeholder={'Search ' + title.toLowerCase()} value={view.search}
          maxLength={120} onChange={event => view.changeSearch(event.target.value)} />
      </label>
      {filters}
      <span className="table-total" aria-live="polite">{data ? data.total + (data.total === 1 ? ' result' : ' results') : ''}</span>
    </div>
    {!data ? <Load error={view.result?.error} retry={reload} /> : <>
      <div className="table-scroll" role="region" aria-label={title + ' table'} tabIndex={0}>
        <table><thead><tr>{sortHeading ? <SortHeading label={sortLabel} order={view.order} onSort={view.toggleOrder} /> : <th scope="col">{sortLabel}</th>}
          {columns.map(column => <th className="wide-column" scope="col" key={column}>{column}</th>)}
          <th scope="col" className="proc-actions"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{data.items.map(item => <tr key={item.id}>{render(item)}</tr>)}</tbody>
        </table>
      </div>
      {!data.items.length && <Empty title={data.total ? 'No results on this page' : empty} detail={data.total ? 'Go back to see earlier results.' : 'Adjust the filters or search to find other records.'} />}
      {data.total > 0 && <Pagination page={data.page} limit={data.limit} total={data.total} change={view.setPage} />}
    </>}
  </section>;
}

export const fieldText = (fields: FormData, name: string) => String(fields.get(name) ?? '');
export const moneyPattern = '(0|[1-9][0-9]{0,7})([.][0-9]{1,4})?';
export const quantityPattern = '(0|[1-9][0-9]{0,5})([.][0-9]{1,3})?';

export function AmountInput({ name, value, onChange }: { name?: string; value?: string; onChange?: (value: string) => void }) {
  return <input name={name} required inputMode="decimal" pattern={moneyPattern} title="Enter up to four decimal places."
    defaultValue={onChange ? undefined : value} value={onChange ? value : undefined} onChange={onChange && (event => onChange(event.target.value))} />;
}

export function CurrencyInput({ defaultValue, value, onChange }: { defaultValue?: string; value?: string; onChange?: (value: string) => void }) {
  return <Field label="Currency" hint="Three-letter currency code"><input name="currency" defaultValue={defaultValue} value={value} required
    maxLength={3} pattern="[A-Za-z]{3}" onChange={onChange && (event => onChange(event.target.value.toUpperCase()))} className="currency-input" /></Field>;
}

export function DepartmentInput({ departments, initial, frozen }: { departments: Option[]; initial?: string | null; frozen?: boolean }) {
  const selected = departments.find(value => value.id === initial);
  return <Field label="Department">{frozen && selected ? <>
    <input readOnly value={selected.name} /><input type="hidden" name="departmentId" value={selected.id} />
  </> : <select name="departmentId" defaultValue={initial ?? ''} required><option value="">Select department</option>
    {departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</select>}</Field>;
}

export function ActionForm({ save, children, label, close, danger }: {
  save: (fields: FormData) => Promise<void>; children?: ReactNode; label: string; close?: () => void; danger?: boolean;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try { await save(fields); }
    catch (failure) { setError((failure as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }
  return <form onSubmit={submit} className="stack procurement-form">
    <fieldset className="stack form-fields" disabled={busy}>{children}</fieldset>
    <ErrorBox message={error} />
    <div className="editor-actions">
      {close && <Button disabled={busy} onClick={close}>Close</Button>}
      <Button variant={danger ? 'danger' : 'primary'} type="submit" disabled={busy}>{busy ? 'Saving…' : label}</Button>
    </div>
  </form>;
}

export function Options<T extends { id: string; name?: string }>({ endpoint, label, select, title, describe, filters = {}, disabledIds = [] }: {
  endpoint: string; label: string; select: (option: T) => void; title?: (option: T) => string; describe?: (option: T) => string;
  filters?: Record<string, string>; disabledIds?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const view = usePage<T>(open ? endpoint : undefined, reload, filters);
  const data: Page<T> | undefined = view.result?.data;
  return <div className="proc-picker">
    <Button ref={trigger} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide ' + label.toLowerCase() : 'Find ' + label.toLowerCase()}</Button>
    {open && <div className="proc-picker-body">
      <Field label={'Search ' + label.toLowerCase()}><input value={view.search} maxLength={120} onChange={event => view.changeSearch(event.target.value)} /></Field>
      {!data ? <Load error={view.result?.error} retry={() => setReload(reload + 1)} /> : <>
        {data.items.length ? <ul className="proc-choices">{data.items.map(option => <li key={option.id}>
          <Button disabled={disabledIds.includes(option.id)} variant="ghost" onClick={() => { select(option); setOpen(false); trigger.current?.focus(); }}>
            <span><strong>{title?.(option) ?? option.name}</strong>{describe && <small>{describe(option)}</small>}</span>
          </Button>
        </li>)}</ul> : <p className="muted">No matching {label.toLowerCase()}.</p>}
        {data.total > data.limit && <Pagination page={data.page} total={data.total} limit={data.limit} change={view.setPage} />}
      </>}
    </div>}
  </div>;
}

export function Confirm({ title, description, label, close, save }: {
  title: string; description: string; label: string; close: () => void; save: () => Promise<void>;
}) {
  return <Modal title={title} detail={description} onClose={close}>
    <ActionForm label={label} save={save} close={close} danger />
  </Modal>;
}
