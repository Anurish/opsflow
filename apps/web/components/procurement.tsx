'use client';

import { useState } from 'react';
import { useRead, type Context } from './procurement-data';
import { Budgets, Workflows } from './procurement-planning';
import { Catalogue, Suppliers } from './procurement-records';
import { Notifications, Requests } from './procurement-requests';
import { Load } from './procurement-ui';
import './procurement.css';

export function Procurement({ base, route, id, creating }: { base: string; route: string; id?: string; creating: boolean }) {
  const endpoint = base + '/procurement';
  const [reload, setReload] = useState(0);
  const context = useRead<Context>(endpoint + '/context', reload);
  if (!context?.data) return <Load error={context?.error} retry={() => setReload(reload + 1)} />;
  if (route === 'suppliers') return <Suppliers key={id} endpoint={endpoint} context={context.data} id={id} />;
  if (route === 'catalogue') return <Catalogue endpoint={endpoint} context={context.data} />;
  if (route === 'budgets') return <Budgets endpoint={endpoint} context={context.data} />;
  if (route === 'workflows') return <Workflows endpoint={endpoint} context={context.data} />;
  if (route === 'notifications') return <Notifications endpoint={endpoint} />;
  return <Requests key={id ?? String(creating)} endpoint={endpoint} context={context.data} id={id} creating={creating} inbox={route === 'approvals'} />;
}
