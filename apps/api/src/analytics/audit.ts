import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { Database } from '../infrastructure';
import { membership } from '../rbac';
import { period, type auditInput, type Scope, type Tx } from './scope';
import { auditSnapshot } from './audit-snapshot';

type AuditRow = { id: string; actorId: string; actorName: string | null; entity: string; entityId: string; action: string; createdAt: Date;
  details: Prisma.JsonValue; before: Prisma.JsonValue | null; after: Prisma.JsonValue | null; correlationId: string | null };
const select = Prisma.sql`a.id, a."actorId", u.name AS "actorName", a.entity, a."entityId", a.action,a."createdAt",a.details,a.before,a.after,a."correlationId"`;

export async function recentActivity(tx: Tx, visibility: Scope) {
  const { actor, input, admin } = visibility;
  return tx.$queryRaw<Pick<AuditRow, 'id' | 'actorName' | 'entity' | 'entityId' | 'action' | 'createdAt'>[]>(Prisma.sql`
    SELECT a.id,u.name AS "actorName",a.entity,a."entityId",a.action,a."createdAt"
    FROM "ProcurementAudit" a LEFT JOIN "User" u ON u.id=a."actorId"
    WHERE a."organizationId"=${actor.organizationId} ${admin ? Prisma.empty : Prisma.sql`AND a."actorId"=${actor.userId}`}
      ${period(Prisma.sql`a."createdAt"`, input)}
      ${input.departmentId ? Prisma.sql`AND (a.details->>'departmentId'=${input.departmentId} OR EXISTS (
        SELECT 1 FROM "Requisition" r WHERE r."organizationId"=a."organizationId" AND r."departmentId"=${input.departmentId}
        AND ((a.entity='requisition' AND r.id=a."entityId") OR r.id=a.details->>'requisitionId')
      ))` : Prisma.empty}
      ${input.supplierId ? Prisma.sql`AND ((a.entity='supplier' AND a."entityId"=${input.supplierId}) OR EXISTS (
        SELECT 1 FROM "PurchaseOrder" p WHERE p."organizationId"=a."organizationId" AND p."supplierId"=${input.supplierId}
        AND ((a.entity='purchase_order' AND p.id=a."entityId") OR p.id=a.details->>'orderId')
      ) OR EXISTS (SELECT 1 FROM "Requisition" r WHERE r."organizationId"=a."organizationId" AND r."supplierId"=${input.supplierId}
        AND a.entity='requisition' AND r.id=a."entityId"))` : Prisma.empty}
    ORDER BY a."createdAt" DESC,a.id DESC LIMIT 12`);
}

@Injectable()
export class AuditHistory {
  constructor(private readonly db: Database) {}
  list(organizationId: string, actorId: string, query: z.output<typeof auditInput>) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId, true);
      const search = '%' + query.search + '%';
      const where = Prisma.sql`FROM "ProcurementAudit" a LEFT JOIN "User" u ON u.id=a."actorId"
        WHERE a."organizationId"=${organizationId} ${period(Prisma.sql`a."createdAt"`,query)}
          ${query.entity ? Prisma.sql`AND a.entity=${query.entity}` : Prisma.empty}
          ${query.action ? Prisma.sql`AND a.action=${query.action}` : Prisma.empty}
          ${query.actorId ? Prisma.sql`AND a."actorId"=${query.actorId}` : Prisma.empty}
          ${query.search ? Prisma.sql`AND (u.name ILIKE ${search} OR a.entity ILIKE ${search} OR replace(a.action,'_',' ') ILIKE ${search}
              OR a.action ILIKE ${search} OR a."entityId"=${query.search})` : Prisma.empty}`;
      const sort = query.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
      const [items, totals] = await Promise.all([
        tx.$queryRaw<AuditRow[]>(Prisma.sql`SELECT ${select} ${where}
          ORDER BY a."createdAt" ${sort},a.id ${sort} LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`),
        tx.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT COUNT(*)::int AS total ${where}`)
      ]);
      return { items: items.map(item => ({ ...item, details: auditSnapshot(item.details), before: auditSnapshot(item.before), after: auditSnapshot(item.after) })),
        total: totals[0].total, page: query.page, limit: query.limit };
    });
  }
}
