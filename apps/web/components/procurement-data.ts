'use client';

import { useEffect, useState } from 'react';
import { api, type Page, type Role } from './data';

export type Option = { id: string; name: string };
export type Context = { departments: Option[]; departmentId: string | null; managesRecords: boolean; managesBudgets: boolean; managesWorkflows: boolean };
export type SupplierStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type SupplierRow = Option & { status: SupplierStatus; categories: string[]; archivedAt: string | null };
export type Contact = { name: string; email: string; phone: string };
export type Address = { label: string; street: string; city: string; region: string; postalCode: string; country: string };
export type Supplier = SupplierRow & { taxIdentifier: string | null; paymentTerms: string; contacts: Contact[]; addresses: Address[] };
export type Item = Option & { sku: string; kind: 'PRODUCT' | 'SERVICE'; category: string; description: string; unit: string;
  unitPrice: string; currency: string; active: boolean; stockTracked: boolean; suppliers: { supplier: Option }[] };
export type Budget = { id: string; departmentId: string; department: Option; label: string; currency: string; periodStart: string;
  periodEnd: string; allocated: string; reserved: string; committed: string; spent: string; available: string };
export type Rule = { label: string; role: Role; scope: 'ORGANIZATION' | 'DEPARTMENT'; minimum: string };
export type Workflow = { id: string; departmentId: string; department: Option; currency: string; version: number; createdAt: string; rules: Rule[] };
export type Status = 'DRAFT' | 'SUBMITTED' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED' | 'CANCELLED';
export type RequestRow = { id: string; requesterName: string; department: Option; supplier: Option; status: Status; revision: number;
  deliveryDate: string; currency: string; total: string; createdAt: string };
export type Line = { itemId: string; name: string; sku: string; unit: string; quantity: string; unitPrice: string; total: string };
export type Decision = 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES';
export type Stage = { id: string; label: string; role: Role; scope: Rule['scope']; openedAt: string | null;
  decision: Decision | null; decidedAt: string | null; decidedByName: string | null; comment: string | null };
export type Snapshot = Pick<RequestRow, 'department' | 'supplier' | 'deliveryDate' | 'currency'> & { justification: string; lines: Line[] };
export type Run = { round: number; submittedAt: string; resolvedAt: string | null; outcome: Status | null; amount: string;
  workflow: { version: number }; stages: Stage[]; snapshot: Snapshot };
export type RequestDetail = RequestRow & { justification: string; lines: Line[]; submissions: Run[];
  permissions: { edit: boolean; submit: boolean; cancel: boolean; decide: string | null } };
export type Notice = { linkAllowed: boolean; eventId: string; createdAt: string; readAt: string | null; action: string; requisitionId: string | null; purchaseOrderId?: string; inventoryItemId?: string; invoiceId?: string };

export const statuses: Record<Status, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Submitted', PENDING_APPROVAL: 'Pending approval', APPROVED: 'Approved',
  REJECTED: 'Rejected', CHANGES_REQUESTED: 'Changes requested', CANCELLED: 'Cancelled'
};
export const supplierStatuses: Record<SupplierStatus, string> = { ACTIVE: 'Active', INACTIVE: 'Inactive', SUSPENDED: 'Suspended' };
export const decimal = (value: string) => {
  const [whole, fraction = ''] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction.padEnd(2, '0');
};
export const amount = (currency: string, value: string) => currency + ' ' + decimal(value);
export const day = (value: string) => new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
export const timestamp = (value: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export const requestLabel = (id: string) => 'PR-' + id.slice(0, 8).toUpperCase();

export function useRead<T>(path: string | undefined, reload: number, keepData = false) {
  const [state, setState] = useState<{ path?: string; reload: number; data?: T; error?: string }>({ reload: -1 });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void api<T>(path, 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({ path, reload, data }); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setState({ path, reload, error: failure.message }); });
    return () => controller.abort();
  }, [path, reload]);
  return state.path === path && (state.reload === reload || keepData && state.data !== undefined) ? state : undefined;
}

export function usePage<T>(base: string | undefined, reload: number, filters: Record<string, string> = {}, defaultOrder = 'asc') {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState(defaultOrder);
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 220);
    return () => clearTimeout(timer);
  }, [search]);
  const params = new URLSearchParams({ ...filters, search: debounced, page: String(page), order, limit: '10' });
  const result = useRead<Page<T>>(base ? base + '?' + params : undefined, reload);
  return { result, search, page, setPage, order,
    changeSearch: (value: string) => { setSearch(value); setPage(1); },
    toggleOrder: () => { setOrder(order === 'asc' ? 'desc' : 'asc'); setPage(1); } };
}
