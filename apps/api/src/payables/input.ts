import { InvoiceStatus, PaymentStatus } from '@prisma/client';
import { z } from 'zod';
import { listInput } from '../procurement/input';

const id = z.uuid();
const display = z.string().trim().min(1).max(120);
const reason = z.string().trim().min(3).max(1000);
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const day = z.iso.date().transform(value => new Date(value + 'T00:00:00Z'));
const revision = z.number().int().min(1).max(2147483647);
const qty = z.string().regex(/^(0|[1-9]\d{0,5})(\.\d{1,3})?$/).refine(value => /[1-9]/.test(value), 'Quantity must be positive.');
const money = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,4})?$/, 'Enter a decimal amount with up to four fractional digits.');

export const invoiceInput = z.strictObject({
  orderId: id, number: display, invoiceDate: day, dueDate: day, currency, tax: money, discount: money,
  lines: z.array(z.strictObject({ position: z.number().int().min(0).max(29), quantity: qty, unitPrice: money })).min(1).max(30)
}).superRefine(({ lines, invoiceDate, dueDate }, ctx) => {
  if (new Set(lines.map(line => line.position)).size !== lines.length) {
    ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Each order line may be billed only once per invoice.' });
  }
  if (dueDate < invoiceDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Due date must be on or after the invoice date.' });
});
export const editInput = z.strictObject({ revision, invoice: invoiceInput });
export const actionInput = z.strictObject({
  revision, action: z.enum(['match', 'resolve', 'approve', 'cancel', 'reverse']), reason: z.string().trim().max(1000)
}).refine(input => input.action === 'match' || input.reason.length >= 3, { path: ['reason'], message: 'Enter a reason for this action.' });
export const policyInput = z.strictObject({ currency, priceTolerance: money, taxTolerance: money });
export const invoiceList = listInput.extend({ status: z.enum(InvoiceStatus).optional(), overdue: z.enum(['true']).optional(), orderId: id.optional() });
export const paymentList = listInput.extend({ status: z.enum(PaymentStatus).optional(), invoiceId: id.optional() });
export const paymentInput = z.strictObject({
  requestKey: id, amount: money.refine(value => /[1-9]/.test(value), 'Payment amount must be positive.'),
  reason, simulateFailure: z.boolean()
});
export const retryInput = z.strictObject({ attemptId: id, reason });
export const serviceInput = z.strictObject({
  position: z.number().int().min(0).max(29), quantity: qty, reference: display, acceptedOn: day, reason
});
export const simulatedEvent = z.strictObject({
  organizationId: id, eventId: id, reference: z.string().regex(/^SIM-[a-f0-9-]{36}$/), status: z.enum(['SUCCESSFUL', 'FAILED'])
});

export const today = () => new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
