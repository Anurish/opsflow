import type { Option } from './procurement-data';

export const invoiceStates = {
  DRAFT: 'Draft', PENDING_MATCHING: 'Pending matching', MATCHED: 'Matched', DISPUTED: 'Disputed',
  APPROVED: 'Approved for payment', PARTIALLY_PAID: 'Partially paid', PAID: 'Paid', CANCELLED: 'Cancelled', REVERSED: 'Reversed'
} as const;
export const paymentStates = { PENDING: 'Pending', PROCESSING: 'Processing', SUCCESSFUL: 'Successful', FAILED: 'Failed' } as const;
export const discrepancies: Record<string, string> = {
  missing_evidence: 'Missing receipt or service acceptance', quantity: 'Quantity exceeds accepted delivery',
  duplicate_billing: 'Quantity claimed by another invoice', price: 'Price outside tolerance', unauthorized_tax: 'Tax above tolerance'
};
export type InvoiceState = keyof typeof invoiceStates;
export type PaymentState = keyof typeof paymentStates;
export type Context = { finance: boolean; configure: boolean };
export type InvoiceRow = { id: string; orderId: string; number: string; currency: string; invoiceDate: string; dueDate: string;
  subtotal: string; tax: string; discount: string; total: string; paid: string; held: string; outstanding: string;
  payableBalance: string; overdue: boolean; status: InvoiceState; revision: number; reviewReason: string | null; order: { number: string; supplierName: string } };
export type OrderLine = { position: number; name: string; sku: string; kind: 'PRODUCT' | 'SERVICE' | null; quantity: string; unitPrice: string };
export type Order = { id: string; number: string; supplierName: string; currency: string; lines: OrderLine[] };
export type InvoiceLine = { position: number; quantity: string; unitPrice: string; total: string };
export type MatchRow = { position: number; name: string; sku: string; kind: string; ordered: string; received: string;
  previouslyBilled: string; eligible: string; billed: string; orderedPrice: string; billedPrice: string; issues: string[] };
export type Invoice = InvoiceRow & {
  order: InvoiceRow['order'] & { lines: OrderLine[] }; lines: InvoiceLine[];
  matchReport: { rows: MatchRow[]; issues: string[]; blocked: boolean; matched: boolean; priceTolerance: string; taxTolerance: string } | null;
  attachments: { id: string; name: string; size: number }[];
  postings: { kind: string; committedDelta: string; expenditureDelta: string; reason: string; createdAt: string }[];
  history: { id: string; action: string; createdAt: string; details: { reason?: string } }[];
  permissions: { edit: boolean; match: boolean; resolve: boolean; approve: boolean; cancel: boolean; reverse: boolean; pay: boolean };
};
export type Overview = { disputed: number; currencies: { currency: string; outstanding: string; held: string; overdue: string; openCount: number; overdueCount: number }[] };
export type Policy = { currency: string; priceTolerance: string; taxTolerance: string };
export type OrderOption = Omit<Order, 'lines'> & Partial<Option>;
export type Attempt = { id: string; sequence: number; reference: string; status: PaymentState; reason: string; createdAt: string;
  simulator: { eventId: string; amount: string; currency: string; status: PaymentState } | null };
export type Payment = { id: string; invoiceId: string; status: PaymentState; amount: string; currency: string; createdAt: string;
  reconciledAt: string | null; authorization: string; invoice: { number: string; order: { supplierName: string } }; attempts: Attempt[] };
export const invoicePath = (id: string) => '/app/supplier-invoices?id=' + id;
export const amountPattern = '(0|[1-9][0-9]{0,9})([.][0-9]{1,4})?';
export const qtyPattern = '(0|[1-9][0-9]{0,5})([.][0-9]{1,3})?';
