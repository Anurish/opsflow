'use client';

import Link from 'next/link';
import { Activity, ArrowRight, CalendarRange, ChartNoAxesCombined, Download, FileClock, Wallet } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { Page } from './data';
import { Heading } from './overview';
import { amount, decimal, timestamp, useRead, type Option } from './procurement-data';
import { Load, Options } from './procurement-ui';
import { workspacePath } from './routes';
import { Button, Empty, Field, Pagination, SortHeading } from './ui';
import './analytics.css';

type Row = Record<string, string | number | null>;
type Filters = Record<string, string>;
type ActivityRow = { id: string; actorName: string | null; entity: string; entityId: string; action: string; createdAt: string };
type AuditRow = ActivityRow & { actorId: string; correlationId: string | null; before: Record<string, unknown>; after: Record<string, unknown>; details: Record<string, unknown> };
type Dashboard = { counts: { requests: number; approvals: number; orders: number; deliveries: number; lowStock: number | null };
  spend: Row[] | null; trend: Row[] | null; balances: Row[] | null; budgetChart: Row[] | null; invoices: Row[] | null;
  payments: Row[] | null; activity: ActivityRow[]; departments: Option[]; budgetScope: string | null; reports: ReportName[]; canAudit: boolean };
const names = { spending: 'Monthly procurement spending', budgets: 'Department budget utilization', suppliers: 'Supplier performance',
  approvals: 'Approval cycle time', inventory: 'Inventory levels', movements: 'Stock movements', ageing: 'Accounts payable ageing',
  reconciliation: 'Simulated payment reconciliation' };
type ReportName = keyof typeof names;
type Report = Page<Row> & { sortKey: string; columns: { key: string; label: string; type?: string }[]; title: string };
const text = (row: Row, key: string) => String(row[key] ?? '');
const label = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
const query = (filters: Filters) => '?' + new URLSearchParams(filters);
const pick = (filters: Filters, fields: string[]) => Object.fromEntries(Object.entries(filters).filter(([key]) => fields.includes(key)));
const dateFields = ['from', 'to'];
const eventRoutes: Record<string, string> = { requisition: 'requisitions', supplier: 'suppliers', invoice: 'supplier-invoices', purchase_order: 'purchase-orders' };

function FiltersBar({ base, departments, filters, change, dates = true, department = true, supplier = true, children }: {
  base: string; departments?: Option[]; filters: Filters; change: (values: Filters) => void;
  dates?: boolean; department?: boolean; supplier?: boolean; children?: ReactNode;
}) {
  const [chosen, setChosen] = useState<Option>();
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value).map(([key, value]) => [key, String(value)]));
    change({ ...values, ...(supplier && chosen ? { supplierId: chosen.id } : {}) });
  }
  return <form className="panel analytics-filters" onSubmit={apply}>
    {dates && <><Field label="From"><input name="from" type="date" defaultValue={filters.from} /></Field>
      <Field label="To"><input name="to" type="date" defaultValue={filters.to} /></Field></>}
    {department && <Field label="Department"><select name="departmentId" defaultValue={filters.departmentId ?? ''}>
      <option value="">All accessible departments</option>{departments?.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>}
    {supplier && <div className="analytics-supplier"><strong>Supplier</strong><div><Options<Option> endpoint={base + '/procurement/suppliers'} label="supplier" select={setChosen} />
      {chosen && <Button onClick={() => setChosen(undefined)} aria-label={'Clear supplier ' + chosen.name}>{chosen.name} ×</Button>}</div></div>}
    {children}
    <Button type="submit" variant="primary"><CalendarRange size={15} /> Apply filters</Button>
  </form>;
}

function Panel({ title, caption, children }: { title: string; caption?: string; children: ReactNode }) {
  return <section className="panel analytics-panel"><div className="analytics-panel-title"><h3>{title}</h3>{caption && <p className="muted">{caption}</p>}</div>{children}</section>;
}

function Metric({ title, value, link }: { title: string; value: number | string; link?: string }) {
  const card = <><span>{title}</span><strong>{value}</strong>{link && <ArrowRight aria-hidden="true" size={16} />}</>;
  return link ? <Link className="panel analytics-metric" href={workspacePath(link) + (link === 'inventory' ? '?low=1' : '')}>{card}</Link> : <div className="panel analytics-metric">{card}</div>;
}

const budgetKeys = ['spent', 'committed', 'reserved', 'available'];
const shade = ['var(--accent)', '#4885af', '#ad7b36', 'var(--input-line)'];
const plot = (value: string) => {
  // Convert to a number only to size chart marks. The displayed figures stay decimal strings.
  const magnitude = Number(value);
  return Number.isFinite(magnitude) ? magnitude : 0;
};

