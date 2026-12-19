import { InventoryOperationKind, PurchaseOrderStatus } from '@prisma/client';
import { z } from 'zod';
import { listInput } from '../procurement/input';

const id = z.uuid();
const label = z.string().trim().min(1).max(120);
const note = z.string().trim().max(1000);
const reason = note.min(1);
const quantity = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,3})?$/, 'Enter a quantity with up to three decimal places.');
const positive = quantity.refine(value => /[1-9]/.test(value), 'Quantity must be positive.');
const revision = z.number().int().min(1).max(2147483647);

export const warehouseInput = z.strictObject({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,12}(-[A-Z0-9]{1,12})?$/),
  name: label, address: note.min(1), active: z.boolean()
});
export const orderInput = z.strictObject({ requisitionId: id, warehouseId: id });
export const transitionInput = z.strictObject({ revision, action: z.enum(['issue', 'close', 'cancel']), reason: note })
  .refine(input => input.action === 'issue' || Boolean(input.reason), { path: ['reason'], message: 'Explain the cancellation or closure.' });
export const orderList = listInput.extend({ status: z.enum(PurchaseOrderStatus).optional(), supplierId: id.optional() });
export const stockList = listInput.extend({ warehouseId: id.optional(), itemId: id.optional(), low: z.enum(['true', 'false']).optional() });
export const warehouseList = listInput.extend({ active: z.enum(['true', 'false']).optional() });
export const movementList = listInput.extend({ warehouseId: id.optional(), itemId: id.optional(), kind: z.enum(InventoryOperationKind).optional() });

export const receiptInput = z.strictObject({
  warehouseId: id, requestKey: id, reference: label,
  receiptDate: z.iso.date().transform(value => new Date(value + 'T00:00:00Z')), notes: note,
  lines: z.array(z.strictObject({
    position: z.number().int().min(0).max(29), accepted: quantity, damaged: quantity, rejected: quantity
  })).min(1).max(30)
}).refine(input => new Set(input.lines.map(line => line.position)).size === input.lines.length, {
  path: ['lines'], message: 'Each order line may appear only once.'
});

export const thresholdInput = z.strictObject({ warehouseId: id, itemId: id, threshold: quantity.nullable() });
const stockAction = { requestKey: id, itemId: id, quantity: positive, reason };
export const adjustmentInput = z.strictObject({ ...stockAction, warehouseId: id, direction: z.enum(['increase', 'decrease']) });
export const transferInput = z.strictObject({ ...stockAction, from: id, to: id })
  .refine(input => input.from !== input.to, { path: ['to'], message: 'Choose a different destination warehouse.' });
