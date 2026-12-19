import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { listInput } from '../procurement/input';
import { managesBudgets, managesRecords } from '../procurement/records';
import { canViewStock } from '../purchasing/stock';
import { canManage, membership } from '../rbac';

export const reportNames = ['spending', 'budgets', 'suppliers', 'approvals', 'inventory', 'movements', 'ageing', 'reconciliation'] as const;
export type ReportName = typeof reportNames[number];
const optionalDate = z.iso.date().optional();
const filters = { from: optionalDate, to: optionalDate, departmentId: z.uuid().optional(), supplierId: z.uuid().optional() };
const validPeriod = (input: { from?: string; to?: string }) => (!input.from || !input.to || input.from <= input.to);
export const dashboardInput = z.strictObject(filters).refine(validPeriod, 'The start date must be on or before the end date.');
export const reportInput = listInput.extend(filters).refine(validPeriod, 'The start date must be on or before the end date.');
export const exportInput = dashboardInput.safeExtend({ search: z.string().trim().max(120).default(''), order: z.enum(['asc', 'desc']).default('asc') });
export const auditInput = listInput.extend({ from: optionalDate, to: optionalDate, entity: z.string().trim().max(60).optional(),
  action: z.string().trim().max(80).optional(), actorId: z.uuid().optional() }).refine(validPeriod);
export type Filters = z.output<typeof dashboardInput>;
export type ReportFilters = Filters & { search: string; order: 'asc' | 'desc' };
export type Actor = Awaited<ReturnType<typeof membership>>;
export type Tx = Prisma.TransactionClient;
export type Scope = ReturnType<typeof scope>;

export function scope(actor: Actor, input: Filters) {
  const finance = managesBudgets(actor.roles);
  const stock = canViewStock(actor.roles);
  const buyers = managesRecords(actor.roles);
  return { actor, input, finance, stock, buyers, admin: canManage(actor.roles),
    reports: reportNames.filter(report => {
      if (report === 'suppliers') return buyers || finance;
      if (report === 'inventory' || report === 'movements') return stock;
      if (report === 'approvals') return buyers || actor.roles.includes('DEPARTMENT_MANAGER') || finance;
      return finance || (report === 'budgets' && Boolean(actor.departmentId));
    })
  };
}

const day = (date: string) => new Date(date + 'T00:00:00Z');
export const today = () => new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
const dayAfter = (date: string) => new Date(day(date).getTime() + 86400000);

export function period(column: Prisma.Sql, input: Filters) {
  return Prisma.sql`${input.from ? Prisma.sql`AND ${column} >= ${day(input.from)}` : Prisma.empty}
    ${input.to ? Prisma.sql`AND ${column} < ${dayAfter(input.to)}` : Prisma.empty}`;
}
export const department = (column: Prisma.Sql, input: Filters) => input.departmentId
  ? Prisma.sql`AND ${column} = ${input.departmentId}` : Prisma.empty;
export const supplier = (column: Prisma.Sql, input: Filters) => input.supplierId
  ? Prisma.sql`AND ${column} = ${input.supplierId}` : Prisma.empty;

export function budgetScope(visibility: Scope) {
  const { actor, input, finance } = visibility;
  return Prisma.sql`${finance ? Prisma.empty : Prisma.sql`AND b."departmentId" = ${actor.departmentId ?? ''}`}
    ${department(Prisma.sql`b."departmentId"`, input)}
    ${input.from ? Prisma.sql`AND b."periodEnd" >= ${day(input.from)}` : Prisma.empty}
    ${input.to ? Prisma.sql`AND b."periodStart" < ${dayAfter(input.to)}` : Prisma.empty}`;
}

export function eligibleStage(actor: Actor) {
  const roles = actor.roles.length ? actor.roles : [''];
  return Prisma.sql`r."requesterId" <> ${actor.userId} AND stage.role::text IN (${Prisma.join(roles)})
    AND stage."decision" IS NULL AND stage."openedAt" IS NOT NULL AND run."resolvedAt" IS NULL
    AND (stage.scope = 'ORGANIZATION' OR r."departmentId" = ${actor.departmentId ?? ''})`;
}

export function requestVisibility(visibility: Scope) {
  if (visibility.buyers) return Prisma.empty;
  const actor = visibility.actor;
  return Prisma.sql`AND (r."requesterId" = ${actor.userId} OR EXISTS (
    SELECT 1 FROM "ApprovalStage" stage JOIN "ApprovalRun" run
      ON run."organizationId" = stage."organizationId" AND run."requisitionId" = stage."requisitionId" AND run.round = stage.round
    WHERE stage."organizationId" = r."organizationId" AND stage."requisitionId" = r.id
      AND (stage."decidedBy" = ${actor.userId} OR (r.status = 'PENDING_APPROVAL' AND ${eligibleStage(actor)}))
  ))`;
}

export function orderVisibility(visibility: Scope) {
  return visibility.stock ? Prisma.empty : Prisma.sql`AND r."requesterId" = ${visibility.actor.userId}`;
}

export const operationalFilter = (input: Filters) => Prisma.sql`
  ${department(Prisma.sql`r."departmentId"`, input)} ${supplier(Prisma.sql`r."supplierId"`, input)}`;

export function currencyBudget(visibility: Scope) {
  if (!visibility.finance && !visibility.actor.departmentId) return null;
  return visibility.finance ? 'organization' : 'department';
}