function Chart({ rows, budget = false }: { rows: Row[]; budget?: boolean }) {
  const currencies = [...new Set(rows.map(row => text(row, 'currency')))].sort();
  const [selected, setSelected] = useState('');
  const currency = currencies.includes(selected) ? selected : currencies[0];
  const data = rows.filter(row => row.currency === currency);
  if (!data.length) return <Empty title="No chart data" detail="Records that match the filters will appear here." />;
  const max = Math.max(1, ...data.map(row => Math.abs(plot(text(row, budget ? 'allocated' : 'spent')))));
  const entries = budget ? data : [...data].reverse().slice(-12);
  return <>
    <div className="analytics-chart-tools">
      {currencies.length > 1 ? <Field label="Chart currency"><select value={currency} onChange={event => setSelected(event.target.value)}>
        {currencies.map(code => <option key={code}>{code}</option>)}</select></Field> : <span className="analytics-unit">{currency}</span>}
      {budget && <ul className="analytics-legend">{budgetKeys.map((key, index) => <li key={key}><i aria-hidden="true" style={{ background: shade[index] }} />{label(key)}</li>)}</ul>}
    </div>
    <ul className="analytics-chart" aria-label={budget ? 'Budget utilization by department' : 'Spending by month'}>
      {entries.map(row => {
        const name = text(row, budget ? 'department' : 'month');
        const parts = budget ? budgetKeys : ['spent'];
        return <li key={name}><span className="analytics-chart-name">{name}</span><div className="analytics-chart-track">
          {parts.map((key, index) => {
            const value = text(row, key);
            const reading = label(key) + ' ' + amount(currency, value);
            return <button key={key} type="button" className="analytics-bar" aria-label={name + ', ' + reading}
              style={{ width: (100 * Math.abs(plot(value)) / max) + '%', background: !budget && value.startsWith('-') ? 'var(--danger)' : shade[index] }}><span>{reading}</span></button>;
          })}</div><strong>{amount(currency, text(row, budget ? 'allocated' : 'spent'))}</strong></li>;
      })}
    </ul>
  </>;
}

function CurrencyPanel({ title, caption, rows, keys }: { title: string; caption?: string; rows: Row[]; keys: Record<string, string> }) {
  return <Panel title={title} caption={caption}>{rows.length ? <ul className="analytics-currencies">{[...rows].sort((a,b) => text(a,'currency').localeCompare(text(b,'currency'))).map(row =>
    <li key={text(row,'currency') + text(row,'status')}><strong>{text(row, 'currency')} {row.status && label(text(row, 'status').toLowerCase())}</strong>
      <dl>{Object.entries(keys).map(([key, name]) => <div key={key}><dt>{name}</dt><dd>{typeof row[key] === 'number' ? row[key] : decimal(text(row, key))}</dd></div>)}</dl></li>)}</ul>
    : <p className="analytics-empty muted">No records in this scope.</p>}</Panel>;
}

export function Executive({ base }: { base: string }) {
  const [filters, setFilters] = useState<Filters>({});
  const [attempt, retry] = useState(0);
  const context = useRead<Dashboard>(base + '/analytics/dashboard', attempt);
  const view = useRead<Dashboard>(Object.keys(filters).length ? base + '/analytics/dashboard' + query(filters) : undefined, attempt);
  const state = Object.keys(filters).length ? view : context;
  const data = state?.data;
  return <section className="analytics-stack" aria-labelledby="operations-heading">
    <div className="analytics-section-heading"><div><h2 id="operations-heading">Operations overview</h2><p className="muted">Procurement, inventory and finance activity for this workspace.</p></div>
      <Link href={workspacePath('reports')} className="button button-neutral"><ChartNoAxesCombined size={16} /> View reports</Link></div>
    <FiltersBar base={base} departments={context?.data?.departments} filters={filters} change={setFilters} />
    {!data ? <Load error={state?.error} retry={() => retry(attempt + 1)} /> : <>
      <div className="analytics-metrics">
        <Metric title="Pending requests" value={data.counts.requests} link="requisitions" />
        <Metric title="Approvals for you" value={data.counts.approvals} link="approvals" />
        <Metric title="Open purchase orders" value={data.counts.orders} link="purchase-orders" />
        <Metric title="Outstanding deliveries" value={data.counts.deliveries} link="purchase-orders" />
        {data.counts.lowStock !== null && <Metric title="Low-stock alerts" value={data.counts.lowStock} link="inventory" />}
        {data.spend && (data.spend.length ? data.spend.map(row => <Metric key={text(row,'currency')} title="Procurement expenditure" value={amount(text(row,'currency'),text(row,'spent'))} />)
          : <Metric title="Procurement expenditure" value="No postings" />)}
      </div>
      <div className="analytics-panels">
        {data.trend && <Panel title="Monthly spending" caption="Net invoice expenditure by posting month"><Chart rows={data.trend} /></Panel>}
        {data.budgetChart && <Panel title="Budget utilization" caption="Current balances in the selected fiscal periods"><Chart rows={data.budgetChart} budget /></Panel>}
        {data.balances && <CurrencyPanel title="Budget balances" caption={data.budgetScope === 'department' ? 'Your department' : 'Accessible fiscal periods'}
          rows={data.balances} keys={{ reserved:'Reserved', committed:'Committed', spent:'Spent', available:'Available' }} />}
        {data.invoices && <CurrencyPanel title="Outstanding invoices" caption="Approved payables and amounts past due" rows={data.invoices}
          keys={{ outstanding:'Outstanding', overdue:'Overdue', count:'Open invoices', overdueCount:'Overdue invoices' }} />}
        {data.payments && <CurrencyPanel title="Simulated payments" caption="Successful and failed settlements" rows={data.payments} keys={{ count:'Transactions', amount:'Amount' }} />}
      </div>
      <Panel title="Recent activity" caption={data.canAudit ? 'Latest events across this workspace' : 'Your latest workspace activity'}>
        {data.activity.length ? <ul className="analytics-timeline">{data.activity.map(event => <li key={event.id}><Activity aria-hidden="true" size={16} />
          <div><strong>{label(event.action)}</strong><span>{label(event.entity)} · {event.actorName ?? 'Former member'}</span></div>
          <time dateTime={event.createdAt}>{timestamp(event.createdAt)}</time></li>)}</ul>
          : <Empty title="No recent activity" detail="Workspace events in this scope will appear here." />}
        {data.canAudit && <Link className="text-link analytics-more" href={workspacePath('audit-history')}>Open audit history <ArrowRight size={15} /></Link>}
      </Panel>
    </>}
  </section>;
}

