'use client';

import { useState } from 'react';
import { useRead } from './procurement-data';
import { Load } from './procurement-ui';
import type { PurchasingContext } from './purchasing-data';
import { OrdersPage } from './purchasing-orders';
import { MovementsPage, StockPage, WarehousesPage } from './purchasing-stock';
import './purchasing.css';

export type PurchasingQuery = { supplierId?: string; warehouseId?: string; itemId?: string; low?: boolean };

export function Purchasing({ base, route, id, creating, query }: {
  base: string; route: string; id?: string; creating: boolean; query: PurchasingQuery;
}) {
  const endpoint = base + '/purchasing';
  const [reload, setReload] = useState(0);
  const result = useRead<PurchasingContext>(endpoint + '/context', reload);
  const context = result?.data;
  if (!context) return <Load error={result?.error} retry={() => setReload(reload + 1)} />;
  if (route === 'warehouses') return <WarehousesPage endpoint={endpoint} context={context} />;
  if (route === 'inventory') return <StockPage endpoint={endpoint} procurement={base + '/procurement'} context={context}
    warehouseId={query.warehouseId} itemId={query.itemId} low={query.low ?? false} />;
  if (route === 'stock-movements') return <MovementsPage endpoint={endpoint} warehouseId={query.warehouseId} itemId={query.itemId} />;
  return <OrdersPage endpoint={endpoint} context={context} id={id} create={creating} supplierId={query.supplierId} />;
}
