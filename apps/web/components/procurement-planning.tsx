'use client';

import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { allRoles, api, roleInfo } from './data';
import { Heading } from './overview';
import { amount, day, usePage, type Budget, type Context, type Rule, type Workflow } from './procurement-data';
import { ActionForm, AmountInput, Badge, CurrencyInput, DepartmentInput, fieldText, RecordList } from './procurement-ui';
import { Button, Field, Modal, markDialogTrigger } from './ui';

const balances = ['allocated', 'reserved', 'committed', 'spent', 'available'] as const;
const headings = ['Allocated', 'Reserved', 'Committed', 'Spent', 'Available'];

export function Budgets({ endpoint, context }: { endpoint: string; context: Context }) {
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Budget | 'new'>();
  const [notice, setNotice] = useState('');
  const path = endpoint + '/budgets';
  const view = usePage<Budget>(path, reload, {}, 'desc');
  function open(event: MouseEvent<HTMLButtonElement>, item: Budget | 'new') {
    markDialogTrigger(event.currentTarget); setNotice(''); setEditor(item);
  }
  const close = () => setEditor(undefined);
  const budget = editor === 'new' ? undefined : editor;

  return <>
    <Heading title="Department budgets" detail="Track fiscal allocations, request reservations and approved commitments.">
      {context.managesBudgets && <Button variant="primary" onClick={event => open(event, 'new')}><Plus size={16} /> New budget</Button>}
    </Heading>
    {notice && <p className="success directory-notice" role="status">{notice}</p>}
    <RecordList title="Budgets" view={view} reload={() => setReload(reload + 1)} columns={headings} sortLabel="Fiscal period" empty="No budgets found"
      render={item => <><td><strong>{item.label}</strong><span className="proc-caption">{item.department.name} · {item.currency}</span>
        <span className="proc-caption">{day(item.periodStart)} – {day(item.periodEnd)}</span>
        <dl className="mobile-summary proc-compact-balances">{balances.map((balance, index) => <div key={balance}><dt>{headings[index]}</dt><dd>{amount(item.currency, item[balance])}</dd></div>)}</dl></td>
        {balances.map(balance => <td key={balance} className={'wide-column proc-number' + (balance === 'available' ? ' proc-available' : '')}>{amount(item.currency, item[balance])}</td>)}
        <td>{context.managesBudgets && <Button variant="ghost" aria-label={'Adjust allocation for ' + item.label} onClick={event => open(event, item)}>Adjust</Button>}</td></>}
    />
    {editor && <Modal title={budget ? 'Adjust allocation' : 'New department budget'}
      detail={budget ? budget.label + ' · ' + budget.department.name + ' · ' + budget.currency : 'Set an allocation for a department and fiscal period.'} onClose={close} side>
      <ActionForm close={close} label={budget ? 'Save allocation' : 'Create budget'} save={async fields => {
        await api(path + (budget ? '/' + budget.id : ''), budget ? 'PATCH' : 'POST', Object.fromEntries(fields));
        close(); setReload(reload + 1); setNotice(budget ? 'Allocation updated.' : 'Budget created.');
      }}>
        {!budget && <>
          <Field label="Fiscal period label"><input name="label" required maxLength={120} autoFocus /></Field>
          <DepartmentInput departments={context.departments} />
          <div className="proc-form-grid">
            <Field label="Period start"><input name="periodStart" type="date" required /></Field>
            <Field label="Period end"><input name="periodEnd" type="date" required /></Field>
          </div>
          <CurrencyInput />
        </>}
        <Field label="Allocated amount"><AmountInput name="allocated" value={budget?.allocated} /></Field>
      </ActionForm>
    </Modal>}
  </>;
}

const initialRule: Rule = { label: '', role: 'DEPARTMENT_MANAGER', scope: 'DEPARTMENT', minimum: '0' };

