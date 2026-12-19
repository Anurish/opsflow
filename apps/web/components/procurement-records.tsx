'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { api } from './data';
import { Heading } from './overview';
import { amount, supplierStatuses, usePage, useRead, type Address, type Contact, type Context, type Item, type Option,
  type Supplier, type SupplierRow } from './procurement-data';
import { ActionForm, AmountInput, Badge, Confirm, CurrencyInput, fieldText, Load, Options, RecordList } from './procurement-ui';
import { workspacePath } from './routes';
import { Button, Field, Modal, markDialogTrigger } from './ui';

function SupplierStatus({ supplier }: { supplier: SupplierRow }) {
  return <Badge tone={supplier.archivedAt ? undefined : supplier.status === 'ACTIVE' ? 'success' : supplier.status === 'SUSPENDED' ? 'pending' : undefined}>
    {supplier.archivedAt ? 'Archived' : supplierStatuses[supplier.status]}
  </Badge>;
}

export function Suppliers({ endpoint, context, id }: { endpoint: string; context: Context; id?: string }) {
  const [reload, setReload] = useState(0);
  const refresh = () => setReload(value => value + 1);
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [archived, setArchived] = useState('false');
  const [sort, setSort] = useState('name');
  const [editor, setEditor] = useState<'edit' | 'archive'>();
  const [notice, setNotice] = useState('');
  const path = endpoint + '/suppliers';
  const view = usePage<SupplierRow>(path, reload, { archived, sort, ...(status ? { status } : {}), ...(category.trim() ? { category: category.trim() } : {}) });
  const record = useRead<Supplier>(id ? path + '/' + id : undefined, reload);
  const supplier = record?.data;
  const mayEdit = context.managesRecords && !supplier?.archivedAt;
  function open(event: MouseEvent<HTMLButtonElement>, kind: 'edit' | 'archive') {
    markDialogTrigger(event.currentTarget);
    setNotice('');
    setEditor(kind);
  }
  const close = () => setEditor(undefined);

  return <>
    {id && <Link className="text-link proc-back" href={workspacePath('suppliers')}><ArrowLeft size={15} /> Supplier directory</Link>}
    <Heading title={id ? supplier?.name ?? 'Supplier details' : 'Supplier directory'}
      detail={id ? undefined : 'Manage supplier records and purchasing information.'}>
      {mayEdit && (!id || supplier) && <Button variant="primary" onClick={event => open(event, 'edit')}>
        {!id && <Plus size={16} />}{id ? 'Edit supplier' : 'New supplier'}</Button>}
    </Heading>
    {notice && <p className="success directory-notice" role="status">{notice}</p>}
    {id ? (supplier ? <div className="proc-layout">
      <section className="panel proc-panel"><h2>Supplier profile</h2><dl className="proc-facts">
        <div><dt>Status</dt><dd><SupplierStatus supplier={supplier} /></dd></div>
        <div><dt>Tax identifier</dt><dd>{supplier.taxIdentifier || '—'}</dd></div>
        <div><dt>Payment terms</dt><dd>{supplier.paymentTerms || '—'}</dd></div>
        <div><dt>Categories</dt><dd>{supplier.categories.join(', ') || '—'}</dd></div>
      </dl><div className="proc-inline"><Link className="button button-neutral" href={workspacePath('purchase-orders') + '?supplier=' + supplier.id}>Purchase order history</Link>
        {mayEdit && <Button onClick={event => open(event, 'archive')}>Archive supplier</Button>}</div></section>
      <div className="proc-stack">
        <section className="panel proc-panel"><h2>Contacts</h2>{supplier.contacts.length ? <ul className="proc-info-list">
          {supplier.contacts.map((contact, index) => <li key={index}><strong>{contact.name}</strong>
            {contact.email && <a className="text-link" href={'mailto:' + contact.email}>{contact.email}</a>}
            {contact.phone && <span>{contact.phone}</span>}</li>)}</ul> : <p className="muted">No contacts added.</p>}</section>
        <section className="panel proc-panel"><h2>Addresses</h2>{supplier.addresses.length ? <ul className="proc-info-list">
          {supplier.addresses.map((address, index) => <li key={index}><strong>{address.label}</strong><span>{address.street}</span>
            <span>{[address.city, address.region, address.postalCode, address.country].filter(Boolean).join(', ')}</span>
          </li>)}</ul> : <p className="muted">No addresses added.</p>}</section>
      </div>
    </div> : <Load error={record?.error} retry={refresh} />) :
      <RecordList title="Suppliers" view={view} reload={refresh} columns={['Categories', 'Status']} sortLabel="Supplier" sortHeading={sort === 'name'} empty="No suppliers found"
        filters={<>
          <select aria-label="Supplier status filter" value={status} onChange={event => { setStatus(event.target.value); view.setPage(1); }}>
            <option value="">All statuses</option>{Object.entries(supplierStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="Archive filter" value={archived} onChange={event => { setArchived(event.target.value); view.setPage(1); }}>
            <option value="false">Current suppliers</option><option value="true">Archived suppliers</option>
          </select>
          <input className="proc-filter-input" aria-label="Filter by exact supplier category" placeholder="Category" maxLength={120}
            value={category} onChange={event => { setCategory(event.target.value); view.setPage(1); }} />
          <select aria-label="Sort suppliers by" value={sort} onChange={event => { setSort(event.target.value); view.setPage(1); }}>
            <option value="name">Sort by name</option><option value="status">Sort by status</option><option value="createdAt">Sort by creation date</option>
          </select>
          {sort !== 'name' && <Button onClick={view.toggleOrder}>{view.order === 'asc' ? 'Ascending' : 'Descending'}</Button>}
        </>}
        render={item => <><td><strong>{item.name}</strong><div className="mobile-summary"><span>{item.categories.join(', ') || 'Uncategorized'}</span><SupplierStatus supplier={item} /></div></td>
          <td className="wide-column">{item.categories.join(', ') || '—'}</td><td className="wide-column"><SupplierStatus supplier={item} /></td>
          <td><Link aria-label={'View ' + item.name} className="button button-ghost icon-button" href={workspacePath('suppliers') + '?id=' + item.id}><ArrowRight size={16} /></Link></td></>}
      />}
    {editor === 'edit' && <SupplierEditor path={path} supplier={supplier} close={close} done={() => { close(); refresh(); setNotice(supplier ? 'Supplier updated.' : 'Supplier created.'); }} />}
    {editor === 'archive' && supplier && <Confirm title="Archive supplier" description={'Archive ' + supplier.name + '? Existing purchase history will retain this supplier.'}
      label="Archive supplier" close={close} save={async () => { await api(path + '/' + supplier.id, 'DELETE'); close(); refresh(); setNotice('Supplier archived.'); }} />}
  </>;
}

const emptyContact: Contact = { name: '', email: '', phone: '' };
const emptyAddress: Address = { label: '', street: '', city: '', region: '', postalCode: '', country: '' };

function SupplierEditor({ path, supplier, close, done }: { path: string; supplier?: Supplier; close: () => void; done: () => void }) {
  return <Modal title={supplier ? 'Edit supplier' : 'New supplier'} detail="Add purchasing information and contact details." onClose={close} side>
    <ActionForm label="Save supplier" close={close} save={async fields => {
      const entries = (prefix: string, keys: string[]) => Array.from(fields.keys())
        .filter(name => name.startsWith(prefix + '-') && name.endsWith('-' + keys[0]))
        .map(name => Object.fromEntries(keys.map(key => [key, fieldText(fields, name.slice(0, -keys[0].length) + key)])));
      await api(path + (supplier ? '/' + supplier.id : ''), supplier ? 'PATCH' : 'POST', {
        name: fieldText(fields, 'name'), status: fieldText(fields, 'status'), taxIdentifier: fieldText(fields, 'taxIdentifier').trim() || null,
        paymentTerms: fieldText(fields, 'paymentTerms'), categories: fieldText(fields, 'categories').split(',').map(item => item.trim()).filter(Boolean),
        contacts: entries('contact', Object.keys(emptyContact)), addresses: entries('address', Object.keys(emptyAddress))
      });
      done();
    }}>
      <Field label="Supplier name"><input name="name" defaultValue={supplier?.name} required maxLength={120} autoFocus /></Field>
      <Field label="Status"><select name="status" defaultValue={supplier?.status ?? 'ACTIVE'}>
        {Object.entries(supplierStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Tax identifier"><input name="taxIdentifier" defaultValue={supplier?.taxIdentifier ?? ''} maxLength={80} /></Field>
      <Field label="Payment terms"><input name="paymentTerms" defaultValue={supplier?.paymentTerms} maxLength={240} /></Field>
      <Field label="Categories" hint="Separate categories with commas."><input name="categories" defaultValue={supplier?.categories.join(', ')} maxLength={2440} /></Field>
      <SupplierFields title="Contacts" singular="contact" rows={supplier?.contacts ?? []} fields={[
        ['name', 'Name', 'text', true, 120], ['email', 'Email', 'email', false, 254], ['phone', 'Phone', 'tel', false, 40]
      ]} />
      <SupplierFields title="Addresses" singular="address" rows={supplier?.addresses ?? []} fields={[
        ['label', 'Address label', 'text', true, 120], ['street', 'Street address', 'text', true, 120], ['city', 'City', 'text', true, 120],
        ['region', 'State or region', 'text', false, 120], ['postalCode', 'Postal code', 'text', true, 120], ['country', 'Country', 'text', true, 120]
      ]} />
    </ActionForm>
  </Modal>;
}

function SupplierFields({ title, singular, rows, fields }: { title: string; singular: string; rows: Record<string, string>[];
  fields: [string, string, string, boolean, number][] }) {
  const [entries, setEntries] = useState(() => rows.map((values, index) => ({ id: String(index), values })));
  return <section className="stack">
    <div className="proc-section-head"><h3>{title}</h3><Button disabled={entries.length >= 10}
      onClick={() => setEntries([...entries, { id: crypto.randomUUID(), values: {} }])}>Add {singular}</Button></div>
    {entries.map((entry, index) => <fieldset className="proc-fieldset stack" key={entry.id}><legend>{singular === 'contact' ? 'Contact' : 'Address'} {index + 1}</legend>
      {fields.map(([key, label, type, required, maxLength]) => <Field key={key} label={label}>
        <input name={singular + '-' + entry.id + '-' + key} type={type} defaultValue={entry.values[key]} required={required} maxLength={maxLength} />
      </Field>)}
      <Button onClick={() => setEntries(entries.filter(item => item.id !== entry.id))}>Remove {singular} {index + 1}</Button>
    </fieldset>)}
  </section>;
}

export function Catalogue({ endpoint, context }: { endpoint: string; context: Context }) {
  const [reload, setReload] = useState(0);
  const [kind, setKind] = useState('');
  const [active, setActive] = useState('');
  const [editor, setEditor] = useState<Item | 'new'>();
  const [notice, setNotice] = useState('');
  const path = endpoint + '/catalogue';
  const view = usePage<Item>(path, reload, { ...(kind ? { kind } : {}), ...(active ? { active } : {}) });
  function open(event: MouseEvent<HTMLButtonElement>, item: Item | 'new') {
    markDialogTrigger(event.currentTarget); setNotice(''); setEditor(item);
  }
  return <>
    <Heading title="Product and service catalogue" detail="Maintain SKUs, purchasing units and supplier associations.">
      {context.managesRecords && <Button variant="primary" onClick={event => open(event, 'new')}><Plus size={16} /> New catalogue item</Button>}
    </Heading>
    {notice && <p className="success directory-notice" role="status">{notice}</p>}
    <RecordList title="Catalogue items" view={view} reload={() => setReload(reload + 1)} columns={['Category', 'Estimated unit price', 'Status']}
      sortLabel="Item name" empty="No catalogue items found"
      filters={<>
        <select aria-label="Catalogue type filter" value={kind} onChange={event => { setKind(event.target.value); view.setPage(1); }}>
          <option value="">Products and services</option><option value="PRODUCT">Products</option><option value="SERVICE">Services</option>
        </select>
        <select aria-label="Catalogue status filter" value={active} onChange={event => { setActive(event.target.value); view.setPage(1); }}>
          <option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option>
        </select>
      </>}
      render={item => <><td><strong>{item.name}</strong><span className="proc-caption">{item.sku} · {item.kind === 'PRODUCT' ? 'Product' : 'Service'}</span>
        <div className="mobile-summary"><span>{item.category} · {amount(item.currency, item.unitPrice)} / {item.unit}</span><Badge tone={item.active ? 'success' : undefined}>{item.active ? 'Active' : 'Inactive'}</Badge></div></td>
        <td className="wide-column">{item.category}</td><td className="wide-column proc-number">{amount(item.currency, item.unitPrice)} / {item.unit}</td>
        <td className="wide-column"><Badge tone={item.active ? 'success' : undefined}>{item.active ? 'Active' : 'Inactive'}</Badge></td>
        <td><Button variant="ghost" className="icon-button" aria-label={'View ' + item.name} onClick={event => open(event, item)}><ArrowRight size={16} /></Button></td></>}
    />
    {editor && <ItemEditor item={editor === 'new' ? undefined : editor} editable={context.managesRecords} endpoint={endpoint}
      close={() => setEditor(undefined)} done={() => { setEditor(undefined); setReload(reload + 1); setNotice('Catalogue item saved.'); }} />}
  </>;
}

function ItemEditor({ item, editable, endpoint, close, done }: { item?: Item; editable: boolean; endpoint: string; close: () => void; done: () => void }) {
  const [kind, setKind] = useState(item?.kind ?? 'PRODUCT');
  const [suppliers, setSuppliers] = useState<Option[]>(item?.suppliers.map(entry => entry.supplier) ?? []);
  return <Modal title={item?.name ?? 'New catalogue item'} detail={item ? item.sku : 'Create a product or service for purchase requests.'} onClose={close} side>
    {!editable && item ? <dl className="proc-facts">
      <div><dt>Description</dt><dd>{item.description || '—'}</dd></div>
      <div><dt>Category</dt><dd>{item.category}</dd></div>
      <div><dt>Estimated price</dt><dd>{amount(item.currency, item.unitPrice)} / {item.unit}</dd></div>
      <div><dt>Suppliers</dt><dd>{suppliers.map(supplier => supplier.name).join(', ') || '—'}</dd></div>
    </dl> : <ActionForm label="Save catalogue item" close={close} save={async fields => {
      await api(endpoint + '/catalogue' + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', {
        ...Object.fromEntries(fields), active: fields.get('active') === 'true', stockTracked: fields.get('stockTracked') === 'true', supplierIds: suppliers.map(supplier => supplier.id)
      });
      done();
    }}>
      <Field label="Item name"><input name="name" defaultValue={item?.name} required maxLength={120} autoFocus /></Field>
      <div className="proc-form-grid">
        <Field label="SKU"><input name="sku" defaultValue={item?.sku} required maxLength={120} /></Field>
        <Field label="Type"><select name="kind" value={kind} onChange={event => setKind(event.target.value as Item['kind'])}><option value="PRODUCT">Product</option><option value="SERVICE">Service</option></select></Field>
        <Field label="Category"><input name="category" defaultValue={item?.category} required maxLength={120} /></Field>
        <Field label="Unit of measurement"><input name="unit" defaultValue={item?.unit} required maxLength={120} /></Field>
        <Field label="Estimated unit price"><AmountInput name="unitPrice" value={item?.unitPrice} /></Field>
        <CurrencyInput defaultValue={item?.currency} />
      </div>
      {kind === 'PRODUCT' && <Field label="Inventory tracking"><select name="stockTracked" defaultValue={String(item?.stockTracked ?? false)}>
        <option value="false">Non-stock product</option><option value="true">Track warehouse stock</option>
      </select></Field>}
      <Field label="Description"><textarea name="description" rows={3} defaultValue={item?.description} maxLength={2000} /></Field>
      <Field label="Status"><select name="active" defaultValue={String(item?.active ?? true)}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
      <div className="stack"><h3>Suppliers</h3><ul className="proc-tokens">{suppliers.map(supplier => <li key={supplier.id}>{supplier.name}
        <Button aria-label={'Remove ' + supplier.name} variant="ghost" onClick={() => setSuppliers(suppliers.filter(value => value.id !== supplier.id))}>×</Button></li>)}</ul>
        {suppliers.length < 30 && <Options<SupplierRow> endpoint={endpoint + '/suppliers'} label="Suppliers" disabledIds={suppliers.map(supplier => supplier.id)}
          select={supplier => setSuppliers([...suppliers, supplier])} />}
      </div>
    </ActionForm>}
  </Modal>;
}
