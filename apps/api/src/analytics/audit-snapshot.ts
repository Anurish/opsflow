import type { Prisma } from '@prisma/client';

const numeric = new Set(['allocated','previous','paid','amount','quantity','reserved','committed','spent','available','total','receivedValue',
  'released','committedDelta','expenditureDelta','priceTolerance','taxTolerance','threshold','round','revision','version','workflowVersion','size']);
const identifiers = new Set(['warehouseId','requisitionId','orderId','receiptId','stageId','invoiceId','departmentId','itemId','paymentId','attachmentId']);
const state = new Set(['status','decision','outcome']);
const allowedStates = new Set(['ACTIVE','INACTIVE','SUSPENDED','ARCHIVED','DRAFT','SUBMITTED','PENDING_APPROVAL','APPROVED','REJECTED',
  'CHANGES_REQUESTED','CANCELLED','ISSUED','PARTIALLY_RECEIVED','RECEIVED','CLOSED','DISPUTED','MATCHED','PENDING_MATCHING',
  'PARTIALLY_PAID','PAID','REVERSED','PENDING','PROCESSING','SUCCESSFUL','FAILED','APPROVE','REJECT','REQUEST_CHANGES']);
const roles = new Set(['OWNER','ADMIN','EMPLOYEE','DEPARTMENT_MANAGER','PROCUREMENT_OFFICER','FINANCE_OFFICER','WAREHOUSE_OFFICER']);

export function auditSnapshot(value: Prisma.JsonValue | null): Record<string, string | number | boolean | null | string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap<[string, string | number | boolean | null | string[]]>(([key, item]) => {
    if (numeric.has(key) && (item === null || typeof item === 'string' && /^-?\d{1,24}(?:\.\d{1,6})?$/.test(item)
      || typeof item === 'number' && Number.isFinite(item))) return [[key, item]];
    if (identifiers.has(key) && (item === null || typeof item === 'string' && /^[0-9a-f-]{36}$/i.test(item))) return [[key, item]];
    if (state.has(key) && typeof item === 'string' && allowedStates.has(item)) return [[key, item]];
    if (key === 'currency' && typeof item === 'string' && /^[A-Z]{3}$/.test(item)) return [[key, item]];
    if ((key === 'active' || key === 'simulated' || key === 'archived') && typeof item === 'boolean') return [[key, item]];
    if (key === 'roles' && Array.isArray(item)) return [[key, item.filter((role): role is string => typeof role === 'string' && roles.has(role))]];
    return [];
  }));
}
