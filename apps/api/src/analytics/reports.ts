import { Prisma } from '@prisma/client';
import { budgetScope, operationalFilter, period, requestVisibility, today, type ReportName, type Scope } from './scope';

export type Column = { key: string; label: string; type?: 'decimal' | 'number' | 'date' };
export type Row = Record<string, string | number | null>;
export type Report = { title: string; columns: Column[]; source: Prisma.Sql; sort: Prisma.Sql };

export const ordersJoin = Prisma.sql`JOIN "Requisition" r ON r."organizationId" = po."organizationId" AND r.id = po."requisitionId"`;
export const invoiceJoin = Prisma.sql`JOIN "PurchaseOrder" po ON po."organizationId" = i."organizationId" AND po.id = i."orderId" ${ordersJoin}`;
const postingJoin = Prisma.sql`JOIN "SupplierInvoice" i ON i."organizationId" = p."organizationId" AND i.id = p."invoiceId" ${invoiceJoin}`;
const money = (key: string, label: string): Column => ({ key, label, type: 'decimal' });
const count = (key: string, label: string): Column => ({ key, label, type: 'number' });
const currency = { key: 'currency', label: 'Currency' };

export function spendTotals(scope: Scope, monthly: boolean) {
  const { actor, input } = scope;
  const month = Prisma.sql`to_char(p."createdAt", 'YYYY-MM')`;
  const defaultWindow = monthly && !input.from && !input.to
    ? Prisma.sql`AND p."createdAt" >= date_trunc('month', CURRENT_DATE) - interval '11 months'` : Prisma.empty;
  return Prisma.sql`SELECT ${monthly ? Prisma.sql`${month} AS month,` : Prisma.empty}
      i.currency::text AS currency, SUM(p."expenditureDelta")::text AS spent
    FROM "InvoicePosting" p ${postingJoin}
    WHERE p."organizationId" = ${actor.organizationId}
      ${period(Prisma.sql`p."createdAt"`, input)} ${defaultWindow} ${operationalFilter(input)}
    GROUP BY ${monthly ? Prisma.sql`${month},` : Prisma.empty} i.currency`;
}

export function budgetTotals(scope: Scope, byDepartment: boolean) {
  return Prisma.sql`SELECT ${byDepartment ? Prisma.sql`d.name AS department,` : Prisma.empty}
      b.currency::text AS currency, SUM(b.allocated)::text AS allocated, SUM(b.reserved)::text AS reserved,
      SUM(b.committed)::text AS committed, SUM(b.spent)::text AS spent,
      SUM(b.allocated - b.reserved - b.committed - b.spent)::text AS available
    FROM "DepartmentBudget" b JOIN "Department" d ON d."organizationId" = b."organizationId" AND d.id = b."departmentId"
    WHERE b."organizationId" = ${scope.actor.organizationId} ${budgetScope(scope)}
    GROUP BY ${byDepartment ? Prisma.sql`d.id, d.name,` : Prisma.empty} b.currency`;
}

export function invoiceTotals(scope: Scope) {
  return Prisma.sql`SELECT i.currency::text AS currency, SUM(i.total - i.paid)::text AS outstanding,
      COALESCE(SUM(i.total - i.paid) FILTER (WHERE i."dueDate" < ${today()}),0)::text AS overdue,
      COUNT(*)::int AS count, (COUNT(*) FILTER (WHERE i."dueDate" < ${today()}))::int AS "overdueCount"
    FROM "SupplierInvoice" i ${invoiceJoin}
    WHERE i."organizationId" = ${scope.actor.organizationId} AND i.status IN ('APPROVED','PARTIALLY_PAID')
      ${period(Prisma.sql`i."dueDate"`, scope.input)} ${operationalFilter(scope.input)}
    GROUP BY i.currency`;
}

export function paymentTotals(scope: Scope, reconciliation: boolean) {
  return Prisma.sql`SELECT p.currency::text AS currency, p.status::text AS status,
      ${reconciliation ? Prisma.sql`CASE WHEN p."reconciledAt" IS NULL THEN 'Unreconciled' ELSE 'Reconciled' END AS reconciliation,` : Prisma.empty}
      COUNT(*)::int AS count, SUM(p.amount)::text AS amount
    FROM "SupplierPayment" p JOIN "SupplierInvoice" i ON i."organizationId" = p."organizationId" AND i.id = p."invoiceId" ${invoiceJoin}
    WHERE p."organizationId" = ${scope.actor.organizationId} AND p.status IN ('SUCCESSFUL','FAILED')
      ${period(Prisma.sql`p."createdAt"`, scope.input)} ${operationalFilter(scope.input)}
    GROUP BY p.currency, p.status ${reconciliation ? Prisma.sql`, (p."reconciledAt" IS NULL)` : Prisma.empty}`;
}

