-- AlterTable
ALTER TABLE "ProcurementAudit" ADD COLUMN     "after" JSONB,
ADD COLUMN     "before" JSONB,
ADD COLUMN     "correlationId" TEXT;

-- AlterTable
ALTER TABLE "ProcurementOutbox" ADD COLUMN     "correlationId" TEXT,
ADD COLUMN     "traceparent" TEXT;

-- AlterTable
ALTER TABLE "PaymentAttempt" ADD COLUMN     "correlationId" TEXT,
ADD COLUMN     "traceparent" TEXT;

-- CreateIndex
CREATE INDEX "ApprovalRun_organizationId_outcome_resolvedAt_idx" ON "ApprovalRun"("organizationId", "outcome", "resolvedAt");

-- CreateIndex
CREATE INDEX "ProcurementAudit_organizationId_createdAt_id_idx" ON "ProcurementAudit"("organizationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ProcurementAudit_organizationId_actorId_createdAt_idx" ON "ProcurementAudit"("organizationId", "actorId", "createdAt");

-- CreateIndex
CREATE INDEX "ProcurementAudit_organizationId_action_createdAt_idx" ON "ProcurementAudit"("organizationId", "action", "createdAt");

-- CreateIndex
CREATE INDEX "PurchaseOrder_organizationId_createdAt_idx" ON "PurchaseOrder"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "GoodsReceipt_organizationId_orderId_receiptDate_idx" ON "GoodsReceipt"("organizationId", "orderId", "receiptDate");

-- CreateIndex
CREATE INDEX "InvoicePosting_organizationId_createdAt_idx" ON "InvoicePosting"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "SupplierPayment_organizationId_createdAt_idx" ON "SupplierPayment"("organizationId", "createdAt");