const reportDates: Record<ReportName, string> = { spending:'Posting dates', budgets:'Fiscal period overlap', suppliers:'Issue and posting dates',
  approvals:'Approval decision dates', inventory:'Current levels', movements:'Movement dates', ageing:'Invoice due dates', reconciliation:'Payment creation dates' };
function ExportButton({ path, format }: { path: string; format: 'csv' | 'pdf' }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api' + path);
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(typeof failure?.message === 'string' ? failure.message : 'The export could not be created.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'opsflow-' + path.split('/reports/')[1].split('/')[0] + '.' + format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <div><Button onClick={() => void download()} disabled={busy}><Download size={15} /> {busy ? 'Preparing…' : format.toUpperCase()}</Button>
    {error && <p className="analytics-error" role="alert">{error}</p>}</div>;
}

function ReportTable({ base, name, departments }: { base: string; name: ReportName; departments: Option[] }) {
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState('asc');
  const [refresh, setRefresh] = useState(0);
  const path = base + '/analytics/reports/' + name;
  const state = useRead<Report>(path + query({ ...filters, page: String(page), order, limit: '10' }), refresh);
  const data = state?.data;
  const scoped = name !== 'inventory' && name !== 'movements';
  return <div className="analytics-stack">
    <FiltersBar base={base} departments={departments} filters={filters} change={value => { setPage(1); setFilters(value); }}
      dates={name !== 'inventory'} department={scoped} supplier={scoped && name !== 'budgets'}>
      <Field label="Search report"><input name="search" type="search" maxLength={120} defaultValue={filters.search} /></Field>
    </FiltersBar>
    <section className="panel directory-panel analytics-output" aria-label={names[name]}>
      <div className="analytics-section-heading"><div><h2>{names[name]}</h2><p className="muted">{reportDates[name]}{data ? ' · ' + data.total + ' results' : ''}</p></div>
        <div className="analytics-exports">{(['csv','pdf'] as const).map(format => <ExportButton key={format} path={path + '/export/' + format + query({ ...filters, order })} format={format} />)}</div></div>
      {!data ? <Load error={state?.error} retry={() => setRefresh(refresh + 1)} /> : <>
        <div className="table-scroll" role="region" tabIndex={0} aria-label={data.title + ' table'}><table>
          <thead><tr>{data.columns.map(col => col.key === data.sortKey
            ? <SortHeading key={col.key} label={col.label} order={order} onSort={() => { setPage(1); setOrder(order === 'asc' ? 'desc' : 'asc'); }} />
            : <th key={col.key} scope="col">{col.label}</th>)}</tr></thead>
          <tbody>{data.items.map((row, index) => <tr key={index}>{data.columns.map(col => <td key={col.key}>
            {row[col.key] === null ? '—' : col.type === 'decimal' ? decimal(text(row,col.key)) : col.type === 'date' ? timestamp(text(row,col.key)) : text(row,col.key)}
          </td>)}</tr>)}</tbody>
        </table></div>
        {!data.items.length && <Empty title="No report results" detail="Adjust your filters to include more records." />}
        {data.total > 0 && <Pagination page={page} limit={data.limit} total={data.total} change={setPage} />}
      </>}
    </section>
  </div>;
}

export function Reports({ base }: { base: string }) {
  const [choice, setChoice] = useState<ReportName>();
  const [attempt, retry] = useState(0);
  const result = useRead<Pick<Dashboard,'departments' | 'reports'>>(base + '/analytics/context', attempt);
  const data = result?.data;
  const name = choice ?? data?.reports[0];
  return <><Heading title="Reports" detail="Explore operational and financial records and export the filtered results." />
    {!data ? <Load error={result?.error} retry={() => retry(attempt + 1)} /> : !name ? <Empty title="No reports available" detail="Reports are available according to your workspace access." /> :
      <div className="analytics-stack"><div className="panel analytics-report-picker"><Wallet size={18} aria-hidden="true" /><Field label="Report">
        <select value={name} onChange={event => setChoice(event.target.value as ReportName)}>{data.reports.map(key => <option key={key} value={key}>{names[key]}</option>)}</select>
      </Field></div><ReportTable key={name} base={base} name={name} departments={data.departments} /></div>}
  </>;
}

function Snapshot({ title, values }: { title: string; values: Record<string, unknown> }) {
  const entries = Object.entries(values);
  return entries.length > 0 && <div><strong>{title}</strong><dl>{entries.map(([key, value]) => <div key={key}><dt>{label(key)}</dt>
    <dd>{value === null ? '—' : Array.isArray(value) ? value.join(', ') : String(value)}</dd></div>)}</dl></div>;
}

export function AuditLog({ base }: { base: string }) {
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState('desc');
  const [attempt, retry] = useState(0);
  const result = useRead<Page<AuditRow>>(base + '/analytics/audit' + query({ ...pick(filters, [...dateFields, 'search','entity','action']), page: String(page), limit: '10', order }), attempt);
  const data = result?.data;
  return <><Heading title="Audit history" detail="Review who changed workspace records and when." />
    <div className="analytics-stack"><FiltersBar base={base} filters={filters} change={value => { setFilters(value); setPage(1); }} department={false} supplier={false}>
      <Field label="Search audit history"><input type="search" name="search" placeholder="Actor, action or record ID" maxLength={120} /></Field>
      <Field label="Entity"><select name="entity"><option value="">All entities</option>
        {['organization','department','membership','invitation','supplier','catalogue','budget','workflow','requisition','purchase_order','inventory_item',
          'inventory_operation','warehouse','invoice','matching_policy'].map(entity => <option key={entity} value={entity}>{label(entity)}</option>)}</select></Field>
      <Field label="Action"><input name="action" placeholder="Exact action key" maxLength={80} /></Field>
    </FiltersBar>
    <section className="panel directory-panel analytics-output" aria-label="Audit events">
      <div className="analytics-section-heading"><div><h2><FileClock size={18} aria-hidden="true" /> Audit events</h2><p className="muted">{data ? data.total + ' results' : 'Workspace activity'}</p></div></div>
      {!data ? <Load error={result?.error} retry={() => retry(attempt + 1)} /> : <>
        <div className="table-scroll" role="region" tabIndex={0} aria-label="Audit events table"><table><thead><tr>
          <SortHeading label="Timestamp" order={order} onSort={() => { setPage(1); setOrder(order === 'asc' ? 'desc' : 'asc'); }} />
          <th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Entity</th><th scope="col">Changes</th>
        </tr></thead><tbody>{data.items.map(row => <tr key={row.id}>
          <td><time dateTime={row.createdAt}>{timestamp(row.createdAt)}</time></td><td>{row.actorName ?? 'Former member'}</td>
          <td><strong>{label(row.action)}</strong></td><td>{eventRoutes[row.entity] ? <Link className="text-link" href={workspacePath(eventRoutes[row.entity]) + '?id=' + row.entityId}>{label(row.entity)}</Link> : label(row.entity)}</td>
          <td><details className="audit-details"><summary>View details<span className="sr-only">{' for ' + label(row.action)}</span></summary>
            <Snapshot title="Before" values={row.before} /><Snapshot title="After" values={row.after} /><Snapshot title="Event data" values={row.details} />
            <p className="muted">Record {row.entityId}</p>{row.correlationId && <p className="muted">Correlation {row.correlationId}</p>}
          </details></td></tr>)}</tbody></table></div>
        {!data.items.length && <Empty title="No audit events" detail="Adjust your filters to find activity." />}
        {data.total > 0 && <Pagination page={page} limit={data.limit} total={data.total} change={setPage} />}
      </>}
    </section></div>
  </>;
}