function suppliersReport(scope: Scope): Report {
  const { actor, input, finance } = scope;
  const spending = finance ? Prisma.sql`SELECT i."supplierId", i.currency, SUM(p."expenditureDelta") AS spent
    FROM "InvoicePosting" p ${postingJoin}
    WHERE p."organizationId" = ${actor.organizationId} ${period(Prisma.sql`p."createdAt"`, input)} ${operationalFilter(input)}
    GROUP BY i."supplierId", i.currency` : Prisma.sql`SELECT NULL::text AS "supplierId", NULL::text AS currency, NULL::numeric AS spent WHERE false`;
  return { title: 'Supplier performance', columns: [{ key: 'supplier', label: 'Supplier' }, currency, ...(finance ? [money('spent', 'Expenditure')] : []),
    count('orders', 'Issued orders'), count('complete', 'Fully accepted'), count('onTime', 'On time')], sort: Prisma.sql`supplier`, source: Prisma.sql`
    WITH deliveries AS (
      SELECT po."supplierId", po.currency, COUNT(*)::int AS orders, (COUNT(*) FILTER (WHERE accepted.full))::int AS complete,
        (COUNT(*) FILTER (WHERE accepted.full AND latest.delivered <= po."deliveryDate"))::int AS "onTime"
      FROM "PurchaseOrder" po ${ordersJoin}
      JOIN LATERAL (SELECT bool_and(line.accepted = line.quantity) AS full FROM "PurchaseOrderLine" line
        WHERE line."organizationId" = po."organizationId" AND line."orderId" = po.id) accepted ON true
      JOIN LATERAL (
        SELECT MAX(evidence.at) AS delivered FROM (
          SELECT receipt."receiptDate" AS at FROM "GoodsReceipt" receipt
          WHERE receipt."organizationId" = po."organizationId" AND receipt."orderId" = po.id
            AND EXISTS (SELECT 1 FROM "GoodsReceiptLine" line WHERE line."organizationId" = receipt."organizationId"
              AND line."orderId" = receipt."orderId" AND line."receiptId" = receipt.id AND line.accepted > 0)
          UNION ALL SELECT service."acceptedOn" FROM "ServiceAcceptance" service
          WHERE service."organizationId" = po."organizationId" AND service."orderId" = po.id
        ) evidence
      ) latest ON true
      WHERE po."organizationId" = ${actor.organizationId} AND po."issuedAt" IS NOT NULL AND po.status <> 'CANCELLED'
        ${period(Prisma.sql`po."issuedAt"`, input)} ${operationalFilter(input)}
      GROUP BY po."supplierId", po.currency
    ), expenditure AS (${spending})
    SELECT s.name AS supplier, COALESCE(d.currency,e.currency)::text AS currency,
      ${finance ? Prisma.sql`COALESCE(e.spent,0)::text AS spent,` : Prisma.empty} COALESCE(d.orders,0)::int AS orders,
      COALESCE(d.complete,0)::int AS complete, COALESCE(d."onTime",0)::int AS "onTime"
    FROM deliveries d FULL OUTER JOIN expenditure e ON d."supplierId" = e."supplierId" AND d.currency = e.currency
    JOIN "Supplier" s ON s."organizationId" = ${actor.organizationId} AND s.id = COALESCE(d."supplierId",e."supplierId")` };
}

function approvalsReport(scope: Scope): Report {
  return { title: 'Approval cycle time', columns: [{ key: 'department', label: 'Department' }, count('count', 'Approved submissions'), money('hours', 'Average hours')],
    sort: Prisma.sql`department`, source: Prisma.sql`
    SELECT d.name AS department, COUNT(*)::int AS count,
      ROUND(AVG(EXTRACT(EPOCH FROM (a."resolvedAt" - a."submittedAt"))) / 3600, 2)::text AS hours
    FROM "ApprovalRun" a JOIN "Requisition" r ON r."organizationId" = a."organizationId" AND r.id = a."requisitionId"
    JOIN "Department" d ON d."organizationId" = r."organizationId" AND d.id = r."departmentId"
    WHERE a."organizationId" = ${scope.actor.organizationId} AND a.outcome = 'APPROVED' AND a."resolvedAt" IS NOT NULL
      ${period(Prisma.sql`a."resolvedAt"`, scope.input)} ${operationalFilter(scope.input)} ${requestVisibility(scope)}
    GROUP BY d.id, d.name` };
}