export function Workflows({ endpoint, context }: { endpoint: string; context: Context }) {
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Workflow | 'new'>();
  const [notice, setNotice] = useState('');
  const path = endpoint + '/workflows';
  const view = usePage<Workflow>(path, reload, {}, 'desc');

  function open(event: MouseEvent<HTMLButtonElement>, workflow: Workflow | 'new') {
    markDialogTrigger(event.currentTarget); setNotice(''); setEditor(workflow);
  }

  return <>
    <Heading title="Approval workflows" detail="Publish sequential approval rules for a department and currency.">
      <Button variant="primary" onClick={event => open(event, 'new')}><Plus size={16} /> New workflow</Button>
    </Heading>
    {notice && <p className="success directory-notice" role="status">{notice}</p>}
    <RecordList title="Workflows" view={view} reload={() => setReload(reload + 1)} columns={['Approval stages', 'Published']}
      sortLabel="Publication order" empty="No workflows published"
      render={workflow => <><td><strong>{workflow.department.name}</strong><span className="proc-caption">{workflow.currency} · Version {workflow.version}</span>
        <div className="mobile-summary"><span>{workflow.rules.map(rule => rule.label).join(' → ')}</span></div></td>
        <td className="wide-column">{workflow.rules.map(rule => rule.label).join(' → ')}</td>
        <td className="wide-column">{day(workflow.createdAt)}</td>
        <td><Button variant="ghost" aria-label={'Open workflow version ' + workflow.version + ' for ' + workflow.department.name}
          onClick={event => open(event, workflow)}>Open</Button></td></>}
    />
    {editor && <WorkflowEditor path={path} departments={context.departments} workflow={editor === 'new' ? undefined : editor}
      close={() => setEditor(undefined)} done={version => {
        setEditor(undefined); setReload(reload + 1); setNotice('Workflow version ' + version + ' published.');
      }} />}
  </>;
}

function WorkflowEditor({ path, departments, workflow, close, done }: {
  path: string; departments: Context['departments']; workflow?: Workflow; close: () => void; done: (version: number) => void;
}) {
  const [rules, setRules] = useState(() => (workflow?.rules ?? [initialRule]).map(({ label, role, scope, minimum }, index) =>
    ({ id: String(index), label, role, scope, minimum })));
  function change(index: number, partial: Partial<Rule>) {
    setRules(rules.map((rule, position) => position === index ? { ...rule, ...partial } : rule));
  }
  function move(index: number, offset: number) {
    const next = [...rules];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setRules(next);
  }
  return <Modal title={workflow ? 'Workflow version ' + workflow.version : 'New approval workflow'}
    detail={workflow ? 'Publish a new version from these rules. Existing requests keep their assigned versions.' : 'Choose the department, currency and order of approval stages.'}
    onClose={close} side>
    <ActionForm label={workflow ? 'Publish new version' : 'Publish workflow'} close={close} save={async fields => {
      const result = await api<Workflow>(path, 'POST', {
        departmentId: workflow?.departmentId ?? fieldText(fields, 'departmentId'), currency: workflow?.currency ?? fieldText(fields, 'currency'),
        expectedVersion: workflow?.version ?? 0, rules: rules.map(({ label, role, scope, minimum }) => ({ label, role, scope, minimum }))
      });
      done(result.version);
    }}>
      {workflow ? <div className="proc-inline"><strong>{workflow.department.name}</strong><Badge>{workflow.currency}</Badge></div> : <>
        <DepartmentInput departments={departments} /><CurrencyInput />
      </>}
      <p className="muted">A stage applies at or above its minimum. Set at least one stage to zero.</p>
      {rules.map((rule, index) => <fieldset key={rule.id} className="proc-fieldset stack">
        <legend>Stage {index + 1}</legend>
        <Field label={'Stage ' + (index + 1) + ' name'}><input required maxLength={120} value={rule.label} onChange={event => change(index, { label: event.target.value })} /></Field>
        <Field label={'Stage ' + (index + 1) + ' role'}><select value={rule.role} onChange={event => change(index, { role: event.target.value as Rule['role'] })}>
          {allRoles.map(role => <option key={role} value={role}>{roleInfo[role][0]}</option>)}
        </select></Field>
        <Field label={'Stage ' + (index + 1) + ' scope'}><select value={rule.scope} onChange={event => change(index, { scope: event.target.value as Rule['scope'] })}>
          <option value="DEPARTMENT">Request department</option><option value="ORGANIZATION">Entire organization</option>
        </select></Field>
        <Field label={'Stage ' + (index + 1) + ' minimum amount'}><AmountInput value={rule.minimum} onChange={minimum => change(index, { minimum })} /></Field>
        <div className="proc-inline">
          <Button disabled={index === 0} className="icon-button" aria-label={'Move stage ' + (index + 1) + ' up'} onClick={() => move(index, -1)}><ArrowUp size={16} /></Button>
          <Button disabled={index === rules.length - 1} className="icon-button" aria-label={'Move stage ' + (index + 1) + ' down'} onClick={() => move(index, 1)}><ArrowDown size={16} /></Button>
          <Button disabled={rules.length === 1} onClick={() => setRules(rules.filter(value => value.id !== rule.id))}>Remove stage {index + 1}</Button>
        </div>
      </fieldset>)}
      <div><Button disabled={rules.length >= 12} onClick={() => setRules([...rules, { ...initialRule, id: crypto.randomUUID() }])}><Plus size={16} /> Add stage</Button></div>
    </ActionForm>
  </Modal>;
}
