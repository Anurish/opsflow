import { BadRequestException } from '@nestjs/common';
import { ApprovalDecision, ApprovalScope, CatalogueKind, RequisitionStatus, Role, SupplierStatus } from '@prisma/client';
import { z } from 'zod';

const label = z.string().trim().min(1).max(120);
const description = z.string().trim().max(2000);
const id = z.uuid();
const money = z.string().regex(/^(0|[1-9]\d{0,7})(\.\d{1,4})?$/, 'Enter a decimal amount with up to four fractional digits.');
const quantity = z.string().regex(/^(0|[1-9]\d{0,5})(\.\d{1,3})?$/).refine(value => /[1-9]/.test(value), 'Quantity must be positive.');
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const day = z.iso.date().transform(value => new Date(value + 'T00:00:00Z'));
const revision = z.number().int().min(1).max(2147483647);

const contact = z.strictObject({
  name: label, email: z.email().max(254).or(z.literal('')), phone: z.string().trim().max(40)
});
const address = z.strictObject({
  label, street: label, city: label, region: z.string().trim().max(120), postalCode: label, country: label
});
export const supplierInput = z.strictObject({
  name: label, taxIdentifier: z.string().trim().min(1).max(80).toUpperCase().nullable(),
  paymentTerms: z.string().trim().max(240), categories: z.array(label).max(20),
  contacts: z.array(contact).max(10), addresses: z.array(address).max(10), status: z.enum(SupplierStatus)
});
export const catalogueInput = z.strictObject({
  sku: label.toUpperCase(), name: label, kind: z.enum(CatalogueKind), category: label,
  description, unit: label, unitPrice: money, currency, active: z.boolean(), stockTracked: z.boolean().optional(),
  supplierIds: z.array(id).max(30).refine(values => new Set(values).size === values.length, 'Choose each supplier once.')
});
export const budgetInput = z.strictObject({
  departmentId: id, label, periodStart: day, periodEnd: day, currency, allocated: money
}).refine(input => input.periodStart <= input.periodEnd, { path: ['periodEnd'], message: 'The period end must be on or after its start.' });
export const allocationInput = z.strictObject({ allocated: money });

const rule = z.strictObject({ label, role: z.enum(Role), scope: z.enum(ApprovalScope), minimum: money });
export const workflowInput = z.strictObject({
  departmentId: id, currency, expectedVersion: z.number().int().min(0).max(2147483646),
  rules: z.array(rule).min(1).max(12)
}).refine(input => input.rules.some(stage => !/[1-9]/.test(stage.minimum)), {
  path: ['rules'], message: 'At least one stage must apply to every amount (minimum 0).'
});

export const draftInput = z.strictObject({
  departmentId: id, supplierId: id, justification: description.min(1), deliveryDate: day, currency,
  lines: z.array(z.strictObject({ itemId: id, quantity, unitPrice: money })).min(1).max(30)
});
export const revisionInput = z.strictObject({ revision });
export const editInput = draftInput.extend({ revision });
export const decisionInput = revisionInput.extend({
  stageId: id, decision: z.enum(ApprovalDecision), comment: description
}).refine(input => input.decision === 'APPROVE' || Boolean(input.comment), {
  path: ['comment'], message: 'Explain a rejection or request for changes.'
});

export const listInput = z.strictObject({
  search: z.string().trim().max(120).default(''),
  order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
export const supplierList = listInput.extend({
  status: z.enum(SupplierStatus).optional(), archived: z.enum(['true', 'false']).default('false'),
  category: label.optional(), sort: z.enum(['name', 'status', 'createdAt']).default('name')
});
export const catalogueList = listInput.extend({
  kind: z.enum(CatalogueKind).optional(), active: z.enum(['true', 'false']).optional(),
  supplierId: id.optional(), currency: currency.optional(), stockTracked: z.enum(['true', 'false']).optional()
});
export const requestList = listInput.extend({ status: z.enum(RequisitionStatus).optional() });

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException(parsed.error.issues.map(issue =>
      [issue.path.join('.'), issue.message].filter(Boolean).join(' — ')
    ));
  }
  return parsed.data;
}
