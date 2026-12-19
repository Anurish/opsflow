import { ForbiddenException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Database } from '../infrastructure';
import { membership } from '../rbac';
import { recentActivity } from './audit';
import { budgetTotals, describeReport, invoiceTotals, ordersJoin, paymentTotals, spendTotals, type Row } from './reports';
import { currencyBudget, eligibleStage, operationalFilter, orderVisibility, period, requestVisibility, scope,
  type Filters, type ReportFilters, type ReportName, type Scope, type Tx } from './scope';

type ReportPage = { items: Row[]; total: number };
const first = <T>(rows: T[]) => rows[0];
const maxExport = 2000;
type Counts = { requests: number; approvals: number; orders: number; deliveries: number; lowStock: number | null };

async function operations(tx: Tx, visibility: Scope): Promise<Counts> {
  const { actor, input, stock } = visibility;
  const where = Prisma.sql`WHERE r."organizationId"=${actor.organizationId} ${operationalFilter(input)}`;
  const rows = await tx.$queryRaw<Counts[]>(Prisma.sql`SELECT
    (SELECT COUNT(*)::int FROM "Requisition" r ${where} ${period(Prisma.sql`r."createdAt"`,input)} ${requestVisibility(visibility)}
      AND r.status IN ('SUBMITTED','PENDING_APPROVAL')) AS requests,
    (SELECT COUNT(*)::int FROM "Requisition" r ${where} AND r.status='PENDING_APPROVAL'
      AND EXISTS (SELECT 1 FROM "ApprovalStage" stage JOIN "ApprovalRun" run ON run."organizationId"=stage."organizationId"
       AND run."requisitionId"=stage."requisitionId" AND run.round=stage.round
       WHERE stage."organizationId"=r."organizationId" AND stage."requisitionId"=r.id
        ${period(Prisma.sql`stage."openedAt"`,input)} AND ${eligibleStage(actor)})) AS approvals,
    (SELECT COUNT(*)::int FROM "PurchaseOrder" po ${ordersJoin} ${where}
      ${period(Prisma.sql`po."createdAt"`,input)} ${orderVisibility(visibility)}
      AND po.status IN ('DRAFT','ISSUED','PARTIALLY_RECEIVED')) AS orders,
    (SELECT COUNT(*)::int FROM "PurchaseOrder" po ${ordersJoin} ${where}
      ${period(Prisma.sql`po."createdAt"`,input)} ${orderVisibility(visibility)}
      AND po.status IN ('ISSUED','PARTIALLY_RECEIVED') AND EXISTS (
       SELECT 1 FROM "PurchaseOrderLine" line WHERE line."organizationId"=po."organizationId" AND line."orderId"=po.id
       AND line.quantity > line.accepted + line.damaged + line.rejected)) AS deliveries,
    ${stock ? Prisma.sql`(SELECT COUNT(*)::int FROM "StockBalance" b JOIN "Warehouse" w
      ON w."organizationId"=b."organizationId" AND w.id=b."warehouseId"
      WHERE b."organizationId"=${actor.organizationId} AND b.low AND w.active)` : Prisma.sql`NULL::int`} AS "lowStock"`);
  return first(rows);
}

@Injectable()
export class Analytics {
  constructor(private readonly db: Database) {}

  context(organizationId: string, actorId: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const departments = await tx.department.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
      return { departments, reports: scope(actor, {}).reports };
    });
  }

  dashboard(organizationId: string, actorId: string, input: Filters) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const visible = scope(actor, input);
      const budget = currencyBudget(visible);
      const [counts, spend, trend, balances, budgetChart, invoices, payments, activity, departments] = await Promise.all([
        operations(tx, visible),
        visible.finance ? tx.$queryRaw<Row[]>(spendTotals(visible, false)) : null,
        visible.finance ? tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${spendTotals(visible, true)}) p ORDER BY month DESC,currency LIMIT 120`) : null,
        budget ? tx.$queryRaw<Row[]>(budgetTotals(visible, false)) : null,
        budget ? tx.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM (${budgetTotals(visible, true)}) p ORDER BY department,currency LIMIT 12`) : null,
        visible.finance ? tx.$queryRaw<Row[]>(invoiceTotals(visible)) : null,
        visible.finance ? tx.$queryRaw<Row[]>(paymentTotals(visible, false)) : null,
        recentActivity(tx, visible),
        tx.department.findMany({ where: { organizationId }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
      ]);
      return { counts, spend, trend, balances, budgetChart, invoices, payments, activity, departments, budgetScope: budget,
        reports: visible.reports, canAudit: visible.admin };
    });
  }

  report(organizationId: string, actorId: string, name: ReportName, input: ReportFilters, page?: { page: number; limit: number }) {
    return this.db.transaction(async tx => {
      const visible = scope(await membership(tx, organizationId, actorId), input);
      if (!visible.reports.includes(name)) throw new ForbiddenException('Your role does not have access to this report.');
      const report = describeReport(name, visible);
      const sort = input.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
      const result = first(await tx.$queryRaw<ReportPage[]>(Prisma.sql`
        WITH visible AS MATERIALIZED (
          SELECT * FROM (${report.source}) source
            ${input.search ? Prisma.sql`WHERE to_jsonb(source)::text ILIKE ${'%' + input.search + '%'}` : Prisma.empty}
        ), selected AS (
          SELECT *, ROW_NUMBER() OVER (ORDER BY ${report.sort} ${sort},to_jsonb(visible)::text) AS "sortIndex"
          FROM visible ORDER BY "sortIndex" LIMIT ${page?.limit ?? maxExport}
          OFFSET ${page ? (page.page - 1) * page.limit : 0}
        )
        SELECT (SELECT COUNT(*)::int FROM visible) AS total,
          COALESCE((SELECT jsonb_agg(to_jsonb(selected)-'sortIndex'-'bucketOrder' ORDER BY "sortIndex") FROM selected),'[]'::jsonb) AS items`));
      if (!page && result.total > maxExport) throw new UnprocessableEntityException('Narrow the report to 2,000 rows before exporting.');
      return { ...result, title: report.title, columns: report.columns, sortKey: name === 'ageing' ? 'bucket' : report.columns[0].key, page: page?.page ?? 1, limit: page?.limit ?? maxExport };
    });
  }
}