function stockReport(scope: Scope, movements: boolean): Report {
  const columns = [{ key: 'item', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'warehouse', label: 'Warehouse' }];
  if (!movements) return { title: 'Inventory levels', columns: [...columns, money('quantity', 'On hand'), money('threshold', 'Threshold'), { key: 'status', label: 'Stock status' }],
    sort: Prisma.sql`item`, source: Prisma.sql`
      SELECT c.name AS item,c.sku,w.name AS warehouse,b.quantity::text AS quantity,b.threshold::text AS threshold,
        CASE WHEN NOT w.active THEN 'Inactive warehouse' WHEN b.low THEN 'Low stock' ELSE 'On hand' END AS status
      FROM "StockBalance" b JOIN "CatalogueItem" c ON c."organizationId"=b."organizationId" AND c.id=b."itemId"
      JOIN "Warehouse" w ON w."organizationId"=b."organizationId" AND w.id=b."warehouseId" WHERE b."organizationId"=${scope.actor.organizationId}` };
  return { title: 'Stock movements', columns: [{ key: 'date', label: 'Date', type: 'date' }, ...columns,
    { key: 'kind', label: 'Movement' }, money('delta', 'Change'), money('balance', 'Balance after')], sort: Prisma.sql`date`, source: Prisma.sql`
    SELECT to_char(o."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS date,c.name AS item,c.sku,w.name AS warehouse,o.kind::text AS kind,
      m.delta::text AS delta,m."balanceAfter"::text AS balance
    FROM "StockMovement" m JOIN "InventoryOperation" o ON o."organizationId"=m."organizationId" AND o.id=m."operationId"
    JOIN "CatalogueItem" c ON c."organizationId"=m."organizationId" AND c.id=m."itemId"
    JOIN "Warehouse" w ON w."organizationId"=m."organizationId" AND w.id=m."warehouseId"
    WHERE m."organizationId"=${scope.actor.organizationId} ${period(Prisma.sql`o."createdAt"`,scope.input)}` };
}

function ageingReport(scope: Scope): Report {
  return { title: 'Accounts payable ageing', columns: [currency, { key: 'bucket', label: 'Days past due' }, count('count', 'Invoice count'), money('outstanding', 'Outstanding')],
    sort: Prisma.sql`"bucketOrder"`, source: Prisma.sql`
    WITH open AS (
      SELECT i.currency, i.total - i.paid AS outstanding, (${today()}::date - i."dueDate") AS days
      FROM "SupplierInvoice" i ${invoiceJoin}
      WHERE i."organizationId"=${scope.actor.organizationId} AND i.status IN ('APPROVED','PARTIALLY_PAID')
        ${period(Prisma.sql`i."dueDate"`,scope.input)} ${operationalFilter(scope.input)}
    ), buckets(id, label, low, high) AS (VALUES (1,'Current',-3000000,0),(2,'1-30',1,30),(3,'31-60',31,60),(4,'61-90',61,90),(5,'Over 90',91,3000000))
    SELECT currencies.currency::text AS currency,buckets.label AS bucket,buckets.id AS "bucketOrder",
      COUNT(open.days)::int AS count,COALESCE(SUM(open.outstanding),0)::text AS outstanding
    FROM (SELECT DISTINCT currency FROM open) currencies CROSS JOIN buckets
    LEFT JOIN open ON open.currency=currencies.currency AND open.days BETWEEN buckets.low AND buckets.high
    GROUP BY currencies.currency,buckets.id,buckets.label` };
}

export function describeReport(name: ReportName, scope: Scope): Report {
  switch (name) {
    case 'spending': return { title: 'Monthly procurement spending', columns: [{ key: 'month', label: 'Month' }, currency, money('spent','Net expenditure')],
      source: spendTotals(scope, true), sort: Prisma.sql`month` };
    case 'budgets': return { title: 'Department budget utilization', columns: [{ key: 'department', label: 'Department' }, currency,
      money('allocated','Allocated'), money('reserved','Reserved'), money('committed','Committed'), money('spent','Spent'), money('available','Available')],
      source: budgetTotals(scope, true), sort: Prisma.sql`department` };
    case 'suppliers': return suppliersReport(scope);
    case 'approvals': return approvalsReport(scope);
    case 'inventory': return stockReport(scope, false);
    case 'movements': return stockReport(scope, true);
    case 'ageing': return ageingReport(scope);
    case 'reconciliation': return { title: 'Simulated payment reconciliation', columns: [currency, { key: 'status', label: 'Outcome' },
      { key: 'reconciliation', label: 'Reconciliation' }, count('count','Transactions'), money('amount','Amount')],
      source: paymentTotals(scope, true), sort: Prisma.sql`currency` };
  }
}
